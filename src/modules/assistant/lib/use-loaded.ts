/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * What a loader answered, read again when the key changes or on reload. A failed read keeps what
 * was shown and says why in `error`.
 */
export function useLoaded<T>(loader: () => Promise<T>, key = "") {
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>();
  const latest = useRef(loader);
  const round = useRef(0);
  latest.current = loader;

  const reload = useCallback(async () => {
    const mine = ++round.current;
    setLoading(true);
    try {
      const next = await latest.current();
      if (mine !== round.current) return;
      setData(next);
      setError(undefined);
    } catch (cause) {
      if (mine === round.current) setError(cause);
    } finally {
      if (mine === round.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [key, reload]);

  return { data, loading, error, reload, setData, setError };
}
