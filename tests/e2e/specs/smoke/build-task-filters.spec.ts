/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { expect, test } from "@playwright/test";

for (const width of [390, 1440]) {
  test(`resource build cards keep their alerts inset and history header aligned at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => localStorage.setItem("bkn-studio:locale", "zh-CN"));
    await page.goto("/studio/data-catalog/resource/res-orders?tab=index&view=tasks");

    const statusHeader = page.getByText("线上索引状态", { exact: true }).locator("../..");
    const launchCard = statusHeader.locator("..");
    const warning = launchCard.getByRole("alert").filter({ hasText: "该资源已有进行中的构建任务" });
    await expect(warning).toBeVisible();
    const [launchBounds, warningBounds] = await Promise.all([
      launchCard.boundingBox(),
      warning.boundingBox(),
    ]);
    expect(
      launchBounds!.y + launchBounds!.height - warningBounds!.y - warningBounds!.height,
    ).toBeGreaterThanOrEqual(16);

    const historyTitle = page.getByRole("heading", { name: /^构建历史/ });
    await expect(historyTitle).toHaveText(/构建历史\s*\(\d+\)/);
    const historyHeader = historyTitle.locator("..");
    const [historyBounds, headerBounds, statusBackground, historyBackground] = await Promise.all([
      historyHeader.locator("..").boundingBox(),
      historyHeader.boundingBox(),
      statusHeader.evaluate((node) => getComputedStyle(node).backgroundColor),
      historyHeader.evaluate((node) => getComputedStyle(node).backgroundColor),
    ]);
    expect(headerBounds!.x - historyBounds!.x).toBeCloseTo(1, 0);
    expect(headerBounds!.y - historyBounds!.y).toBeCloseTo(1, 0);
    expect(historyBounds!.width - headerBounds!.width).toBeCloseTo(2, 0);
    expect(historyBackground).toBe(statusBackground);
  });
}

// Run against a local Studio dev server in mock mode (VITE_USE_MOCK=true).
for (const path of [
  "/studio/task-management?tab=index-build",
  "/studio/data-catalog/resource/res-customers?tab=index&view=tasks",
]) {
  for (const locale of ["en-US", "zh-CN"]) {
    for (const width of [720, 1280, 1920]) {
      test(`build task filter hit targets: ${path}, ${locale}, ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.addInitScript(
          (value) => localStorage.setItem("bkn-studio:locale", value),
          locale,
        );
        await page.goto(path);
        const table = page.locator(".ant-table-content").first();
        await expect(table.locator("tbody tr[data-row-key]").first()).toBeVisible();
        const english = locale === "en-US";
        await expect(
          table.locator(".ant-table-filter-trigger, .ant-table-column-sorter"),
        ).toHaveCount(0);
        const filters = english
          ? [
              ["Build mode", "Streaming"],
              ["Execution", "Full"],
            ]
          : [
              ["构建模式", "流式"],
              ["执行方式", "全量"],
            ];
        for (const [name, value] of filters) {
          const filter = page.getByRole("combobox", { name, exact: true });
          const control = page.locator(".ant-select").filter({ has: filter });
          await control.click();
          await page.getByRole("option", { name: value, exact: true }).click();
          await expect(control).toContainText(value);
          await control.click();
          const all = english ? "All" : "全部";
          await page.getByRole("option", { name: all, exact: true }).click();
          await expect(control).toContainText(all);
          await expect(table.locator("tbody tr[data-row-key]").first()).toBeVisible();
        }
        const sort = page.getByRole("combobox", {
          name: english ? "Sort by" : "排序",
          exact: true,
        });
        await page.locator(".ant-select").filter({ has: sort }).click();
        await page
          .getByRole("option", {
            name: english ? "Created at, ascending" : "创建时间升序",
            exact: true,
          })
          .click();
        await expect(
          table.getByRole("columnheader", {
            name: english ? "Created at" : "创建时间",
            exact: true,
          }),
        ).toHaveAttribute("aria-sort", "ascending");
        if (path.startsWith("/studio/task-management")) {
          const fixed = table.locator("th.ant-table-cell-fix-right").last();
          const before = await fixed.boundingBox();
          await table.evaluate((element) => {
            element.scrollLeft = element.scrollWidth;
          });
          const after = await fixed.boundingBox();
          expect(after!.x).toBeCloseTo(before!.x, 0);
        }
      });
    }
  }
}
