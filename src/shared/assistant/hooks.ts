/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useLayoutEffect, useRef } from "react";
import { useMatches } from "react-router-dom";

import { pageChanged, registerPage, shown, type ShownResources } from "./registry";
import { assistantMeta } from "./route-directory";
import type { AssistantPageOptions, AssistantResource } from "./types";

/** The id of the page that is open, as its route declares it. */
export function useAssistantPageId() {
  const match = [...useMatches()].reverse().find((item) => assistantMeta(item.handle));
  return assistantMeta(match?.handle)?.pageId ?? "";
}

/** Tells the assistant what is on screen and what the page can do, while it is mounted. */
export function useAssistantPage(options: AssistantPageOptions) {
  const page = useRef(options);
  const told = JSON.stringify([
    options.context,
    options.actions?.map((action) => action.id),
    options.agents?.map((agent) => [
      agent.id,
      agent.name,
      agent.description,
      agent.suggestions,
      Boolean(agent.past),
      agent.byDefault,
      agent.takesModel,
      agent.waits,
      Boolean(agent.addToRun),
    ]),
  ]);

  useLayoutEffect(() => {
    page.current = options;
  });
  useEffect(() => registerPage(page), []);
  useEffect(() => pageChanged(), [told]);
}

/** Loads again what the page shows when the assistant changed it. */
export function useAssistantRefresh(
  resources: AssistantResource[],
  reload: ShownResources["reload"],
  options?: { dirty?: boolean },
) {
  const entry = useRef<ShownResources>({ resources, reload, dirty: options?.dirty });

  useLayoutEffect(() => {
    entry.current = { resources, reload, dirty: options?.dirty };
  });
  useEffect(() => {
    shown.add(entry);
    return () => void shown.delete(entry);
  }, []);
}
