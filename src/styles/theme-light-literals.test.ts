/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

const SOURCE = resolve(process.cwd(), "src");
const DARK_ROOT = ':root[data-theme="dark"]';

function cssFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return cssFiles(path);
    return entry.name.endsWith(".css") ? [path] : [];
  });
}

const isLight = (red: number, green: number, blue: number) =>
  red >= 200 && green >= 200 && blue >= 200;

/** Light colour literals in a declaration value. A var() fallback is skipped: every theme defines the variable. */
function lightLiterals(value: string): string[] {
  let rest = value;
  let previous;
  do {
    previous = rest;
    rest = rest.replace(/var\([^()]*(?:\([^()]*\)[^()]*)*\)/g, "");
  } while (rest !== previous);

  const found: string[] = [];
  // Both rgb(255, 255, 255) and the space form rgb(255 255 255 / 80%).
  for (const [literal, red, green, blue] of rest.matchAll(
    /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/g,
  )) {
    if (isLight(Number(red), Number(green), Number(blue))) found.push(literal);
  }
  for (const [literal] of rest.matchAll(/#[0-9a-f]{3,8}\b/gi)) {
    let hex = literal.slice(1);
    if (hex.length <= 4) hex = [...hex.slice(0, 3)].map((digit) => digit + digit).join("");
    const [red, green, blue] = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
    if (hex.length >= 6 && isLight(red, green, blue)) found.push(literal);
  }
  if (/\bwhite\b/i.test(rest)) found.push("white");
  return found;
}

/**
 * A rule that paints a fixed light colour reads as a white block in the dark theme unless the
 * same selector has a dark rule. Take the colour from a theme variable instead.
 */
function unthemedLightColours(source: string): string[] {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
    selector: selector.trim().replace(/\s+/g, " "),
    body,
  }));
  const darkened = new Set(
    rules
      .filter((rule) => rule.selector.startsWith(DARK_ROOT))
      .map((rule) => rule.selector.slice(DARK_ROOT.length).trim()),
  );

  return rules.flatMap(({ selector, body }) => {
    if (selector.includes('[data-theme="dark"]') || darkened.has(selector)) return [];
    return [...body.matchAll(/(?:^|;)\s*([a-z-]+)\s*:\s*([^;]+)/gi)]
      .filter(([, property]) => !property.startsWith("--"))
      .flatMap(([, property, value]) =>
        lightLiterals(value).map((literal) => `${selector} { ${property}: ${literal} }`),
      );
  });
}

describe("colours that follow the theme", () => {
  it("leaves no fixed light colour in a stylesheet without a dark rule for it", () => {
    const offenders = cssFiles(SOURCE).flatMap((file) =>
      unthemedLightColours(readFileSync(file, "utf8")).map(
        (rule) => `${relative(SOURCE, file)}: ${rule}`,
      ),
    );

    expect(offenders).toEqual([]);
  });

  it("flags a fixed light background and lets a theme variable or a dark rule through", () => {
    expect(unthemedLightColours(".mask { background: rgba(246, 248, 251, 0.9); }")).toEqual([
      ".mask { background: rgba(246, 248, 251 }",
    ]);
    expect(
      unthemedLightColours(".glow { box-shadow: inset 0 1px 0 rgb(255 255 255 / 8%); }"),
    ).toEqual([".glow { box-shadow: rgb(255 255 255 }"]);
    expect(
      unthemedLightColours(
        ".mask { background: color-mix(in srgb, var(--color-bg-page) 90%, transparent); }",
      ),
    ).toEqual([]);
    expect(unthemedLightColours(".card { background: var(--color-bg-surface, #fff); }")).toEqual(
      [],
    );
    expect(
      unthemedLightColours(
        '.art { background: #ffffff; } :root[data-theme="dark"] .art { background: #1a1d23; }',
      ),
    ).toEqual([]);
  });
});
