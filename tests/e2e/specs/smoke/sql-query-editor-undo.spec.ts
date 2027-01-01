/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { expect, test as base, type Page } from "@playwright/test";

const initialQuery = "SELECT 1 AS value\nFROM {{source-1}} AS t1";
const joinSql = "\nLEFT JOIN {{archive}} AS `t2`\n  ON <condition>";
const test = base.extend<{ fallback: boolean }>({ fallback: [true, { option: true }] });

async function composeAlias(page: Page) {
  const session = await page.context().newCDPSession(page);
  try {
    for (const text of ["value", "valu", "value"]) {
      await session.send("Input.imeSetComposition", {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      });
    }
    await session.send("Input.insertText", { text: "value" });
  } finally {
    await session.detach();
  }
}

test.beforeEach(async ({ page, fallback }) => {
  await page.route("**/src/main.tsx", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: 'import "/studio/tests/e2e/fixtures/sql-query-editor.tsx";',
    }),
  );
  if (fallback) {
    await page.route("**/src/framework/monaco/MonacoEditor.tsx*", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: "export const MonacoEditor = ({ fallback }) => fallback;",
      }),
    );
  }
  await page.goto("/studio/");
});

for (const { name, repeat, undoCount, generated } of [
  {
    name: "identical replacement preserves the manual alias on JOIN",
    repeat: false,
    undoCount: 0,
    generated: false,
  },
  {
    name: "undo restores the generated alias after an identical replacement",
    repeat: false,
    undoCount: 1,
    generated: true,
  },
  {
    name: "undoing only the second identical replacement keeps the manual alias",
    repeat: true,
    undoCount: 1,
    generated: false,
  },
  {
    name: "undoing both identical replacements restores the generated alias",
    repeat: true,
    undoCount: 2,
    generated: true,
  },
]) {
  test(name, async ({ page }) => {
    const sql = page.locator("textarea");
    await expect(sql).toHaveValue(initialQuery);
    await sql.evaluate((element) => {
      const input = element as HTMLTextAreaElement;
      input.focus();
      input.setSelectionRange("SELECT ".length, "SELECT 1 AS value".length);
    });
    await page.keyboard.insertText("1 AS value");
    if (repeat) {
      await sql.evaluate((element) => {
        const input = element as HTMLTextAreaElement;
        input.setSelectionRange("SELECT 1 AS ".length, "SELECT 1 AS value".length);
      });
      await page.keyboard.insertText("value");
    }
    for (let count = 0; count < undoCount; count++) await sql.press("ControlOrMeta+z");
    await expect(sql).toHaveValue(initialQuery);
    await page.getByRole("button", { name: "LEFT JOIN archive" }).click();
    const expected = generated ? initialQuery.replace(" AS value", " AS value_2") : initialQuery;
    await expect(sql).toHaveValue(expected + joinSql);
  });
}

for (const { name, key, expected } of [
  {
    name: "manually deleting a suffix keeps the edited alias on JOIN",
    key: "Backspace",
    expected: initialQuery,
  },
  {
    name: "undoing a suffix restores the generated alias on JOIN",
    key: "ControlOrMeta+z",
    expected: initialQuery.replace(" AS value", " AS value_2"),
  },
]) {
  test(name, async ({ page }) => {
    const sql = page.locator("textarea");
    await expect(sql).toHaveValue(initialQuery);
    await sql.evaluate((element) => {
      const input = element as HTMLTextAreaElement;
      const end = "SELECT 1 AS value".length;
      input.focus();
      input.setSelectionRange(end, end);
    });
    await page.keyboard.type("x");
    await expect(sql).toHaveValue(initialQuery.replace(" AS value", " AS valuex"));
    await sql.press(key);
    await expect(sql).toHaveValue(initialQuery);
    await page.getByRole("button", { name: "LEFT JOIN archive" }).click();
    await expect(sql).toHaveValue(expected + joinSql);
  });
}

test("adding a projection after the alias keeps it generated on JOIN", async ({ page }) => {
  const sql = page.locator("textarea");
  await expect(sql).toHaveValue(initialQuery);
  await sql.evaluate((element) => {
    const input = element as HTMLTextAreaElement;
    const end = "SELECT 1 AS value".length;
    input.focus();
    input.setSelectionRange(end, end);
  });
  const projection = ", 2 AS second";
  await page.keyboard.insertText(projection);
  await page.getByRole("button", { name: "LEFT JOIN archive" }).click();
  await expect(sql).toHaveValue(
    initialQuery.replace(" AS value", " AS value_2" + projection) + joinSql,
  );
});

test("undoing an IME composition restores the generated alias", async ({ page }) => {
  const sql = page.locator("textarea");
  await expect(sql).toHaveValue(initialQuery);
  await sql.evaluate((element) => {
    const input = element as HTMLTextAreaElement;
    input.focus();
    input.setSelectionRange("SELECT 1 AS ".length, "SELECT 1 AS value".length);
  });
  await composeAlias(page);
  await sql.press("ControlOrMeta+z");
  await expect(sql).toHaveValue(initialQuery);
  await page.getByRole("button", { name: "LEFT JOIN archive" }).click();
  await expect(sql).toHaveValue(initialQuery.replace(" AS value", " AS value_2") + joinSql);
});

test("browser undo and redo keep the JOIN and its generated alias together", async ({ page }) => {
  const sql = page.locator("textarea");
  const join = page.getByRole("button", { name: "LEFT JOIN archive" });
  await expect(sql).toHaveValue(initialQuery);
  await sql.evaluate((element) => {
    const input = element as HTMLTextAreaElement;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
  const comment = "\n-- before join";
  await page.keyboard.insertText(comment);
  await expect(sql).toHaveValue(initialQuery + comment);

  const joinedQuery = initialQuery.replace(" AS value", " AS value_2") + joinSql + comment;
  await join.click();
  await expect(sql).toHaveValue(joinedQuery);
  await sql.press("ControlOrMeta+z");
  await expect(sql).toHaveValue(initialQuery + comment);
  await sql.press("ControlOrMeta+Shift+z");
  await expect(sql).toHaveValue(joinedQuery);

  await sql.press("ControlOrMeta+z");
  await join.click();
  await expect(sql).toHaveValue(joinedQuery);
});

test.describe("Monaco", () => {
  test.use({ fallback: false });

  for (const { action, redo, composition, projection } of [
    { action: "undoing an identical replacement", redo: false, composition: false },
    { action: "redoing an identical replacement", redo: true, composition: false },
    { action: "undoing an identical IME composition", redo: false, composition: true },
    {
      action: "adding a projection after undoing an identical replacement",
      redo: false,
      composition: false,
      projection: ", 2 AS second",
    },
  ]) {
    test(`${action} restores the alias state on JOIN`, async ({ page }) => {
      const lines = page.locator(".monaco-editor .view-line");
      const firstLine = lines.first();
      await expect(firstLine).toHaveText("SELECT 1 AS value");
      await firstLine.click();
      await page.keyboard.press("ControlOrMeta+Home");
      await page.keyboard.press("End");
      for (const _ of "value") await page.keyboard.press("Shift+ArrowLeft");
      if (composition) await composeAlias(page);
      else await page.keyboard.insertText("value");

      await page.keyboard.press("ControlOrMeta+z");
      if (redo) {
        await page.keyboard.press("ArrowLeft");
        await page.keyboard.press("ControlOrMeta+Shift+z");
      }
      if (projection) await page.keyboard.insertText(projection);
      await page.getByRole("button", { name: "LEFT JOIN archive" }).click();
      const alias = redo ? "value" : "value_2";
      const expected = initialQuery.replace(" AS value", " AS " + alias + (projection ?? ""));
      await expect(lines).toHaveText((expected + joinSql).split("\n"));
    });
  }
});
