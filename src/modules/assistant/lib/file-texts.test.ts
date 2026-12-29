/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import { fileTexts } from "./file-texts";

describe("fileTexts", () => {
  it("sends text as text and of anything else only the name", async () => {
    const files = [
      new File(["select 1"], "query.sql"),
      new File([new Uint8Array([1, 2])], "photo.png", { type: "image/png" }),
    ];

    await expect(fileTexts(files)).resolves.toEqual([
      { name: "query.sql", text: "select 1" },
      { name: "photo.png", text: "" },
    ]);
  });

  it("keeps all files together within what the server takes", async () => {
    const files = [0, 1, 2].map((index) => new File(["x".repeat(20_000)], `${index}.txt`));

    const texts = (await fileTexts(files)).map((file) => file.text);

    expect(texts[0]).toHaveLength(20_000);
    expect(texts.join("").length).toBeLessThanOrEqual(30_000);
    expect(texts[1]?.startsWith("x")).toBe(true);
    expect(texts[2]).toBe("");
  });
});
