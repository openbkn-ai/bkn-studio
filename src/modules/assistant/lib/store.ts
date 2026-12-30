/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useSyncExternalStore } from "react";

/** State the panel, the top bar and the pages share, kept outside any one of them. */
export function createStore<State extends object>(initial: State) {
  let state = initial;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  const get = () => state;
  return {
    get,
    set(patch: Partial<State>) {
      state = { ...state, ...patch };
      listeners.forEach((listener) => listener());
    },
    reset() {
      this.set(initial);
    },
    use: () => useSyncExternalStore(subscribe, get),
    /**
     * One value of the state: the component renders again only when this value changes. Pick a
     * primitive or something the state holds; a new object each time would render forever.
     */
    usePart: <Part>(pick: (state: State) => Part) =>
      useSyncExternalStore(subscribe, () => pick(state)),
  };
}
