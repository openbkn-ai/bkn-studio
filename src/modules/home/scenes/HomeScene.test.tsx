/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { EntitlementContext } from "@/framework/entitlement/entitlement-context";
import type { Entitlement } from "@/framework/entitlement/types";
import { HomeScene } from "@/modules/home/scenes/HomeScene";

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ i18n: { language: "zh-CN" }, t: (key: string) => key }),
}));

vi.mock("@/framework/context/use-runtime-config", () => ({
  useRuntimeConfig: () => ({ currentUser: { name: "", permissions: [] } }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ message: { error: vi.fn(), success: vi.fn() } }),
}));

vi.mock("@/modules/home/scenes/SampleExperience", () => ({ SampleExperience: () => null }));

function entitlement(overrides: Partial<Entitlement> = {}): Entitlement {
  return {
    capabilities: [],
    edition: "community",
    extensions: [],
    features: [],
    licensed: false,
    limits: {},
    state: "unlicensed",
    ...overrides,
  };
}

function renderModelStage(snapshot: Entitlement) {
  render(
    <EntitlementContext.Provider value={{ loading: false, refresh: async () => {}, snapshot }}>
      <MemoryRouter initialEntries={["/?path=platform&stage=model"]}>
        <HomeScene />
      </MemoryRouter>
    </EntitlementContext.Provider>,
  );
}

const ACTION_STEP = "home.platform.stages.model.required.actionType.title";
const METRIC_STEP = "home.platform.stages.model.required.metric.title";

describe("HomeScene model stage", () => {
  it("renders action tooltips without the deprecated Ant Design overlay class prop", () => {
    const consoleError = vi.spyOn(console, "error");
    try {
      renderModelStage(entitlement());

      expect(consoleError).not.toHaveBeenCalledWith(
        expect.stringContaining("[antd: Tooltip] `overlayClassName` is deprecated"),
      );
    } finally {
      consoleError.mockRestore();
    }
  });

  it("lists no action type or metric step, and describes no Dynamic Model, on Community", () => {
    renderModelStage(entitlement());

    expect(screen.getByText("home.platform.stages.model.required.objectType.title")).toBeTruthy();
    expect(screen.queryByText(ACTION_STEP)).toBeNull();
    expect(screen.queryByText(METRIC_STEP)).toBeNull();
    expect(screen.getByText("home.platform.stages.model.detail")).toBeTruthy();
  });

  it("lists both steps and the Dynamic Model description where they are available", () => {
    renderModelStage(
      entitlement({
        capabilities: ["object_metrics"],
        edition: "professional",
        licensed: true,
        state: "valid",
      }),
    );

    expect(screen.getByText(ACTION_STEP)).toBeTruthy();
    expect(screen.getByText(METRIC_STEP)).toBeTruthy();
    expect(screen.getByText("home.platform.stages.model.detailWithDynamicModel")).toBeTruthy();
  });
});
