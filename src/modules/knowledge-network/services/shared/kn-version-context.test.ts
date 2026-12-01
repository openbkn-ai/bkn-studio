/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/app/locales/i18n";
import { setRequestEntitlementSnapshot } from "@/framework/entitlement/entitlement-context";
import type { Entitlement } from "@/framework/entitlement/types";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { http, setRequestErrorHandler } from "@/framework/request/http";
import { createRuntimeConfig, setRuntimeConfig } from "@/framework/runtime/config";
import {
  KnVersionReadOnlyError,
  KnVersionUnknownError,
  forgetKnVersionContext,
  isKnVersioned,
  getKnVersionView,
  knVersionQuery,
  resolveKnReadParams,
  setKnVersionView,
} from "@/modules/knowledge-network/services/shared/kn-version-context";

vi.mock("@/modules/knowledge-network/services/shared/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/knowledge-network/services/shared/runtime")>()),
  useMock: false,
}));

type Reply = {
  data?: unknown;
  headers?: Record<string, string>;
  status?: number;
};

const professional: Entitlement = {
  capabilities: [],
  edition: "professional",
  extensions: [],
  features: [],
  licensed: true,
  limits: {},
  state: "valid",
};

const NETWORK = "/bkn-backend/v1/knowledge-networks/kn-1";
const versionedNetwork = (operations: string[]) => ({
  id: "kn-1",
  operations,
  versioning: {
    enabled: true,
    full_history: true,
    previous_version: 2,
    running_version: 3,
    draft: { base_version: 3, has_changes: false, revision: 40 },
  },
});

describe("kn version context", () => {
  const seen: InternalAxiosRequestConfig[] = [];
  let routes: Record<string, Reply>;
  const originalAdapter = http.defaults.adapter;

  beforeEach(() => {
    setRequestEntitlementSnapshot(professional);
    seen.length = 0;
    routes = {};
    window.sessionStorage.clear();
    forgetKnVersionContext("kn-1");
    setRuntimeConfig(createRuntimeConfig());
    const adapter: AxiosAdapter = (config) => {
      seen.push(config);
      const key = `${(config.method ?? "get").toUpperCase()} ${config.url ?? ""}`;
      const reply = routes[key] ?? { data: {} };
      const response = {
        config,
        data: reply.data ?? {},
        headers: reply.headers ?? {},
        status: reply.status ?? 200,
        statusText: "",
      };
      return reply.status && reply.status >= 400
        ? Promise.reject(
            Object.assign(new Error("HTTP error"), { isAxiosError: true, config, response }),
          )
        : Promise.resolve(response);
    };
    http.defaults.adapter = adapter;
  });

  afterEach(() => {
    setRequestErrorHandler(null);
    setRequestEntitlementSnapshot(null);
    http.defaults.adapter = originalAdapter;
    vi.restoreAllMocks();
  });

  const request = (method: string, url: string) =>
    seen.filter((config) => config.method === method && config.url === url);

  it.each(["draft", "running", 2] as const)(
    "deletes the whole network from main while viewing %s",
    async (view) => {
      routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify", "delete"]) };
      await http.get(`${NETWORK}/object-types`);
      setKnVersionView("kn-1", view);

      const { deleteKnowledgeNetwork } =
        await import("@/modules/knowledge-network/services/network.service");
      await deleteKnowledgeNetwork("kn-1");

      const deletion = request("delete", NETWORK);
      expect(deletion).toHaveLength(1);
      expect(deletion[0].params).toEqual({ branch: "main" });
      expect(deletion[0].headers.has("If-Match")).toBe(false);
      expect(isKnVersioned("kn-1")).toBe(false);
    },
  );

  it("returns a failed network deletion to the page without a global toast", async () => {
    const notify = vi.fn();
    setRequestErrorHandler(notify);
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify", "delete"]) };
    routes[`DELETE ${NETWORK}`] = { status: 403, data: { error_code: "Public.Forbidden" } };
    await http.get(`${NETWORK}/object-types`);

    const { deleteKnowledgeNetwork } =
      await import("@/modules/knowledge-network/services/network.service");
    await expect(deleteKnowledgeNetwork("kn-1")).rejects.toMatchObject({
      response: { status: 403 },
    });
    expect(notify).not.toHaveBeenCalled();
    expect(isKnVersioned("kn-1")).toBe(true);
  });

  it("leaves a network without versioning alone", async () => {
    routes[`GET ${NETWORK}`] = { data: { id: "kn-1", operations: ["modify"] } };

    await http.get(`${NETWORK}/object-types`, { params: { branch: "main" } });
    await http.put(`${NETWORK}/object-types/ot-1`, {});

    const [read] = request("get", `${NETWORK}/object-types`);
    expect(read.params).toEqual({ branch: "main" });
    const [write] = request("put", `${NETWORK}/object-types/ot-1`);
    expect(write.headers.has("If-Match")).toBe(false);
  });

  it("reads the draft of a versioned network and drops the branch", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };

    await http.get(`${NETWORK}/object-types`, { params: { branch: "main", limit: 5 } });

    const [read] = request("get", `${NETWORK}/object-types`);
    expect(read.params).toEqual({ kn_version: "draft", limit: 5 });
  });

  it("reads the running version for a user who cannot modify the network", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["view_detail"]) };

    await http.get(`${NETWORK}/object-types`);

    const [read] = request("get", `${NETWORK}/object-types`);
    expect(read.params).toBeUndefined();
    expect(await resolveKnReadParams("kn-1")).toEqual({ kn_version: "running" });
  });

  it.each(["draft", "2"])(
    "reads running and rejects writes with a saved %s view after a downgrade",
    async (savedView) => {
      window.sessionStorage.setItem("bkn-studio.kn-version-view.kn-1", savedView);
      routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };
      await http.get(`${NETWORK}/object-types`);
      expect(request("get", `${NETWORK}/object-types`)[0].params).toEqual({
        kn_version: savedView,
      });

      setRequestEntitlementSnapshot({ ...professional, edition: "community", licensed: false });
      await http.get(`${NETWORK}/object-types`);
      expect(request("get", `${NETWORK}/object-types`)[1].params).toBeUndefined();
      expect(await resolveKnReadParams("kn-1")).toEqual({ kn_version: "running" });
      expect(getKnVersionView("kn-1")).toBe("running");
      await expect(http.post(`${NETWORK}/object-types`, {})).rejects.toBeInstanceOf(
        KnVersionReadOnlyError,
      );
      await expect(http.put(`${NETWORK}/object-types/ot-1`, {})).rejects.toBeInstanceOf(
        KnVersionReadOnlyError,
      );
      expect(request("post", `${NETWORK}/object-types`)).toHaveLength(0);
      expect(request("put", `${NETWORK}/object-types/ot-1`)).toHaveLength(0);
    },
  );

  it("recognizes a read-only published network when the backend omits version management", async () => {
    setRequestEntitlementSnapshot({ ...professional, edition: "community", licensed: false });
    routes[`GET ${NETWORK}`] = {
      data: { id: "kn-1", operations: ["modify"] },
      headers: { "x-kn-running-version": "3" },
    };

    expect(await resolveKnReadParams("kn-1")).toEqual({ kn_version: "running" });
    expect(isKnVersioned("kn-1")).toBe(true);
    await expect(http.post(`${NETWORK}/object-types`, {})).rejects.toBeInstanceOf(
      KnVersionReadOnlyError,
    );
    expect(request("post", `${NETWORK}/object-types`)).toHaveLength(0);
  });

  it("sends the ETag of the definition it read as If-Match on save", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };
    routes[`GET ${NETWORK}/object-types/ot-1`] = { headers: { etag: '"7"' } };

    await http.get(`${NETWORK}/object-types/ot-1`);
    await http.put(`${NETWORK}/object-types/ot-1`, {}, { params: { branch: "main" } });

    const [write] = request("put", `${NETWORK}/object-types/ot-1`);
    expect(write.headers.get("If-Match")).toBe('"7"');
    expect(write.params).toEqual({ branch: "draft" });
  });

  it("names the draft when it creates a definition, so the write is not published at once", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };

    await http.post(`${NETWORK}/object-types`, {}, { params: { branch: "main" } });

    const [write] = request("post", `${NETWORK}/object-types`);
    expect(write.params).toEqual({ branch: "draft" });
  });

  it("names the draft when an action type is created while the draft is on screen", async () => {
    routes[`GET ${NETWORK}`] = {
      data: {
        ...versionedNetwork(["modify"]),
        versioning: { ...versionedNetwork(["modify"]).versioning, draft: { has_changes: true } },
      },
    };

    await http.post(`${NETWORK}/action-types`, { entries: [{ branch: "main" }] });

    expect(request("post", `${NETWORK}/action-types`)[0].params).toEqual({ branch: "draft" });
  });

  it("names the running branch when an action type is created while the running version is on screen", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };
    await http.get(`${NETWORK}/action-types`);
    setKnVersionView("kn-1", "running");

    await http.post(`${NETWORK}/action-types`, { entries: [] });

    expect(request("post", `${NETWORK}/action-types`)[0].params).toEqual({ branch: "main" });
  });

  it("follows the version selected at the time of each create, not an earlier one", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };
    await http.get(`${NETWORK}/action-types`);

    setKnVersionView("kn-1", "running");
    await http.post(`${NETWORK}/action-types`, { entries: [] });
    setKnVersionView("kn-1", "draft");
    await http.post(`${NETWORK}/action-types`, { entries: [] });

    expect(
      request("post", `${NETWORK}/action-types`).map((config) => config.params as unknown),
    ).toEqual([{ branch: "main" }, { branch: "draft" }]);
  });

  it("sends no branch when a network without versioning creates an action type", async () => {
    routes[`GET ${NETWORK}`] = { data: { id: "kn-1", operations: ["modify"] } };

    await http.post(`${NETWORK}/action-types`, { entries: [] });

    expect(request("post", `${NETWORK}/action-types`)[0].params).toBeUndefined();
  });

  const draftHasChanges = () => ({
    data: {
      description: "The draft has unpublished changes; confirm to overwrite.",
      error_code: "BknBackend.KNVersion.DraftHasChanges",
    },
    status: 409,
  });

  it("explains a refused create in the running view in words that name the ways out", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };
    await http.get(`${NETWORK}/action-types`);
    setKnVersionView("kn-1", "running");
    routes[`POST ${NETWORK}/action-types`] = draftHasChanges();

    const error: unknown = await http
      .post(`${NETWORK}/action-types`, { entries: [] })
      .catch((e: unknown) => e);

    const message = extractRequestErrorMessage(error);
    expect(message).not.toContain("confirm to overwrite");
    expect(message).toBe(i18n.t("knowledgeNetwork.versions.draftHasChanges"));
    expect(message).not.toBe("knowledgeNetwork.versions.draftHasChanges");
  });

  it("keeps the backend message for DraftHasChanges on other requests", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };
    await http.get(`${NETWORK}/action-types`);
    routes[`POST ${NETWORK}/draft/reset`] = draftHasChanges();
    routes[`POST ${NETWORK}/action-types`] = draftHasChanges();

    const reset: unknown = await http.post(`${NETWORK}/draft/reset`, {}).catch((e: unknown) => e);
    // A create in the draft view is not sent with branch=main either.
    const draftCreate: unknown = await http
      .post(`${NETWORK}/action-types`, { entries: [] })
      .catch((e: unknown) => e);

    expect(extractRequestErrorMessage(reset)).toContain("confirm to overwrite");
    expect(extractRequestErrorMessage(draftCreate)).toContain("confirm to overwrite");
  });

  it("reads the definition first when a save has no ETag yet", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };
    routes[`GET ${NETWORK}/object-types/ot-1`] = { headers: { etag: '"9"' } };

    await http.patch(`${NETWORK}/object-types/ot-1`, {});

    const [write] = request("patch", `${NETWORK}/object-types/ot-1`);
    expect(write.headers.get("If-Match")).toBe('"9"');
  });

  it("deletes several definitions against the draft revision it last saw", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };
    routes[`GET ${NETWORK}/object-types`] = { headers: { "x-kn-draft-revision": "41" } };

    await http.get(`${NETWORK}/object-types`);
    await http.delete(`${NETWORK}/object-types/ot-1,ot-2`);

    const [write] = request("delete", `${NETWORK}/object-types/ot-1,ot-2`);
    expect(write.params).toEqual({ branch: "draft", expected_draft_revision: 41 });
    expect(write.headers.has("If-Match")).toBe(false);
  });

  it("sends the draft revision when the network itself is saved", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };

    await http.put(NETWORK, { name: "x" });

    const [write] = request("put", NETWORK);
    expect(write.params).toEqual({ branch: "draft", expected_draft_revision: 40 });
  });

  it("refuses writes while an older version is on screen, and reads that version", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };
    await http.get(`${NETWORK}/object-types`);
    setKnVersionView("kn-1", 2);

    await http.get(`${NETWORK}/object-types`);
    await expect(http.delete(`${NETWORK}/object-types/ot-1`)).rejects.toBeInstanceOf(
      KnVersionReadOnlyError,
    );

    const reads = request("get", `${NETWORK}/object-types`);
    expect(reads[1].params).toEqual({ kn_version: "2" });
    expect(knVersionQuery("kn-1")).toEqual({ kn_version: "2" });
  });

  it("does not reopen a remembered version the network no longer keeps", async () => {
    // Community keeps the running version and the one before it; v1 is gone.
    window.sessionStorage.setItem("bkn-studio.kn-version-view.kn-1", "1");
    routes[`GET ${NETWORK}`] = {
      data: {
        ...versionedNetwork(["modify"]),
        versioning: { ...versionedNetwork([]).versioning, full_history: false },
      },
    };

    await http.get(`${NETWORK}/object-types`);

    expect(request("get", `${NETWORK}/object-types`)[0].params).toEqual({ kn_version: "draft" });
  });

  it("refuses a write while it cannot tell whether the network has versioning", async () => {
    routes[`GET ${NETWORK}`] = { status: 503 };

    await http.get(`${NETWORK}/object-types`);
    await expect(http.post(`${NETWORK}/object-types`, {})).rejects.toBeInstanceOf(
      KnVersionUnknownError,
    );
    await expect(http.put(`${NETWORK}/object-types/ot-1`, {})).rejects.toBeInstanceOf(
      KnVersionUnknownError,
    );

    // The read went through; the writes asked again and sent nothing.
    expect(request("get", `${NETWORK}/object-types`)).toHaveLength(1);
    expect(request("get", NETWORK)).toHaveLength(3);
    expect(request("post", `${NETWORK}/object-types`)).toHaveLength(0);
    expect(request("put", `${NETWORK}/object-types/ot-1`)).toHaveLength(0);
  });

  it("writes once asking again finds the versioning", async () => {
    routes[`GET ${NETWORK}`] = { status: 503 };
    await http.get(`${NETWORK}/object-types`);

    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };
    await http.post(`${NETWORK}/object-types`, {});

    expect(request("post", `${NETWORK}/object-types`)[0].params).toEqual({ branch: "draft" });
  });

  it("lets a lookup that only looks like a network through", async () => {
    routes["GET /bkn-backend/v1/knowledge-networks/names"] = { status: 404 };

    await http.post("/bkn-backend/v1/knowledge-networks/names", { ids: ["kn-1"] });

    expect(request("post", "/bkn-backend/v1/knowledge-networks/names")).toHaveLength(1);
  });

  it("goes back to the default view when the version on screen was purged", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };
    await http.get(`${NETWORK}/object-types`);
    setKnVersionView("kn-1", 2);
    routes[`GET ${NETWORK}/object-types`] = {
      data: { error_code: "BknBackend.KNVersion.VersionPurged" },
      status: 410,
    };

    await expect(http.get(`${NETWORK}/object-types`)).rejects.toThrow();

    expect(getKnVersionView("kn-1")).toBe("draft");
    expect(window.sessionStorage.getItem("bkn-studio.kn-version-view.kn-1")).toBe("draft");
  });

  it("keeps what it knows when a summary read of the network leaves the versioning out", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };
    await http.get(`${NETWORK}/object-types`);

    routes[`GET ${NETWORK}`] = { data: { id: "kn-1", statistics: {} } };
    await http.get(NETWORK, { params: { detail_level: "summary", include_statistics: true } });
    await http.get(`${NETWORK}/object-types`);

    const reads = request("get", `${NETWORK}/object-types`);
    expect(reads[1].params).toEqual({ kn_version: "draft" });
  });

  it("does not touch the version endpoints", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };

    await http.post(`${NETWORK}/versions`, {});

    const [publish] = request("post", `${NETWORK}/versions`);
    expect(publish.params).toBeUndefined();
  });

  it("leaves event requests alone: events are kept on the network, not on a branch", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };

    await http.get(`${NETWORK}/action-schedules`);
    await http.post(`${NETWORK}/action-schedules/sch-1/run`);
    await http.get(`${NETWORK}/rule-checks`);
    await http.get(`${NETWORK}/events`);

    for (const config of seen.filter((item) => item.url !== NETWORK)) {
      expect(config.params, `${config.method} ${config.url}`).toBeUndefined();
      expect(config.headers.has("If-Match"), `${config.method} ${config.url}`).toBe(false);
    }
  });

  it("lets a platform schedule run while a published version is on screen", async () => {
    routes[`GET ${NETWORK}`] = { data: versionedNetwork(["modify"]) };
    await http.get(`${NETWORK}/object-types`);
    setKnVersionView("kn-1", 3);

    await expect(http.post(`${NETWORK}/action-schedules/sch-1/run`)).resolves.toBeDefined();
  });

  it("says somebody else changed it when a save hits a stale definition", () => {
    const error = Object.assign(new Error("conflict"), {
      isAxiosError: true,
      response: {
        data: {
          description: "etag mismatch",
          error_code: "BknBackend.KNVersion.DefinitionModified",
        },
        status: 409,
      },
    });

    expect(extractRequestErrorMessage(error)).not.toBe("etag mismatch");
  });
});
