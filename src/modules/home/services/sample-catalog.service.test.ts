/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const getMock = vi.hoisted(() => vi.fn());
const postMock = vi.hoisted(() => vi.fn());

vi.mock("@/framework/request/http", () => ({
  http: { get: getMock, post: postMock },
}));

import {
  createSampleInstallation,
  getSampleInstallation,
  importSamplePackage,
  uninstallSample,
  listSamples,
  SampleRequestError,
} from "@/modules/home/services/sample-catalog.service";

const installation = {
  id: "inst-1",
  sample: "northwind",
  stages: [],
  status: "installing",
  version: "0.1.0",
};

describe("sample catalog service", () => {
  beforeEach(() => {
    getMock.mockReset();
    postMock.mockReset();
  });

  it("returns the imported package identity for immediate selection", async () => {
    postMock.mockResolvedValue({ data: { sample: "northwind", version: "0.1.0" } });
    const file = new File(["archive"], "package.tar.gz");
    await expect(importSamplePackage(file)).resolves.toBe("northwind");
  });

  it("preserves the import error code", async () => {
    postMock.mockRejectedValue({
      isAxiosError: true,
      response: { data: { code: "offline_database_incompatible" } },
    });
    await expect(
      importSamplePackage(new File(["archive"], "package.tar.gz")),
    ).rejects.toMatchObject({
      code: "offline_database_incompatible",
    });
  });

  it("rejects an import response without a valid sample identity", async () => {
    postMock.mockResolvedValue({ data: { sample: "../invalid" } });
    await expect(importSamplePackage(new File(["archive"], "package.tar.gz"))).rejects.toThrow(
      "Invalid sample package import response",
    );
  });

  it("starts an asynchronous uninstall for the selected installation", async () => {
    postMock.mockResolvedValue({
      data: { ...installation, status: "uninstalling", operation: "uninstall" },
    });
    await expect(uninstallSample("supply-chain", "inst-old")).resolves.toMatchObject({
      status: "uninstalling",
      operation: "uninstall",
    });
    expect(postMock).toHaveBeenCalledWith(
      "/studio/samples/supply-chain/installations/inst-old/uninstall",
      {},
      { skipErrorToast: true, timeout: 30000 },
    );
  });

  it("round trips only the historical database confirmation, never a user-selected database", async () => {
    const historicalDatabase = {
      name: "sample_db",
      version: "0.1.0",
      confirmation: "f".repeat(64),
    };
    getMock.mockResolvedValue({
      data: {
        ...installation,
        status: "uninstall_failed",
        operation: "uninstall",
        historicalDatabase,
      },
    });
    const view = await getSampleInstallation("northwind", "inst-1");
    expect(view.historicalDatabase).toEqual(historicalDatabase);
    postMock.mockResolvedValue({
      data: { ...installation, status: "uninstalling", operation: "uninstall" },
    });
    await uninstallSample("northwind", "inst-1", view.historicalDatabase?.confirmation);
    expect(postMock).toHaveBeenCalledWith(
      "/studio/samples/northwind/installations/inst-1/uninstall",
      { confirmHistoricalDatabase: historicalDatabase.confirmation },
      expect.anything(),
    );
  });

  it("preserves uninstall permission failures", async () => {
    postMock.mockRejectedValue({
      isAxiosError: true,
      response: { data: { code: "forbidden", message: "Administrator required" }, status: 403 },
    });
    await expect(uninstallSample("supply-chain", "inst-old")).rejects.toMatchObject({
      code: "forbidden",
      message: "Administrator required",
    });
  });

  it("loads the studio sample catalog", async () => {
    getMock.mockResolvedValue({ data: { samples: [] } });

    await expect(listSamples()).resolves.toEqual({ samples: [], sourceRejected: false });
    expect(getMock).toHaveBeenCalledWith("/studio/samples", { skipErrorToast: true });
  });

  it("creates an installation without a request body", async () => {
    postMock.mockResolvedValue({ data: installation });

    await expect(createSampleInstallation("northwind")).resolves.toMatchObject({ id: "inst-1" });
    expect(postMock).toHaveBeenCalledWith(
      "/studio/samples/northwind/installations",
      {},
      { skipErrorToast: true, timeout: 30000 },
    );
  });

  it("surfaces already_installed from a conflict response", async () => {
    postMock.mockRejectedValue({
      isAxiosError: true,
      response: { data: { code: "already_installed", message: "Installed" }, status: 409 },
    });

    await expect(createSampleInstallation("northwind")).rejects.toMatchObject({
      code: "already_installed",
      message: "Installed",
    });
    await expect(createSampleInstallation("northwind")).rejects.toBeInstanceOf(SampleRequestError);
  });
});
