/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { BackendIndexConfig } from "../services/resource.service";
import type { ResourceLocalIndexStatus } from "./data-catalog";

/** Keep server metadata alongside editable fields; unknown schema keywords survive a PUT. */
export type ApiResourceField = Record<string, unknown> & {
  name: string;
  original_name: string;
  type: string;
  display_name?: string;
  description?: string;
  filterable?: boolean;
  attributes?: Record<string, unknown> | null;
};

export type ApiResourceInput = {
  catalog_id: string;
  name: string;
  description: string;
  tags: string[];
  enabled: boolean;
  schema_definition: ApiResourceField[];
  api_definition: Record<string, unknown>;
};

export type ApiResource = ApiResourceInput & {
  id: string;
  source_identifier: string;
  category: "api";
  api_effect_type: "read";
  update_time: number;
  status: string;
  local_status?: ResourceLocalIndexStatus;
  index_name?: string;
  index_config?: BackendIndexConfig | null;
  operations: string[];
  create_time?: number;
  creator?: { id?: string; name?: string };
  updater?: { id?: string; name?: string };
};

export type ApiResourceQuery = {
  ignore_local_index?: boolean;
  filter_condition?: Record<string, unknown>;
  paging?: { mode: "single"; offset?: number; limit?: number };
  need_total?: boolean;
};

/** Transient candidate verification; never persisted as part of the Resource definition. */
export type ApiResourceValidation = Pick<ApiResourceQuery, "filter_condition" | "paging">;

export type ApiResourcePreview = {
  schema_definition: ApiResourceField[];
  entries: Record<string, unknown>[];
  api_definition?: {
    response: {
      content_type: string;
      statuses: Record<string, Record<string, unknown>>;
    };
  };
  api_preview: {
    status_code: number;
    content_type: string;
    state: "ready" | "choose_result_rows" | "provide_schema";
    result_rows_candidates?: string[];
  };
};

export type ApiResourceResult = {
  entries: Record<string, unknown>[];
  query_source?: "local_index" | "source";
  is_approximate?: boolean;
  total_count?: number | string;
  paging?: Record<string, unknown>;
  warnings?: unknown[];
};
