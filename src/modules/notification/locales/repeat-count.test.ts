/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import i18next from "i18next";
import { beforeAll, describe, expect, it } from "vitest";

import { notificationEnUS } from "./en-US";
import { notificationZhCN } from "./zh-CN";

/* The repeat count shown under a notification that bkn-notify merged repeats into. */

const i18n = i18next.createInstance();

beforeAll(async () => {
  await i18n.init({
    fallbackLng: "en-US",
    lng: "zh-CN",
    resources: {
      "en-US": { translation: notificationEnUS },
      "zh-CN": { translation: notificationZhCN },
    },
  });
});

describe("repeat count", () => {
  it.each([
    ["zh-CN", 2, "共 2 次"],
    ["zh-CN", 120, "共 120 次"],
    ["en-US", 2, "2 times in all"],
    ["en-US", 120, "120 times in all"],
  ])("reads in %s for %i", (lng, count, text) => {
    expect(i18n.t("notificationCenter.repeated", { count, lng })).toBe(text);
  });
});
