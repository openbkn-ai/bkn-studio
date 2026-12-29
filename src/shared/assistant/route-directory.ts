/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { generatePath, type RouteObject } from "react-router-dom";

import type { AssistantRouteMeta } from "./types";

export type AssistantDestination = {
  pageId: string;
  path: string;
  params: string[];
  query: string[];
};

export function assistantMeta(handle: unknown) {
  return (handle as { assistant?: AssistantRouteMeta } | undefined)?.assistant;
}

/** The pages of the route table that declare `handle.assistant`, with their full paths. */
export function routeDirectory(routes: RouteObject[], base = ""): AssistantDestination[] {
  return routes.flatMap((route) => {
    const path = !route.path
      ? base
      : route.path.startsWith("/")
        ? route.path
        : `${base.replace(/\/$/, "")}/${route.path}`;
    const meta = assistantMeta(route.handle);
    return [
      // An index route is its parent's page under the same path.
      ...(meta && !route.index
        ? [
            {
              pageId: meta.pageId,
              path: path || "/",
              params: meta.params ?? [],
              query: meta.query ?? [],
            },
          ]
        : []),
      ...routeDirectory(route.children ?? [], path),
    ];
  });
}

/** The address of a page, or nothing when a parameter it needs is missing. */
export function pagePath(page: AssistantDestination, params: Record<string, unknown>) {
  const pattern = page.path.replace(/\/\*$/, "");
  const values: Record<string, string> = {};
  for (const [index, name] of (pattern.match(/:[\w-]+/g) ?? []).entries()) {
    const value = params[page.params[index]];
    if (typeof value !== "string" || !value || value === "." || value === "..") return undefined;
    values[name.slice(1)] = value;
  }
  const query = new URLSearchParams();
  for (const name of page.query) {
    const value = params[name];
    if (typeof value === "string" && value) query.set(name, value);
  }
  return generatePath(pattern, values) + (query.size ? `?${query}` : "");
}
