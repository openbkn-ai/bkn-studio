/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyBaseAuthorization,
  getEffectiveRowScope,
  permissionPublicationChanges,
  dataPermissionValidationMessage,
  type BaseAuthorizationChange,
  type DataPermissionDraft,
  type ObjectMapping,
  type PublishedDataPermissions,
} from "./data-permission.service";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/framework/request/http", () => ({ http }));
vi.mock("@/app/locales/i18n", () => ({ default: { t: (key: string) => key } }));

const mapping: ObjectMapping = {
  object_type_ref: "kn/customer",
  model_version: "v1",
  namespace: { source: "local" },
  row_managed: false,
  column_managed: false,
  dimensions: {},
};
const draft: DataPermissionDraft = {
  draft_revision: 110,
  published_revision: 34,
  configuration: { objects: [mapping], bindings: [], templates: [] },
};
const published: PublishedDataPermissions = {
  published_revision: 34,
  configuration: { objects: [], bindings: [], templates: [] },
};
const requestedMapping: ObjectMapping = {
  ...mapping,
  namespace: { source: "sso", provider_id: "casdoor", system_key: "feishu", organization: "org" },
};
const change: BaseAuthorizationChange = {
  expected_draft_revision: 110,
  expected_published_revision: 34,
  object_type_ref: mapping.object_type_ref,
  mapping: requestedMapping,
  template: { id: "reader", name: "Reader", base_operations: ["query_data"] },
  binding: {
    id: "new-binding",
    template_id: "reader",
    object_type_refs: [mapping.object_type_ref],
    subject: { type: "department", id: "324" },
    namespace: requestedMapping.namespace,
  },
};
const conflict = {
  isAxiosError: true,
  response: { status: 409, data: { code: "REVISION_CONFLICT" } },
};
const latestDraft = { ...draft, draft_revision: 112, published_revision: 36 };
const latestPublished = {
  ...published,
  published_revision: 36,
  configuration: draft.configuration,
};

beforeEach(() => {
  vi.resetAllMocks();
  http.get.mockImplementation((url: string) =>
    Promise.resolve({ data: url.endsWith("/draft") ? latestDraft : latestPublished }),
  );
  http.post.mockRejectedValueOnce(conflict).mockResolvedValue({
    data: { draft: latestDraft, published: latestPublished },
  });
});

it("keeps matched row binding IDs for the effective scope display", async () => {
  http.post.mockReset().mockResolvedValue({
    data: {
      base_operations: ["query_data"],
      rows: [{ ObjectTypeRef: mapping.object_type_ref, Plan: { Predicate: { Kind: "in" } } }],
      sources: {
        matches: [
          { row_rule: true, binding_id: "row-id", template_name: "Assigned" },
          { row_rule: false, binding_id: "base-id", template_name: "Reader" },
        ],
        diagnostics: [],
      },
    },
  });
  const result = await getEffectiveRowScope(
    mapping.object_type_ref,
    "user",
    110,
    new AbortController().signal,
  );
  expect(result.rules).toEqual([{ bindingId: "row-id", name: "Assigned" }]);
});

describe("immediate base authorization revision handling", () => {
  it("uses the scoped endpoint for row and column authorization changes", async () => {
    http.post
      .mockReset()
      .mockResolvedValue({ data: { draft: latestDraft, published: latestPublished } });
    const row = { ...change, section: "row" as const };
    await applyBaseAuthorization(row, draft, published);
    expect(http.post).toHaveBeenCalledWith("/safe/v1/admin/data-permission/authorization", row, {
      skipErrorToast: true,
    });
  });

  it("retries a stale form with current revisions and preserves the selected Feishu department and rules", async () => {
    await applyBaseAuthorization(change, draft, published);
    expect(http.post).toHaveBeenCalledTimes(2);
    expect(http.post.mock.calls[1][1]).toEqual({
      ...change,
      expected_draft_revision: 112,
      expected_published_revision: 36,
    });
  });

  it("preserves other objects' concurrent draft edits", async () => {
    const unrelated = { ...mapping, object_type_ref: "kn/other" };
    http.get.mockImplementation((url: string) =>
      Promise.resolve({
        data: url.endsWith("/draft")
          ? {
              ...latestDraft,
              configuration: { ...latestDraft.configuration, objects: [mapping, unrelated] },
            }
          : latestPublished,
      }),
    );
    await applyBaseAuthorization(change, draft, published);
    expect(http.post).toHaveBeenCalledTimes(2);
    expect(http.post.mock.calls[1][1]).toEqual({
      ...change,
      expected_draft_revision: 112,
      expected_published_revision: 36,
    });
  });

  it("does not overwrite a concurrent change to the same object's identity mapping", async () => {
    http.get.mockImplementation((url: string) =>
      Promise.resolve({
        data: url.endsWith("/draft")
          ? {
              ...latestDraft,
              configuration: { ...latestDraft.configuration, objects: [requestedMapping] },
            }
          : latestPublished,
      }),
    );
    await expect(applyBaseAuthorization(change, draft, published)).rejects.toBe(conflict);
    expect(http.post).toHaveBeenCalledTimes(1);
    expect(dataPermissionValidationMessage(conflict)).toBe(
      "knowledgeNetwork.dataPermissionRevisionConflict",
    );
  });

  it("does not replay a grant when another administrator has changed the object's rules", async () => {
    http.get.mockImplementation((url: string) =>
      Promise.resolve({
        data: url.endsWith("/draft")
          ? {
              ...latestDraft,
              configuration: {
                ...latestDraft.configuration,
                templates: [change.template],
                bindings: [change.binding],
              },
            }
          : latestPublished,
      }),
    );
    await expect(applyBaseAuthorization(change, draft, published)).rejects.toBe(conflict);
    expect(http.post).toHaveBeenCalledTimes(1);
  });

  it("performs at most one retry if revisions keep changing", async () => {
    http.post.mockReset().mockRejectedValue(conflict);
    await expect(applyBaseAuthorization(change, draft, published)).rejects.toBe(conflict);
    expect(http.post).toHaveBeenCalledTimes(2);
  });
});

describe("permissionPublicationChanges", () => {
  it("includes shared, removed and unbound rules and each released control", () => {
    const other = { ...mapping, object_type_ref: "other/orders", row_managed: true };
    const template = { id: "shared", name: "Shared", rows: { all_data: true } };
    const binding = {
      ...change.binding!,
      template_id: template.id,
      object_type_refs: [mapping.object_type_ref, other.object_type_ref],
    };
    const previous = {
      published_revision: 1,
      configuration: { objects: [mapping, other], templates: [template], bindings: [binding] },
    };
    const changes = permissionPublicationChanges(previous, {
      objects: [requestedMapping],
      templates: [
        { ...template, stopped: true },
        { id: "unbound", name: "New", rows: { all_data: true } },
      ],
      bindings: [{ ...binding, object_type_refs: [mapping.object_type_ref] }],
    });
    expect(changes).toEqual([
      expect.objectContaining({
        ref: mapping.object_type_ref,
        kind: "mapping",
        sourceChanged: true,
      }),
      expect.objectContaining({
        ref: other.object_type_ref,
        kind: "mapping",
        action: "removed",
        releases: { object_type_ref: other.object_type_ref, rows: true, columns: false },
      }),
      expect.objectContaining({
        ref: mapping.object_type_ref,
        kind: "template",
        action: "stopped",
      }),
      expect.objectContaining({ ref: other.object_type_ref, kind: "template", action: "stopped" }),
      expect.objectContaining({
        ref: undefined,
        kind: "template",
        action: "added",
        templateName: "New",
      }),
      expect.objectContaining({ ref: other.object_type_ref, kind: "binding", action: "removed" }),
    ]);
    expect(permissionPublicationChanges(previous, previous.configuration)).toEqual([]);
  });
});
