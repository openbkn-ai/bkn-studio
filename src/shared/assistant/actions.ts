/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { AssistantPageAction } from "./types";

// The actions most pages share, so that each is named and described the same way.

function textAction(
  id: string,
  description: string,
  name: string,
  run: (value: string) => void,
): AssistantPageAction {
  return {
    id,
    description,
    params: { type: "object", properties: { [name]: { type: "string" } }, required: [name] },
    run: (args) => run(args[name] as string),
  };
}

export function filterByNameAction(run: (name: string) => void) {
  return textAction(
    "filter_by_name",
    "Filter the list by name. An empty name clears the filter.",
    "name",
    run,
  );
}

export function selectAction(run: (id: string) => void) {
  return textAction("select", "Select one item of the list by its id.", "id", run);
}

export function openDetailAction(run: (id: string) => void) {
  return textAction("open_detail", "Open the details of one item by its id.", "id", run);
}

export function switchTabAction(tabs: string[], run: (tab: string) => void): AssistantPageAction {
  return {
    id: "switch_tab",
    description: "Show another tab of the page.",
    params: {
      type: "object",
      properties: { tab: { type: "string", enum: tabs } },
      required: ["tab"],
    },
    run: (args) => run(args.tab as string),
  };
}
