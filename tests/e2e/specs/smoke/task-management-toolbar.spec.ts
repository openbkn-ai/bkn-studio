/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { expect, test } from "@playwright/test";

const tabs = ["Discovery tasks", "Index build tasks", "Semantic understanding tasks"];

for (const width of [320, 390, 1440]) {
  test(`task management toolbars keep their controls reachable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.addInitScript(() => localStorage.setItem("bkn-studio:locale", "en-US"));
    await page.goto("/studio/task-management");

    for (const name of tabs) {
      await page.getByRole("tab", { name }).click();
      const panel = page.getByRole("tabpanel", { name });
      const sort = panel.getByRole("combobox", { name: "Sort by" });
      await expect(sort).toBeAttached();
      await expect(panel.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
      await expect(panel.getByRole("button", { name: /Batch delete/ })).toBeDisabled();
      await expect(panel.getByRole("button", { name: "Create" })).toHaveCount(0);
      await expect(panel.getByRole("radiogroup")).toHaveCount(0);

      const bounds = await sort.evaluate((element) => {
        const sortControl = element.closest(".ant-select")!;
        const toolbar = sortControl.parentElement!;
        const rect = (node: Element) => {
          const { top, right, bottom, left } = node.getBoundingClientRect();
          return { top, right, bottom, left };
        };
        return {
          toolbar: rect(toolbar),
          sort: rect(sortControl),
          controls: Array.from(toolbar.children, rect),
        };
      });
      expect(bounds.sort.right).toBeCloseTo(bounds.toolbar.right, 0);
      expect(bounds.controls.length).toBeGreaterThanOrEqual(6);
      expect(bounds.toolbar.right).toBeLessThanOrEqual(width + 1);
      for (const [index, control] of bounds.controls.entries()) {
        expect(control.left).toBeGreaterThanOrEqual(bounds.toolbar.left - 1);
        expect(control.right).toBeLessThanOrEqual(bounds.toolbar.right + 1);
        for (const other of bounds.controls.slice(index + 1)) {
          const overlapX =
            Math.min(control.right, other.right) - Math.max(control.left, other.left);
          const overlapY =
            Math.min(control.bottom, other.bottom) - Math.max(control.top, other.top);
          expect(overlapX > 1 && overlapY > 1).toBe(false);
        }
      }

      await expect(panel.locator(".ant-table-thead .ant-table-filter-trigger")).toHaveCount(0);
      await expect(panel.locator(".ant-table-thead .ant-table-column-sorter")).toHaveCount(0);
      const createdAt = panel.getByRole("columnheader", { name: "Created at", exact: true });
      await expect(createdAt).toHaveAttribute("aria-sort", "descending");
      await expect(createdAt).not.toHaveAttribute("tabindex");

      await sort.focus();
      await page.keyboard.press("ArrowDown");
      await page.getByRole("option", { name: "Created at, ascending", exact: true }).click();
      await expect(createdAt).toHaveAttribute("aria-sort", "ascending");

      const status = panel.getByRole("combobox", { name: "Task status", exact: true });
      const statusSelect = panel
        .locator(".ant-select")
        .filter({ has: page.getByRole("combobox", { name: "Task status", exact: true }) });
      const statusValue = statusSelect.locator(".ant-select-selection-placeholder");
      const singleFilterValue = panel
        .locator(".ant-select-single .ant-select-selection-item")
        .first();
      await expect(statusValue).toHaveText("All");
      expect(await statusValue.evaluate((element) => getComputedStyle(element).color)).toBe(
        await singleFilterValue.evaluate((element) => getComputedStyle(element).color),
      );
      const placeholderFits = await status.evaluate((element) => {
        const select = element.closest(".ant-select")!;
        const placeholder = select.querySelector(".ant-select-selection-placeholder")!;
        const arrow = select.querySelector(".ant-select-arrow")!;
        return (
          placeholder.clientWidth > 0 &&
          placeholder.clientWidth >= placeholder.scrollWidth &&
          placeholder.getBoundingClientRect().right <= arrow.getBoundingClientRect().left
        );
      });
      expect(placeholderFits).toBe(true);
      const rows = panel.locator("tbody tr[data-row-key]");
      const failedStatus = page.getByRole("cell", { name: "Failed", exact: true });
      const otherRows = rows.filter({ hasNot: failedStatus });
      await expect(otherRows.first()).toBeVisible();
      await status.focus();
      await page.keyboard.press("ArrowDown");
      await page.getByRole("option", { name: "Failed", exact: true }).click();
      await page.keyboard.press("Escape");
      await expect(rows.filter({ has: failedStatus }).first()).toBeVisible();
      await expect(otherRows).toHaveCount(0);

      await status.focus();
      await page.keyboard.press("ArrowDown");
      await page.getByRole("option", { name: "Completed", exact: true }).click();
      await expect(page.getByRole("option", { name: "Failed", exact: true })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await page.keyboard.press("Escape");
      await expect(statusSelect).toContainText("2 selected");

      await status.focus();
      await page.keyboard.press("ArrowDown");
      await page.getByRole("option", { name: "All", exact: true }).click();
      await page.keyboard.press("Escape");
      await expect(statusValue).toHaveText("All");
      await expect(otherRows.first()).toBeVisible();

      await status.focus();
      await page.keyboard.press("ArrowDown");
      await page.getByRole("option", { name: "Failed", exact: true }).click();
      await page.keyboard.press("Escape");
      await statusSelect.hover();
      await statusSelect.locator(".ant-select-clear").click();
      await expect(statusValue).toHaveText("All");
      await expect(otherRows.first()).toBeVisible();
    }
  });
}
