/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { setPlace } from "./place";

/** Where a page has the panel. `onShow` brings it into sight when something is said there. */
export function AssistantPlace({ shown, onShow }: { shown: boolean; onShow: () => void }) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const show = useRef(onShow);

  useLayoutEffect(() => {
    show.current = onShow;
  });
  useEffect(() => {
    if (!element) return;
    setPlace({ element, shown, show: () => show.current() });
    return () => setPlace(null);
  }, [element, shown]);

  return <div ref={setElement} style={{ display: "flex", flex: 1, minHeight: 0 }} />;
}
