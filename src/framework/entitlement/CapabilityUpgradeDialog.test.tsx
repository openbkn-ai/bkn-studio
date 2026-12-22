/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";

import i18n from "@/app/locales/i18n";
import { CAPABILITIES } from "@/framework/entitlement/capabilities";
import { CapabilityUpgradeDialog } from "@/framework/entitlement/CapabilityUpgradeDialog";
import type { Edition } from "@/framework/entitlement/edition";
import { EntitlementContext } from "@/framework/entitlement/entitlement-context";
import { FALLBACK_ENTITLEMENT } from "@/framework/entitlement/types";

function renderDialog(capability: string, minEdition: Edition) {
  render(
    <EntitlementContext.Provider
      value={{
        loading: false,
        refresh: async () => {},
        snapshot: { ...FALLBACK_ENTITLEMENT, edition: "community" },
      }}
    >
      <MemoryRouter>
        <CapabilityUpgradeDialog
          capability={capability}
          minEdition={minEdition}
          onClose={() => {}}
          open
        />
      </MemoryRouter>
    </EntitlementContext.Provider>,
  );

  return screen.getByRole("dialog");
}

beforeEach(async () => {
  await i18n.changeLanguage("zh-CN");
});

describe("CapabilityUpgradeDialog · 同一入口跨两档", () => {
  // 侧栏「版本管理」只弹草稿与运行版本(专业版),看起来像把版本管理说成了专业版;
  // 历史、比较与回退是企业版,弹窗里要一并写明哪部分是哪一档。
  it("草稿与运行版本的弹窗同时列出企业版的版本管理", () => {
    const dialog = renderDialog(CAPABILITIES.KN_DRAFT_VERSIONS, "professional");

    const draftTitle = within(dialog).getByText("知识网络草稿与运行版本");
    expect(draftTitle).toHaveTextContent("专业版");
    expect(within(dialog).getByText("在草稿中修改，确认后发布运行")).toBeInTheDocument();

    const versionTitle = within(dialog).getByText("知识网络版本管理");
    expect(versionTitle).toHaveTextContent("企业版");
    for (const bullet of ["保留完整版本历史", "可按历史版本查询与执行", "比较版本差异，可回退"]) {
      expect(within(dialog).getByText(bullet)).toBeInTheDocument();
    }
    expect(within(dialog).getByRole("link", { name: "升级到专业版" })).toBeInTheDocument();
  });

  it("没有更高一档的能力不多出这一块", () => {
    const dialog = renderDialog(CAPABILITIES.OBJECT_METRICS, "professional");

    expect(within(dialog).queryByText("知识网络版本管理")).toBeNull();
    expect(dialog.querySelector(".console-upgrade-higher")).toBeNull();
  });
});
