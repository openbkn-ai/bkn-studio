/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { http } from "@/framework/request/http";
import type {
  PropertyAccessDecision,
  PropertyAccessLevel,
  PropertyGrantEntry,
  PropertyGrantPatch,
  PropertyGrantPatchResult,
  PropertyGrantSnapshot,
  PropertyGrantSubject,
} from "@/modules/knowledge-network/types/property-authorization";

const useMock = import.meta.env.VITE_USE_MOCK !== "false";
const PROPERTY_GRANTS = "/safe/v1/admin/property-grants";

type BackendGrantEntry = {
  grant_id?: string;
  created_at?: string;
  created_by?: string;
  expires_at?: string;
  level: PropertyAccessLevel;
  property_name: string;
  source?: string;
  source_ref?: string;
  updated_at?: string;
};

type BackendDecision = {
  origins?: PropertyAccessDecision["origins"];
  display_name?: string;
  level: PropertyAccessLevel;
  name: string;
  source: string;
};

type BackendSnapshot = {
  accessor: PropertyGrantSubject;
  decisions?: BackendDecision[];
  entries?: BackendGrantEntry[];
  object_type_ref: string;
};

const mockEntries = new Map<string, PropertyGrantEntry[]>();

function snapshotKey(subject: PropertyGrantSubject, objectTypeRef: string) {
  return `${subject.type}:${subject.id}:${objectTypeRef}`;
}

function mapEntry(entry: BackendGrantEntry): PropertyGrantEntry {
  return {
    grantId: entry.grant_id,
    createdAt: entry.created_at,
    createdBy: entry.created_by,
    expiresAt: entry.expires_at,
    level: entry.level,
    propertyName: entry.property_name,
    source: entry.source,
    sourceRef: entry.source_ref,
    updatedAt: entry.updated_at,
  };
}

function mapDecision(decision: BackendDecision): PropertyAccessDecision {
  return {
    level: decision.level,
    name: decision.name,
    source: decision.source,
    origins: decision.origins,
    displayName: decision.display_name,
  };
}

function mapSnapshot(snapshot: BackendSnapshot): PropertyGrantSnapshot {
  return {
    accessor: snapshot.accessor,
    decisions: snapshot.decisions?.map(mapDecision),
    entries: (snapshot.entries ?? []).map(mapEntry),
    objectTypeRef: snapshot.object_type_ref,
  };
}

export async function listPropertyGrantSnapshot(
  subject: PropertyGrantSubject,
  objectTypeRef: string,
  options: { skipErrorToast?: boolean; signal?: AbortSignal } = {},
): Promise<PropertyGrantSnapshot> {
  if (useMock) {
    return {
      accessor: { ...subject },
      entries: (mockEntries.get(snapshotKey(subject, objectTypeRef)) ?? []).map((entry) => ({
        ...entry,
      })),
      objectTypeRef,
    };
  }
  const response = await http.get<BackendSnapshot>(PROPERTY_GRANTS, {
    signal: options.signal,
    params: {
      accessor_id: subject.id,
      accessor_type: subject.type,
      object_type_ref: objectTypeRef,
    },
    skipErrorToast: options.skipErrorToast,
  });
  return mapSnapshot(response.data);
}

export async function getEffectivePropertySnapshot(
  subject: PropertyGrantSubject,
  objectTypeRef: string,
  options: { signal?: AbortSignal; skipErrorToast?: boolean } = {},
): Promise<PropertyGrantSnapshot> {
  const response = await http.get<BackendSnapshot>("/safe/v1/admin/permission-projection/fields", {
    params: {
      accessor_id: subject.id,
      accessor_type: subject.type,
      object_type_ref: objectTypeRef,
    },
    ...options,
  });
  return mapSnapshot(response.data);
}

export async function patchPropertyGrants(
  patch: PropertyGrantPatch,
): Promise<PropertyGrantPatchResult> {
  if (useMock) {
    const key = snapshotKey(patch.accessor, patch.objectTypeRef);
    const entries = new Map(
      (mockEntries.get(key) ?? []).map((entry) => [entry.propertyName, { ...entry }]),
    );
    let changed = 0;
    for (const change of patch.changes) {
      const existing = entries.get(change.propertyName);
      if (change.level === "inherit") {
        if (entries.delete(change.propertyName)) {
          changed += 1;
        }
        continue;
      }
      if (
        existing?.level === change.level &&
        existing.expiresAt === change.expiresAt &&
        existing.source === (change.source ?? "manual") &&
        existing.sourceRef === change.sourceRef
      ) {
        continue;
      }
      const now = new Date().toISOString();
      entries.set(change.propertyName, {
        ...existing,
        createdAt: existing?.createdAt ?? now,
        expiresAt: change.expiresAt,
        level: change.level,
        propertyName: change.propertyName,
        source: change.source ?? "manual",
        sourceRef: change.sourceRef,
        updatedAt: now,
      });
      changed += 1;
    }
    const next = [...entries.values()].sort((left, right) =>
      left.propertyName.localeCompare(right.propertyName),
    );
    mockEntries.set(key, next);
    return {
      accessor: { ...patch.accessor },
      changed,
      entries: next.map((entry) => ({ ...entry })),
      objectTypeRef: patch.objectTypeRef,
    };
  }

  const response = await http.patch<BackendSnapshot & { changed?: number }>(PROPERTY_GRANTS, {
    accessor: patch.accessor,
    changes: patch.changes.map((change) => ({
      expires_at: change.expiresAt,
      level: change.level,
      property_name: change.propertyName,
      source: change.source,
      source_ref: change.sourceRef,
    })),
    object_type_ref: patch.objectTypeRef,
    reason: patch.reason,
  });
  return { ...mapSnapshot(response.data), changed: response.data.changed ?? 0 };
}

export async function listObjectPropertyGrants(
  objectTypeRef: string,
  options: {
    offset: number;
    limit: number;
    subjectId?: string;
    subjectType?: string;
    signal?: AbortSignal;
  },
): Promise<{ entries: PropertyGrantSnapshot[]; total: number }> {
  if (useMock) {
    const entries = [...mockEntries.entries()].flatMap(([key, grants]) => {
      const [type, id, ref] = key.split(":");
      if (
        ref !== objectTypeRef ||
        !grants.length ||
        (options.subjectType && options.subjectType !== type) ||
        (options.subjectId && options.subjectId !== id)
      )
        return [];
      return [
        {
          accessor: { type: type as PropertyGrantSubject["type"], id },
          objectTypeRef: ref,
          entries: grants,
        },
      ];
    });
    return {
      entries: entries.slice(options.offset, options.offset + options.limit),
      total: entries.length,
    };
  }
  const { data } = await http.get<{ entries: BackendSnapshot[]; total: number }>(PROPERTY_GRANTS, {
    params: {
      list: true,
      object_type_ref: objectTypeRef,
      offset: options.offset,
      limit: options.limit,
      accessor_type: options.subjectType,
      accessor_id: options.subjectId,
    },
    signal: options.signal,
    skipErrorToast: true,
  });
  return { entries: data.entries.map(mapSnapshot), total: data.total };
}
