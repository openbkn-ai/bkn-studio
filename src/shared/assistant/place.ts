/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useSyncExternalStore } from "react";

// A page may have a place of its own for the panel, such as a tab of its side column: while that
// is there the panel is drawn in it instead of beside the page.

type Place = {
  element: HTMLElement;
  /** The place is in sight: its tab is the one open. */
  shown: boolean;
  show: () => void;
};

let place: Place | null = null;
const listeners = new Set<() => void>();

export function setPlace(next: Place | null) {
  place = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const getAssistantPlace = () => place;
export const useAssistantPlace = () => useSyncExternalStore(subscribe, getAssistantPlace);
