/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { expect, test } from "@playwright/test";

// Run against a local Studio dev server in mock mode (VITE_USE_MOCK=true).
for (const locale of ["en-US", "zh-CN"]) {
  test(`schedule actions use a dropdown (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript((value) => localStorage.setItem("bkn-studio:locale", value), locale);
    await page.goto("/studio/data-connect/cat-001/discover?tab=schedules");
    const english = locale === "en-US";
    const panel = page.getByRole("tabpanel", { name: english ? "Schedules" : "探查计划" });
    await expect(panel.getByText(english ? "Total 1" : "共 1 条", { exact: true })).toBeVisible();
    expect(
      await panel
        .getByRole("heading", { name: english ? /^Discovery plans/ : /^探查计划/ })
        .count(),
    ).toBe(0);
    const sortSelect = page.locator(".ant-select").filter({
      has: page.getByRole("combobox", { name: english ? "Sort by" : "排序", exact: true }),
    });
    await expect(sortSelect).toContainText(english ? "Name, ascending" : "名称升序");
    await sortSelect.click();
    const nextRun = english ? "Next run, descending" : "下一次执行降序";
    await page.getByRole("option", { name: nextRun, exact: true }).click();
    await expect(sortSelect).toContainText(nextRun);
    const search = page.getByRole("searchbox", {
      name: english ? "Search schedule name" : "搜索计划名称",
    });
    await search.fill("nonexistent plan");
    await expect(page.locator("tbody tr[data-row-key]")).toHaveCount(0);
    await search.fill("");

    const strategy = page.locator(".ant-select").filter({
      has: page.getByRole("combobox", {
        name: english ? "Discovery strategy" : "探查策略",
        exact: true,
      }),
    });
    await strategy.click();
    await page
      .getByRole("option", {
        name: english ? "Incremental create" : "仅新增发现",
        exact: true,
      })
      .click();
    await expect(page.locator("tbody tr[data-row-key]")).toHaveCount(0);
    await strategy.click();
    await page.getByRole("option", { name: english ? "All" : "全部", exact: true }).click();

    const row = page.locator("tbody tr[data-row-key]").first();
    const actions = row.locator("td.ant-table-cell-fix-right");
    const table = page.locator(".ant-table-content");
    const timeCells = row.locator('td[class*="timeText"]');
    await expect(timeCells).toHaveCount(3);
    for (const cell of await timeCells.all()) {
      const lines = await cell.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getClientRects().length;
      });
      expect(lines).toBe(1);
    }
    const fixedHeader = table.locator("th.ant-table-cell-fix-right");
    const beforeScroll = await fixedHeader.boundingBox();
    const scrollLeft = await table.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
      return element.scrollLeft;
    });
    expect(scrollLeft).toBeGreaterThan(0);
    const afterScroll = await fixedHeader.boundingBox();
    expect(afterScroll!.x).toBeCloseTo(beforeScroll!.x, 0);

    await expect(actions.locator("button")).toHaveCount(1);
    const trigger = actions.getByRole("button", {
      name: locale === "en-US" ? "More actions" : "更多操作",
    });
    for (const name of locale === "en-US" ? ["Run now", "Delete"] : ["立即执行", "删除"]) {
      await trigger.click();
      await expect(page.getByRole("menuitem")).toHaveCount(4);
      await expect(page.locator(".ant-dropdown-menu-item-danger:visible")).toBeVisible();
      await page.getByRole("menuitem", { name, exact: true }).click();
      const confirmation = page.getByRole("dialog");
      await expect(confirmation).toBeVisible();
      await confirmation
        .getByRole("button", { name: locale === "en-US" ? "Cancel" : /^取\s*消$/ })
        .click();
      await expect(confirmation).not.toBeVisible();
    }
    await trigger.click();
    await page
      .getByRole("menuitem", { name: locale === "en-US" ? "View tasks" : "查看任务", exact: true })
      .click();
    await expect(page).toHaveURL(/tab=tasks&schedule_id=discover-schedule-001/);
    const scoped = page.locator("tbody tr[data-row-key]");
    await expect(scoped).toHaveCount(1);
    await expect(scoped.first()).toHaveAttribute("data-row-key", "discover-task-1001");

    await page.reload();
    await expect(scoped).toHaveCount(1);
    await expect(scoped.first()).toHaveAttribute("data-row-key", "discover-task-1001");
    await page
      .getByRole("button", { name: english ? "Clear filter" : "清除筛选", exact: true })
      .click();
    await expect(page).toHaveURL(/tab=tasks$/);
    await expect(scoped.first()).toHaveAttribute("data-row-key", "discover-task-1005");
  });
}
