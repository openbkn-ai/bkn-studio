/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { http } from "@/framework/request/http";
import type { BackendListResponse } from "@/modules/knowledge-network/services/mappers/backend-types";
import { useMock } from "@/modules/knowledge-network/services/shared/runtime";

type RiskTypeEntry = { id: string; name: string; operations?: string[] };

export async function listKnowledgeNetworkRiskTypes(networkId: string): Promise<RiskTypeEntry[]> {
  if (useMock) return [];

  const { data } = await http.get<BackendListResponse<RiskTypeEntry>>(
    `/bkn-backend/v1/knowledge-networks/${encodeURIComponent(networkId)}/risk-types`,
    { params: { limit: -1 }, skipErrorToast: true },
  );
  return data.entries;
}
