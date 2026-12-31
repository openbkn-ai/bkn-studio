/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useContext, useMemo } from "react";
import { UNSAFE_DataRouterContext } from "react-router-dom";

import { pagePath, routeDirectory, runClientAction } from "@/shared/assistant";

const PREFIX = "page:";

export const isPageLink = (href: string | undefined): href is string =>
  Boolean(href?.startsWith(PREFIX));

/** The page and parameters of a link such as `page:kn.object-type?object_type_id=…`. */
function read(link: string) {
  const [pageId, query] = link.slice(PREFIX.length).split("?");
  return { pageId, params: Object.fromEntries(new URLSearchParams(query)) };
}

/** The address a link of an answer names, or nothing when there is no such page here. */
export function usePageLink(link: string) {
  const router = useContext(UNSAFE_DataRouterContext)?.router;
  return useMemo(() => {
    const { pageId, params } = read(link);
    const page = routeDirectory(router?.routes ?? []).find((entry) => entry.pageId === pageId);
    return page && pagePath(page, params);
  }, [link, router]);
}

/** Goes there as the assistant does, which asks first when the page has edits to lose. */
export function openPageLink(link: string) {
  const { pageId, params } = read(link);
  void runClientAction(
    { kind: "navigate", page_id: pageId, params },
    {
      threadId: "",
      files: [],
      signal: new AbortController().signal,
      emit: () => {},
      keep: () => {},
    },
  );
}
