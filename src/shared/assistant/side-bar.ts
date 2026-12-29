/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useState, useSyncExternalStore } from "react";

// The docked panel can leave a page too little room for a side bar of its own.

let tight = false;
const listeners = new Set<() => void>();

export function setPageTight(next: boolean) {
  if (next === tight) return;
  tight = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Whether a side bar is folded: as the user chose, but folded at first for as long as the panel
 * takes the room. Unfolding it then does not change the choice for the rest of the time.
 */
export function useSideBarFolded(
  chosen: boolean,
  choose: (folded: boolean) => void,
): [boolean, (folded: boolean) => void] {
  const beside = useSyncExternalStore(subscribe, () => tight);
  const [folded, setFolded] = useState(true);
  return beside ? [folded, setFolded] : [chosen, choose];
}
