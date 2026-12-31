/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useCallback, useEffect, useState } from "react";

import { type CatalogRecord, hasCatalogOperation, listCatalogs } from "@/shared/catalog";

/** The catalogs where the current account can make a Dataset and write its data. */
export function useDatasetCatalogs(enabled: boolean) {
  const [catalogs, setCatalogs] = useState<CatalogRecord[]>();
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    try {
      const { items } = await listCatalogs(
        { enabled: true, keyword: "", page: 1, pageSize: 500, type: "logical" },
        { skipErrorToast: true },
      );
      setCatalogs(
        items.filter(
          (catalog) =>
            catalog.type === "logical" &&
            catalog.enabled &&
            !catalog.builtin &&
            hasCatalogOperation(catalog, "resource_manage") &&
            hasCatalogOperation(catalog, "data_write"),
        ),
      );
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (enabled) {
      void reload();
    }
  }, [enabled, reload]);

  return { catalogs, failed, reload };
}
