/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { createStore } from "./store";

const WIDTH_KEY = "bkn-studio.assistant.width";

export const DEFAULT_WIDTH = 448;
const MIN_WIDTH = 360;
/** What the page beside the panel keeps at least. */
const MIN_PAGE = 560;

/** The widths the panel can have in the window as it is now. */
export function widthLimits() {
  return { min: MIN_WIDTH, max: Math.max(MIN_WIDTH, window.innerWidth - MIN_PAGE) };
}

/** What the user chose about the display, kept in this browser. */
export const prefsStore = createStore({
  /** As chosen; a smaller window shows it narrower without forgetting it. */
  width: Number(window.localStorage.getItem(WIDTH_KEY)) || DEFAULT_WIDTH,
});

export function setWidth(next: number) {
  const { min, max } = widthLimits();
  const width = Math.round(Math.min(max, Math.max(min, next)));
  window.localStorage.setItem(WIDTH_KEY, String(width));
  prefsStore.set({ width });
}
