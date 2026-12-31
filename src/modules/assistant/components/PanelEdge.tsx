/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  DEFAULT_WIDTH,
  prefsStore,
  setWidth,
  widthLimits,
} from "@/modules/assistant/lib/prefs-store";
import { setPageTight } from "@/shared/assistant";

import styles from "./panel.module.css";

const STEP = 24;
/** From here on the panel lies beside the page, not over it: the same width as in `global.css`. */
const DOCKS_FROM = 1100;
/** What a page and its side bar need beside the panel. */
const ROOM = 960;

/** The panel's left edge: dragged, or moved with the arrow keys; a double click sets it back. */
export function PanelEdge() {
  const { t } = useTranslation();
  const { width: chosen } = prefsStore.use();
  const [dragging, setDragging] = useState(false);
  const [limits, setLimits] = useState(widthLimits);
  const width = Math.min(limits.max, Math.max(limits.min, chosen));

  useEffect(() => {
    const read = () => setLimits(widthLimits());
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);
  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--assistant-width", `${width}px`);
  }, [width]);
  const tight = window.innerWidth >= DOCKS_FROM && window.innerWidth - width < ROOM;
  useLayoutEffect(() => {
    setPageTight(tight);
    return () => setPageTight(false);
  }, [tight]);

  return (
    <div
      aria-label={t("globalAssistant.width")}
      aria-orientation="vertical"
      aria-valuemax={limits.max}
      aria-valuemin={limits.min}
      aria-valuenow={width}
      className={styles.edge}
      data-dragging={dragging || undefined}
      onDoubleClick={() => setWidth(DEFAULT_WIDTH)}
      onKeyDown={(event) => {
        const move = { ArrowLeft: STEP, ArrowRight: -STEP }[event.key];
        if (!move) return;
        event.preventDefault();
        setWidth(width + move);
      }}
      onPointerCancel={() => setDragging(false)}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
      }}
      onPointerMove={(event) => {
        if (dragging) setWidth(window.innerWidth - event.clientX);
      }}
      onPointerUp={() => setDragging(false)}
      role="separator"
      tabIndex={0}
      title={t("globalAssistant.width")}
    />
  );
}
