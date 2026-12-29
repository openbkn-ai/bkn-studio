/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useState } from "react";

import type { Listed } from "@/modules/assistant/types/assistant";

import { useLoaded } from "./use-loaded";

/** A list read page by page; a new key or a reload starts again from the first page. */
export function usePaged<T>(loader: (cursor?: string) => Promise<Listed<T>>, key = "") {
  const [loadingMore, setLoadingMore] = useState(false);
  const { data, loading, error, reload, setData, setError } = useLoaded(() => loader(), key);

  const more = async () => {
    if (!data?.next_cursor) return;
    setLoadingMore(true);
    try {
      const next = await loader(data.next_cursor);
      setData({ ...next, entries: [...data.entries, ...next.entries] });
      setError(undefined);
    } catch (cause) {
      setError(cause);
    } finally {
      setLoadingMore(false);
    }
  };

  return {
    entries: data?.entries ?? [],
    loading: loading || loadingMore,
    error,
    more: data?.next_cursor ? () => void more() : undefined,
    reload,
  };
}
