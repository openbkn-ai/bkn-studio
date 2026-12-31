/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useSyncExternalStore } from "react";

/**
 * What the bell shows, in the order the settings list it: the number of todos and unread
 * notifications, a dot while there are any, or the number of todos and notifications not yet
 * seen, which opening the panel clears.
 */
export const bellModes = ["number", "dot", "once"] as const;
export type BellMode = (typeof bellModes)[number];

const storageKey = "openbkn-notification-bell";
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Changed in another tab.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function storedBellMode(): BellMode {
  const stored = window.localStorage.getItem(storageKey);
  return bellModes.find((mode) => mode === stored) ?? "number";
}

/** The user's choice, kept in this browser like the theme and the language. */
export function useBellMode() {
  return useSyncExternalStore(subscribe, storedBellMode);
}

export function setBellMode(mode: BellMode) {
  window.localStorage.setItem(storageKey, mode);
  listeners.forEach((listener) => listener());
}
