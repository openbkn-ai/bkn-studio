/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { listKnowledgeNetworkObjectTypes } from "@/modules/knowledge-network/services/object-type.service";

import type { Mention } from "./composer-store";
import { useLoaded } from "./use-loaded";

const SHOWN = 50;

/** The part after an "@" the user is writing, or nothing when they are not writing one. */
export const mentionQuery = (beforeCaret: string) =>
  /(?:^|[^\w.])@([^\s@]{0,30})$/.exec(beforeCaret)?.[1];

/** The object types of the network on screen that go with what follows the "@". */
export function useMentions(networkId: string | null, query: string | undefined): Mention[] {
  const wanted = query !== undefined && networkId;
  const { data = [] } = useLoaded(
    () =>
      wanted
        ? listKnowledgeNetworkObjectTypes(wanted, { skipErrorToast: true })
        : Promise.resolve([]),
    wanted || "",
  );
  if (!wanted) return [];
  const sought = query.toLowerCase();
  return data
    .filter(({ id, name }) => `${name} ${id}`.toLowerCase().includes(sought))
    .slice(0, SHOWN)
    .map(({ id, name }) => ({ type: "object_type", id, name }));
}
