/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import {
  OFFICIAL_SAMPLE_SOURCE,
  parseSampleCatalog,
  parseSampleInstallation,
  sampleCardAction,
  sampleCatalogName,
} from "@/modules/home/lib/sample-catalog";

import { homeZhCN } from "@/modules/home/locales/zh-CN";
import { homeEnUS } from "@/modules/home/locales/en-US";

const network = { displayName: "Northwind network", id: "northwind_kn" };

function item(overrides: Record<string, unknown> = {}) {
  return {
    displayName: "Northwind",
    expectedTables: 4,
    installationId: null,
    installable: true,
    knowledgeNetwork: network,
    licenseNote: "Demo data",
    message: "",
    name: "northwind",
    questions: ["Which orders are open?"],
    status: "not_installed",
    summary: "A small order sample.",
    version: "0.1.0",
    ...overrides,
  };
}

describe("sample catalog", () => {
  it("limits the business system link to installed samples and HTTPS origins", () => {
    const parse = (status: string, businessSystemUrl: string) =>
      parseSampleCatalog({ samples: [item({ status, businessSystemUrl })] }).samples[0]
        ?.businessSystemUrl;
    expect(parse("installed", "/ecommerce-admin/")).toBe("/ecommerce-admin/");
    expect(parse("installed", "//external/")).toBeUndefined();
    expect(parse("installed", "https://commerce.internal")).toBe("https://commerce.internal");
    expect(parse("failed", "https://commerce.internal")).toBeUndefined();
    expect(parse("installed", "javascript:alert(1)")).toBeUndefined();
    expect(parse("installed", "https://commerce.internal@other")).toBeUndefined();
  });

  it.each(["not_installed", "installing", "failed", "conflict", "unavailable"])(
    "keeps a remote %s sample before its knowledge network is created",
    (status) => {
      const catalog = parseSampleCatalog({
        samples: [item({ status, knowledgeNetwork: { id: "", displayName: "" } })],
      });

      expect(catalog.samples).toHaveLength(1);
      expect(catalog.samples[0]?.status).toBe(status);
      expect(catalog.samples[0]?.knowledgeNetwork.id).toBe("");
    },
  );

  it("rejects an installed sample without a knowledge network destination", () => {
    expect(
      parseSampleCatalog({ samples: [item({ status: "installed", knowledgeNetwork: {} })] })
        .samples,
    ).toEqual([]);
  });

  it("reads samples from the catalog envelope", () => {
    const catalog = parseSampleCatalog({
      samples: [item(), { name: "not a name", status: "installed", knowledgeNetwork: network }],
      sourceRepo: OFFICIAL_SAMPLE_SOURCE,
    });

    expect(catalog.sourceRejected).toBe(false);
    expect(catalog.samples).toHaveLength(1);
    const sample = catalog.samples[0];
    expect(sample?.questions).toEqual(["Which orders are open?"]);
    expect(sample && sampleCardAction(sample)).toBe("install");
    expect(sampleCatalogName("northwind")).toBe("bkn-sample-northwind");
  });

  it("preserves an offline source on the sample card", () => {
    const sample = parseSampleCatalog({ samples: [item({ source: "offline" })] }).samples[0];

    expect(sample?.source).toBe("offline");
  });

  it("keeps the preview questions and actual successful installation time", () => {
    const catalog = parseSampleCatalog({
      items: [
        item({ installable: false, installedAt: "2026-09-24T03:40:00Z", status: "installed" }),
      ],
    });
    const installed = catalog.samples[0];

    expect(installed?.questions).toEqual(["Which orders are open?"]);
    expect(installed?.installedAt).toBe("2026-09-24T03:40:00Z");
    expect(installed && sampleCardAction(installed)).toBe("open");
  });

  it("marks a non-official source as unavailable", () => {
    const catalog = parseSampleCatalog({
      samples: [item()],
      sourceRepo: "https://example.invalid/samples",
    });

    expect(catalog.sourceRejected).toBe(true);
    const sample = catalog.samples[0];
    expect(sample).toMatchObject({ installable: false, status: "unavailable" });
    expect(sample && sampleCardAction(sample)).toBe("none");
  });

  it("accepts the official repository with a .git suffix or trailing slash", () => {
    const catalog = parseSampleCatalog({
      samples: [item()],
      sourceRepo: "https://github.com/openbkn-ai/bkn-samples.git/",
    });

    expect(catalog.sourceRejected).toBe(false);
    expect(catalog.samples[0]?.status).toBe("not_installed");
  });

  it("keeps retry for a failed sample and a name conflict", () => {
    const failed = parseSampleCatalog([
      item({ installationId: "inst-1", message: "Smoke failed", status: "failed" }),
    ]).samples[0];
    const conflict = parseSampleCatalog([
      item({ installable: true, message: "Catalog exists", status: "conflict" }),
    ]).samples[0];

    expect(failed && sampleCardAction(failed)).toBe("retry");
    expect(failed && sampleCardAction({ ...failed, installable: false })).toBe("retry");
    expect(conflict && sampleCardAction(conflict)).toBe("retry");
  });

  it("reads an in-progress installation", () => {
    expect(
      parseSampleInstallation({
        id: "inst-1",
        attemptId: "attempt-1",
        sample: "northwind",
        stages: [
          { id: "database", name: "Prepare database", state: "succeeded" },
          { id: "discover", name: "Scan resources", state: "running" },
        ],
        status: "installing",
        version: "0.1.0",
      }),
    ).toMatchObject({
      id: "inst-1",
      attemptId: "attempt-1",
      sample: "northwind",
      status: "installing",
      stages: [{ state: "succeeded" }, { state: "running" }],
    });
  });
});

describe("uninstall compatibility", () => {
  it("provides uninstall translations under the page namespace", () => {
    for (const locale of [homeZhCN, homeEnUS]) {
      expect(locale.home.sample.uninstall).toBeTruthy();
      expect(locale.home.sample.uninstallWarning).toBeTruthy();
      expect(Object.keys(locale.home.sample.uninstallStages)).toHaveLength(5);
    }
  });
  it("keeps the installed version while uninstalling", () => {
    const catalog = parseSampleCatalog({
      source: OFFICIAL_SAMPLE_SOURCE,
      samples: [
        {
          name: "supply-chain",
          version: "0.1.4",
          installedVersion: "0.1.3",
          status: "uninstalling",
          canUninstall: false,
        },
      ],
    });
    expect(catalog.samples[0]?.installedVersion).toBe("0.1.3");
  });
});
