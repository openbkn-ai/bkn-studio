/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import { resourceDetailUrl, resourceLinkAction } from "./permission-request-resource-link";

describe("resourceLinkAction", () => {
  it("opens the page of an existing resource", () => {
    expect(resourceLinkAction("exists", "knowledge-base/kb1")).toEqual({
      kind: "open",
      path: "knowledge-base/kb1",
    });
  });

  it("says the details are unavailable when the resource exists but this build has no page", () => {
    expect(resourceLinkAction("exists", undefined)).toEqual({
      kind: "message",
      key: "account.permissionRequests.resourceDetailsUnavailable",
    });
  });

  it("keeps the other answers apart", () => {
    expect(resourceLinkAction("checking", undefined)).toEqual({ kind: "checking" });
    expect(resourceLinkAction("unsupported", undefined)).toMatchObject({
      key: "account.permissionRequests.resourceDetailsUnavailable",
    });
    expect(resourceLinkAction("not_found", "x")).toMatchObject({
      key: "account.permissionRequests.resourceDeletedNotice",
    });
    expect(resourceLinkAction("forbidden", "x")).toMatchObject({
      key: "account.permissionRequests.resourceDetailsForbidden",
    });
    expect(resourceLinkAction("unavailable", "x")).toMatchObject({
      key: "account.permissionRequests.resourceCheckFailed",
    });
  });
});

describe("resourceDetailUrl", () => {
  it("never produces a protocol-relative URL from a path with a leading slash", () => {
    expect(resourceDetailUrl("/", "/execution-factory/mcp/m1")).toBe("/execution-factory/mcp/m1");
    expect(resourceDetailUrl("/", "//evil.example/x")).toBe("/evil.example/x");
    expect(resourceDetailUrl("/studio/", "knowledge-base/kb1")).toBe("/studio/knowledge-base/kb1");
  });
});
