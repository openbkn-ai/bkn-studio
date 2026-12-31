/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import { createAppRouter } from "@/app/router/create-router";
import { pagePath, routeDirectory } from "@/shared/assistant/route-directory";

// A copy of DESTINATIONS in bkn-agent, app/assistant/pages.py.
const DESTINATIONS: Record<string, string[]> = {
  home: [],
  "data-connect": [],
  "data-catalog": [],
  "data-catalog.catalog": ["catalog_id"],
  "data-catalog.resource": ["resource_id"],
  "task-management": [],
  "knowledge-network": [],
  "kn.overview": ["kn_id"],
  "kn.object-types": ["kn_id"],
  "kn.object-type": ["kn_id", "object_type_id"],
  "kn.relation-types": ["kn_id"],
  "kn.relation-type": ["kn_id", "relation_type_id"],
  "kn.concept-groups": ["kn_id"],
  "kn.graph": ["kn_id"],
  "kn.qa": ["kn_id"],
  "kn.cypher": ["kn_id"],
  "kn.versions": ["kn_id"],
  "kn.permissions": ["kn_id"],
  "kn.develop": ["kn_id"],
  "kn.evals": ["kn_id"],
  "model-resources.models": [],
  "model-resources.statistics": [],
  "observability.traces": [],
  "observability.settings": [],
  "account.profile": [],
  "account.api-keys": [],
  "account.security": [],
  "account.notifications": [],
  subscription: [],
  "system.users": [],
  "system.roles": [],
  "system.license": [],
  "system.audit": [],
  "system.access-addresses": [],
  "system.agent-config": [],
  "bkn-project": [],
  workshop: [],
  "data-connect.new": [],
  "model-resources.quotas": [],
  "observability.logs": [],
  "observability.business-provenance": [],
  "account.permission-requests": [],
  "system.authorizations": [],
  "system.sso": [],
  "api-keys": [],
  "knowledge-base": [],
  "execution-factory": [],
};

// The optional parameters of the same directory, which end up in the address's query.
const OPTIONAL: Record<string, string[]> = {
  "data-catalog.resource": ["tab"],
  "task-management": ["tab"],
  "kn.object-type": ["tab"],
  "kn.evals": ["suite_id"],
  "model-resources.models": ["tab"],
  "account.permission-requests": ["tab"],
};

describe("assistant route directory", () => {
  const directory = routeDirectory(createAppRouter().routes);

  it("has exactly one route for every page the assistant names, with its parameters", () => {
    for (const [pageId, params] of Object.entries(DESTINATIONS)) {
      const found = directory.filter((item) => item.pageId === pageId);
      expect(found, pageId).toHaveLength(1);
      expect(found[0].params, pageId).toEqual(params);
    }
    for (const [pageId, query] of Object.entries(OPTIONAL)) {
      expect(directory.find((item) => item.pageId === pageId)?.query, pageId).toEqual(query);
    }
  });

  it("puts optional parameters into the query, and nothing the page did not name", () => {
    const page = directory.find((item) => item.pageId === "kn.object-type")!;
    const ids = { kn_id: "k 1", object_type_id: "o1" };
    const plain = pagePath(page, ids);
    expect(plain).not.toContain("?");
    expect(pagePath(page, { ...ids, tab: "data", requestPermission: "x" })).toBe(
      `${plain}?tab=data`,
    );
  });

  it("names every path parameter, and no page twice", () => {
    for (const item of directory) {
      expect(item.path.match(/:\w+/g) ?? [], item.path).toHaveLength(item.params.length);
    }
    expect(new Set(directory.map((item) => item.pageId)).size).toBe(directory.length);
  });
});
