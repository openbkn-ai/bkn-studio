/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { getAssistantPlace, useAssistantPlace } from "@/shared/assistant";

import { createStore } from "./store";

export type AssistantView = "chat" | "activity" | "task" | "settings";

/** One item to show, as a notification link names it. */
export type AssistantFocus = {
  kind: "task" | "approval" | "schedule" | "message" | "group";
  id: string;
};

type Shown = { view: AssistantView; focus: AssistantFocus | null };

const OPEN_KEY = "bkn-studio.assistant.open";

/** The panel beside the page: whether it is there, how wide, and what it shows. */
export const panelStore = createStore<
  Shown & {
    open: boolean;
    /** Over the whole page area, with the conversations beside. */
    wide: boolean;
    /** The views to go back to, the last one first left. */
    trail: Shown[];
  }
>({
  // This tab had it open before the page was loaded again.
  open: window.sessionStorage.getItem(OPEN_KEY) === "1",
  wide: false,
  view: "chat",
  focus: null,
  trail: [],
});

function setOpen(open: boolean) {
  window.sessionStorage.setItem(OPEN_KEY, open ? "1" : "0");
  panelStore.set({ open });
}

/** Whether the panel is in sight: beside the page, or in the place the page has for it. */
export function usePanelShown() {
  const place = useAssistantPlace();
  const { open } = panelStore.use();
  return place ? place.shown : open;
}

export function showPanel() {
  const place = getAssistantPlace();
  if (place) place.show();
  else setOpen(true);
}

/** Puts the panel away; one that has a place on the page stays there. */
export const hidePanel = () => setOpen(false);

export function togglePanel() {
  if (getAssistantPlace() || !panelStore.get().open) showPanel();
  else hidePanel();
}

/** Shows a view, with the present one to go back to; the conversation is where every way ends. */
export function openView(view: AssistantView, focus: AssistantFocus | null = null) {
  const now = panelStore.get();
  const stays = now.view === view && view !== "task";
  panelStore.set({
    view,
    focus,
    trail:
      view === "chat"
        ? []
        : stays
          ? now.trail
          : [...now.trail, { view: now.view, focus: now.focus }],
  });
  showPanel();
}

export function goBack() {
  const { trail } = panelStore.get();
  panelStore.set({
    ...(trail.at(-1) ?? { view: "chat", focus: null }),
    trail: trail.slice(0, -1),
  });
}
