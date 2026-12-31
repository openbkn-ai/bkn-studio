/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useCallback, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

// Parts of the panel that the page fills, such as the end of an answer its assistant gave: the page
// keeps the state and the handlers, the panel only the place.

const places = new Map<string, HTMLElement>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function AssistantSlotOutlet({ id }: { id: string }) {
  const place = useCallback(
    (element: HTMLDivElement) => {
      places.set(id, element);
      listeners.forEach((listener) => listener());
      return () => {
        places.delete(id);
        listeners.forEach((listener) => listener());
      };
    },
    [id],
  );
  return <div ref={place} />;
}

/**
 * Shows its content in the panel: under the answer of a turn when `id` is its `turnId`, or above
 * the composer while the user writes to an assistant of the page when `id` is that one's id.
 */
export function AssistantSlot({ id, children }: { id: string; children: ReactNode }) {
  const place = useSyncExternalStore(subscribe, () => places.get(id));
  return place ? createPortal(children, place) : null;
}
