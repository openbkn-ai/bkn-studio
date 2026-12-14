/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { expect, test } from "@playwright/test";

// Run against a local Studio dev server in mock mode (VITE_USE_MOCK=true).
const toolbarControlSelector =
  ':scope > button, [role="radiogroup"], .ant-input-affix-wrapper, .ant-select';

for (const locale of ["en-US", "zh-CN"]) {
  for (const width of [320, 390, 768, 1199, 1200, 1201, 1280, 1440, 1920]) {
    test(`data connection toolbar stays usable at ${width}px (${locale})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.addInitScript((value) => {
        localStorage.setItem("bkn-studio:locale", value);
      }, locale);
      await page.goto("/studio/data-connect");

      const toolbar = page.locator('[class*="operationBar"]').first();
      const controls = toolbar.locator(toolbarControlSelector);
      await expect(controls).toHaveCount(8);
      await expect(toolbar.locator("button").first()).toBeEnabled();
      const bounds = await controls.evaluateAll((elements) =>
        elements.map((element) => {
          const { left, right, top, bottom } = element.getBoundingClientRect();
          return { left, right, top, bottom };
        }),
      );
      const container = await toolbar.boundingBox();
      expect(container).not.toBeNull();
      for (let index = 0; index < bounds.length; index += 1) {
        const current = bounds[index];
        expect(current.left).toBeGreaterThanOrEqual(container!.x - 1);
        expect(current.right).toBeLessThanOrEqual(container!.x + container!.width + 1);
        for (const other of bounds.slice(index + 1)) {
          const overlapX =
            Math.min(current.right, other.right) - Math.max(current.left, other.left);
          const overlapY =
            Math.min(current.bottom, other.bottom) - Math.max(current.top, other.top);
          expect(overlapX > 0 && overlapY > 0).toBe(false);
        }
      }
      if (width === 1440 || width === 1920) {
        const tops = bounds.map((control) => control.top);
        expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
      }
      if (width === 1440) {
        const viewSwitch = toolbar.getByRole("radiogroup");
        const labels = locale === "zh-CN" ? ["列表", "卡片"] : ["List", "Cards"];
        for (const name of labels) {
          await expect(viewSwitch.getByRole("radio", { name })).toBeAttached();
          const option = viewSwitch.getByTitle(name, { exact: true });
          await expect(option.locator("svg")).toBeVisible();
          const label = await option.getByText(name, { exact: true }).boundingBox();
          expect(label!.width).toBeLessThanOrEqual(1);
        }
      }
      if (width === 1280) {
        const [, , searchBounds, connectorBounds] = bounds;
        expect(connectorBounds.top).toBeCloseTo(searchBounds.top, 0);
      }
      const searchBox = await toolbar.locator(".ant-input-affix-wrapper").boundingBox();
      expect(searchBox!.width).toBeCloseTo(180, 0);
      const [sortBounds, switchBounds] = bounds.slice(-2);
      expect(sortBounds.top).toBeCloseTo(switchBounds.top, 0);
      expect(sortBounds.right).toBeLessThanOrEqual(switchBounds.left);
      expect(switchBounds.right).toBeCloseTo(container!.x + container!.width, 0);
      for (const control of await controls.all()) {
        await control.click({ trial: true });
      }

      const search = toolbar.getByPlaceholder(locale === "zh-CN" ? "搜索名称" : "Search by name");
      await search.click();
      await expect(search).toBeFocused();

      // Keep the existing table overflow and sticky Actions column behavior.
      const table = page.locator(".ant-table-content");
      await expect(table).toBeVisible();
      if (width === 1280) {
        const fixedAction = table.locator("th.ant-table-cell-fix-right").last();
        await expect(fixedAction).toBeVisible();
        const before = await fixedAction.boundingBox();
        const scrollLeft = await table.evaluate((element) => {
          element.scrollLeft = element.scrollWidth;
          return element.scrollLeft;
        });
        expect(scrollLeft).toBeGreaterThan(0);
        const after = await fixedAction.boundingBox();
        expect(after!.x).toBeCloseTo(before!.x, 0);
      }
    });
  }
}

test("data connection toolbar keeps its layout after visiting task management", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1472, height: 831 });
  await page.addInitScript(() => {
    localStorage.setItem("bkn-studio:locale", "zh-CN");
    localStorage.setItem("studio:data-connect:view", "cards");
  });
  await page.goto("/studio/data-connect");

  const toolbar = page.locator('[class*="operationBar"]').first();
  const viewSwitch = toolbar.getByRole("radiogroup", { name: "连接视图" });
  await expect(viewSwitch.getByRole("radio", { name: "卡片" })).toBeChecked();
  const readPositions = () =>
    toolbar.locator(toolbarControlSelector).evaluateAll((controls) =>
      controls.map((control) => {
        const { left, top } = control.getBoundingClientRect();
        return [Math.round(left), Math.round(top)];
      }),
    );
  const initialPositions = await readPositions();
  expect(initialPositions).toHaveLength(8);

  await page.getByRole("button", { name: "任务管理", exact: true }).click();
  await expect(page).toHaveURL(/\/studio\/task-management/);
  await expect(page.locator(".ant-table").first()).toBeVisible();

  await page.getByRole("button", { name: "数据连接", exact: true }).click();
  await expect(page).toHaveURL(/\/studio\/data-connect$/);
  await expect(viewSwitch.getByRole("radio", { name: "卡片" })).toBeChecked();
  await expect.poll(readPositions).toEqual(initialPositions);
});

test("English date sort labels remain visible around the compact toolbar breakpoint", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.addInitScript(() => localStorage.setItem("bkn-studio:locale", "en-US"));
  await page.goto("/studio/data-connect");

  const toolbar = page.locator('[class*="operationBar"]').first();
  const sort = toolbar
    .locator(".ant-select")
    .filter({ has: page.getByRole("combobox", { name: "Sort by", exact: true }) });
  const view = toolbar.getByRole("radiogroup", { name: "Connection view" });
  for (const field of ["Created at", "Updated at"]) {
    for (const direction of ["ascending", "descending"]) {
      const label = `${field}, ${direction}`;
      await sort.click();
      await page.getByRole("option", { name: label, exact: true }).click();
      const value = sort.locator(".ant-select-selection-item");
      await expect(value).toHaveText(label);
      for (const width of [320, 380, 385, 390, 403, 404, 405]) {
        await page.setViewportSize({ width, height: 800 });
        const overflow = await value.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        );
        expect(overflow, `${label} at ${width}px`).toBeLessThanOrEqual(1);
        const sortBounds = (await sort.boundingBox())!;
        const viewBounds = (await view.boundingBox())!;
        expect(sortBounds.y).toBeCloseTo(viewBounds.y, 0);
        expect(sortBounds.x + sortBounds.width).toBeLessThanOrEqual(viewBounds.x);
      }
    }
  }
});
