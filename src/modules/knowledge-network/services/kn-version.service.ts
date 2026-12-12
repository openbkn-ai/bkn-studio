/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import axios from "axios";

import { readErrorCode, readErrorDetails } from "@/framework/request/error-message";
import { http } from "@/framework/request/http";
import {
  forgetKnVersionContext,
  recordKnVersioning,
} from "@/modules/knowledge-network/services/shared/kn-version-context";
import { useMock } from "@/modules/knowledge-network/services/shared/runtime";
import type {
  KnDiffResult,
  KnPublishInput,
  KnPublishResult,
  KnResetDraftInput,
  KnVersion,
  KnVersionEvent,
  KnVersionProblem,
  KnVersionStatus,
  KnVersionView,
  KnVersioning,
} from "@/modules/knowledge-network/types/kn-version";
import { randomUUID } from "@/framework/compat/random-uuid";

const ERROR_CODE_PREFIX = "BknBackend.KNVersion.";

type ListResponse<T> = { entries?: T[]; total_count?: number };

export type KnVersionPage<T> = { items: T[]; total: number };

function base(networkId: string) {
  return `/bkn-backend/v1/knowledge-networks/${encodeURIComponent(networkId)}`;
}

// Enabling and publishing write the new version's concept index for the whole network before
// they commit, which takes minutes on a large network. They ask bkn-backend to run apart from
// the request (`Prefer: respond-async`): it answers 202 when the operation is still running, and
// the operation's own address answers 202 until it ends, then what the request would have. A
// bkn-backend without that answers when done, as long as its own 600s server timeout.
const KN_VERSION_INDEXING_TIMEOUT_MS = 600_000;
const KN_VERSION_OPERATION_POLL_MS = 2_000;
// Polls that fail without an answer from bkn-backend (a dropped connection, a proxy that is
// restarting) are tried again this many times in a row before the failure is reported.
const KN_VERSION_OPERATION_POLL_RETRIES = 5;

function idempotencyHeaders() {
  return { "Idempotency-Key": randomUUID() };
}

function isTransientPollFailure(error: unknown) {
  if (!axios.isAxiosError(error)) return false;
  const status = error.response?.status;
  return status === undefined || status === 502 || status === 503 || status === 504;
}

function wait(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

async function runIndexingOperation<T>(networkId: string, path: string, body: unknown): Promise<T> {
  const key = randomUUID();
  const response = await http.post<T>(`${base(networkId)}${path}`, body, {
    headers: { "Idempotency-Key": key, Prefer: "respond-async" },
    skipErrorToast: true,
    timeout: KN_VERSION_INDEXING_TIMEOUT_MS,
  });
  if (response.status !== 202) return response.data;
  const operation = `${base(networkId)}/versioning/operations/${encodeURIComponent(key)}`;
  let failures = 0;
  for (;;) {
    await wait(KN_VERSION_OPERATION_POLL_MS);
    try {
      const poll = await http.get<T>(operation, { skipErrorToast: true });
      failures = 0;
      if (poll.status !== 202) return poll.data;
    } catch (error) {
      failures += 1;
      if (!isTransientPollFailure(error) || failures > KN_VERSION_OPERATION_POLL_RETRIES) {
        throw error;
      }
    }
  }
}

function assertBackend() {
  if (useMock) {
    throw new Error("Knowledge network versioning needs a backend.");
  }
}

/** The short error code (`DraftBaseOutdated`, ...) of a versioning error, if it is one. */
export function readKnVersionErrorCode(error: unknown): string | undefined {
  const code = readErrorCode(error);
  return code?.startsWith(ERROR_CODE_PREFIX) ? code.slice(ERROR_CODE_PREFIX.length) : undefined;
}

/** `error_details.problems` of a refused publish or activation. */
export function readKnVersionProblems(error: unknown): KnVersionProblem[] {
  const details = readErrorDetails(error);
  const problems =
    details && typeof details === "object" ? (details as { problems?: unknown }).problems : null;
  return Array.isArray(problems) ? (problems as KnVersionProblem[]) : [];
}

/** Whether the error means somebody else changed what the caller was editing. */
export function isKnVersionConflict(error: unknown) {
  const code = readKnVersionErrorCode(error);
  return (
    code === "DefinitionModified" ||
    code === "DraftRevisionMismatch" ||
    code === "RunningVersionMismatch"
  );
}

export async function getKnVersioning(networkId: string): Promise<KnVersioning> {
  if (useMock) {
    return { enabled: false, full_history: true, previous_version: 0, running_version: 0 };
  }
  const response = await http.get<KnVersioning>(`${base(networkId)}/versioning`, {
    skipErrorToast: true,
  });
  return response.data;
}

export async function enableKnVersioning(
  networkId: string,
  input: { label?: string; notes?: string } = {},
): Promise<KnVersioning> {
  assertBackend();
  const versioning = await runIndexingOperation<KnVersioning>(networkId, "/versioning", {
    label: input.label?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
  });
  forgetKnVersionContext(networkId);
  // Enabling needs modify, so whoever got here can work on the draft.
  recordKnVersioning(networkId, versioning, ["modify"]);
  return versioning;
}

export async function listKnVersions(
  networkId: string,
  query: { limit?: number; offset?: number; status?: KnVersionStatus[] } = {},
): Promise<KnVersionPage<KnVersion>> {
  if (useMock) {
    return { items: [], total: 0 };
  }
  const response = await http.get<ListResponse<KnVersion>>(`${base(networkId)}/versions`, {
    params: {
      limit: query.limit ?? 100,
      offset: query.offset ?? 0,
      status: query.status?.join(",") || undefined,
    },
    skipErrorToast: true,
  });
  const items = response.data.entries ?? [];
  return { items, total: response.data.total_count ?? items.length };
}

export async function listKnVersionEvents(
  networkId: string,
  query: { limit?: number; offset?: number } = {},
): Promise<KnVersionPage<KnVersionEvent>> {
  if (useMock) {
    return { items: [], total: 0 };
  }
  const response = await http.get<ListResponse<KnVersionEvent>>(
    `${base(networkId)}/versions/events`,
    {
      params: { limit: query.limit ?? 50, offset: query.offset ?? 0 },
      skipErrorToast: true,
    },
  );
  const items = response.data.entries ?? [];
  return { items, total: response.data.total_count ?? items.length };
}

export async function publishKnVersion(
  networkId: string,
  input: KnPublishInput,
): Promise<KnPublishResult> {
  assertBackend();
  const result = await runIndexingOperation<KnPublishResult>(networkId, "/versions", {
    expected_running_version: input.expectedRunningVersion,
    expected_draft_revision: input.expectedDraftRevision,
    label: input.label?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    allow_outdated_base: input.allowOutdatedBase || undefined,
  });
  forgetKnVersionContext(networkId);
  return result;
}

export async function activateKnVersion(
  networkId: string,
  version: number,
  expectedRunningVersion: number,
): Promise<KnVersioning> {
  assertBackend();
  const response = await http.post<KnVersioning>(
    `${base(networkId)}/versions/${version}/activate`,
    { expected_running_version: expectedRunningVersion },
    { headers: idempotencyHeaders(), skipErrorToast: true },
  );
  forgetKnVersionContext(networkId);
  return response.data;
}

/** Professional edition: hide a history version from activation, bring it back, or delete it. */
export async function changeKnVersionStatus(
  networkId: string,
  version: number,
  action: "deprecate" | "restore" | "purge",
): Promise<void> {
  assertBackend();
  await http.post(
    `${base(networkId)}/versions/${version}/${action}`,
    {},
    { headers: idempotencyHeaders(), skipErrorToast: true },
  );
  forgetKnVersionContext(networkId);
}

/** Copy a version into the draft, or (without `fromVersion`) discard the draft's changes. */
export async function resetKnDraft(
  networkId: string,
  input: KnResetDraftInput,
): Promise<KnVersioning> {
  assertBackend();
  const response = await http.post<KnVersioning>(
    `${base(networkId)}/draft/reset`,
    {
      expected_draft_revision: input.expectedDraftRevision,
      from_version: input.fromVersion,
      overwrite_changes: input.overwriteChanges || undefined,
    },
    { headers: idempotencyHeaders(), skipErrorToast: true },
  );
  forgetKnVersionContext(networkId);
  return response.data;
}

export async function diffKnVersions(
  networkId: string,
  from: KnVersionView,
  to: KnVersionView,
): Promise<KnDiffResult> {
  assertBackend();
  const response = await http.post<KnDiffResult>(
    "/bkn-backend/v1/bkns/diff",
    {
      base: { kn_id: networkId, kn_version: String(from) },
      target: { kn_id: networkId, kn_version: String(to) },
    },
    { skipErrorToast: true },
  );
  return response.data;
}
