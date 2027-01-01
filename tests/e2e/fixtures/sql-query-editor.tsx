/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { App } from "antd";
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import "@/app/locales/i18n";
import "@/styles/global.css";
import { AppServicesProvider, AppServicesProviderBridge } from "@/framework/context/app-context";
import { createRuntimeConfig } from "@/framework/runtime/config";
import { SqlQueryViewEditor } from "@/modules/data-catalog/components/SqlQueryViewEditor";
import type { CatalogResource } from "@/modules/data-catalog/types/data-catalog";

const initialQuery = "SELECT 1 AS value\nFROM {{source-1}} AS t1";
const source: CatalogResource = {
  id: "source-1",
  catalogId: "sql-editor-catalog",
  category: "table",
  name: "orders",
  description: "",
  columnCount: 1,
  rowCount: 0,
  sourceIdentifier: "public.orders",
  localIndexStatus: "unavailable",
  operations: ["view_detail", "query_data"],
  updateTime: "-",
  expectedUpdateTime: 0,
  schema: [{ name: "embedding", type: "other" }],
};
const selectedTables: CatalogResource[] = [
  source,
  {
    ...source,
    id: "archive",
    name: "archive",
    sourceIdentifier: "public.archive",
    schema: [{ name: "value", type: "integer" }],
  },
];

function SqlQueryEditorFixture() {
  const [query, setQuery] = useState(initialQuery);
  const generated = useRef({
    query: initialQuery,
    projections: [{ start: "SELECT ".length, alias: "value" }],
  });
  return (
    <SqlQueryViewEditor
      catalogId={source.catalogId}
      query={query}
      generatedProjections={generated}
      selectedTables={selectedTables}
      onChange={setQuery}
      onPreview={() => {}}
      onTableAdded={() => {}}
    />
  );
}

createRoot(document.getElementById("root")!).render(
  <AppServicesProvider runtimeConfig={createRuntimeConfig()} updateLocale={async () => {}}>
    <App>
      <AppServicesProviderBridge>
        <SqlQueryEditorFixture />
      </AppServicesProviderBridge>
    </App>
  </AppServicesProvider>,
);
