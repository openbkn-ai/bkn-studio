/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/** What the natural-language box suggests asking, taken from the open network's own types. */
export type AskExample =
  { kind: "pair"; subject: string; related: string } | { kind: "object"; type: string };

type SchemaForExample = {
  object_types: Array<{ id: string; name?: string }>;
  relation_types: Array<{ id: string; name?: string; sourceId: string; targetId: string }>;
};

/**
 * Two related object types around the network's hub: the named type with the most relations,
 * paired with its best-connected named neighbour, so the example lands on core objects rather
 * than on whichever relation is listed first. Ties keep the network's own order, so the same
 * network always shows the same example. Without a named pair, the first named object type;
 * without that, nothing.
 */
export function pickAskExample(schema: SchemaForExample | null): AskExample | null {
  if (!schema) return null;
  const names = new Map<string, string>();
  for (const type of schema.object_types) {
    const name = type.name?.trim();
    if (name) names.set(type.id, name);
  }
  const neighbours = new Map<string, Set<string>>();
  const degree = new Map<string, number>();
  for (const { sourceId, targetId } of schema.relation_types) {
    if (sourceId === targetId || !names.has(sourceId) || !names.has(targetId)) continue;
    for (const [from, to] of [
      [sourceId, targetId],
      [targetId, sourceId],
    ] as const) {
      degree.set(from, (degree.get(from) ?? 0) + 1);
      const set = neighbours.get(from) ?? new Set<string>();
      set.add(to);
      neighbours.set(from, set);
    }
  }
  const mostConnected = (ids: Iterable<string>) => {
    let best: string | undefined;
    for (const id of ids) {
      if (best === undefined || (degree.get(id) ?? 0) > (degree.get(best) ?? 0)) best = id;
    }
    return best;
  };
  const ordered = schema.object_types.map((type) => type.id).filter((id) => degree.has(id));
  const hub = mostConnected(ordered);
  if (hub) {
    const related = mostConnected(ordered.filter((id) => neighbours.get(hub)?.has(id)));
    if (related) return { kind: "pair", subject: names.get(hub)!, related: names.get(related)! };
  }
  const first = schema.object_types.find((type) => names.has(type.id));
  return first ? { kind: "object", type: names.get(first.id)! } : null;
}
