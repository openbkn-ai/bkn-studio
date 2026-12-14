/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { expect, test } from "@playwright/test";

// Run against a local Studio dev server in mock mode (VITE_USE_MOCK=true).
for (const path of [
  "/studio/data-connect/cat-001/discover?tab=tasks",
  "/studio/task-management?tab=discover",
]) {
  for (const locale of ["en-US", "zh-CN"]) {
    for (const width of [720, 1280, 1920]) {
      test(`discover task filter hit targets: ${path}, ${locale}, ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.addInitScript(
          (value) => localStorage.setItem("bkn-studio:locale", value),
          locale,
        );
        await page.goto(path);
        const table = page.locator(".ant-table-content").first();
        await expect(table.locator("tbody tr[data-row-key]").first()).toBeVisible();
        await expect(
          table.locator(".ant-table-filter-trigger, .ant-table-column-sorter"),
        ).toHaveCount(0);
        const english = locale === "en-US";
        const priorityHeader = table.getByRole("columnheader", {
          name: english ? "Queue priority" : "队列优先级",
          exact: true,
        });
        const priorityGeometry = await priorityHeader.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(element);
          return {
            left: bounds.left,
            right: bounds.right,
            lines: Array.from(range.getClientRects(), (rect) => ({
              left: rect.left,
              right: rect.right,
            })),
          };
        });
        for (const line of priorityGeometry.lines) {
          expect(line.left).toBeGreaterThanOrEqual(priorityGeometry.left - 1);
          expect(line.right).toBeLessThanOrEqual(priorityGeometry.right + 1);
        }

        const sort = page.locator(".ant-select").filter({
          has: page.getByRole("combobox", { name: english ? "Sort by" : "排序", exact: true }),
        });
        await sort.click();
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

        const filters = english
          ? [
              ["Discovery strategy", "Exact row count"],
              ["Trigger type", "Manual"],
            ]
          : [
              ["探查策略", "精确计数"],
              ["触发方式", "手动触发"],
            ];
        for (const [name, value] of filters) {
          const control = page.locator(".ant-select").filter({
            has: page.getByRole("combobox", { name, exact: true }),
          });
          await control.click();
          await page.getByRole("option", { name: value, exact: true }).click();
          await expect(control).toContainText(value);
          if (name === filters[0][0]) {
            await expect(table.locator("tbody tr[data-row-key]")).toHaveCount(0);
            await expect(table.locator(".ant-table-placeholder")).toBeVisible();
          }
          await control.click();
          const all = english ? "All" : "全部";
          await page.getByRole("option", { name: all, exact: true }).click();
          await expect(control).toContainText(all);
          await expect(table.locator("tbody tr[data-row-key]").first()).toBeVisible();
        }
        const fixed = table.locator("th.ant-table-cell-fix-right").last();
        const before = await fixed.boundingBox();
        await table.evaluate((element) => {
          element.scrollLeft = element.scrollWidth;
        });
        const after = await fixed.boundingBox();
        expect(after!.x).toBeCloseTo(before!.x, 0);
      });
    }
  }
}
