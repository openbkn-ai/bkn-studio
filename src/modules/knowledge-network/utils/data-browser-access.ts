/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { hasKnowledgeNetworkRecordOperation } from "@/modules/knowledge-network/utils/record-operations";

/**
 * Whether the data browser may read an object type's rows. Unknown access (no operations read)
 * leaves the read to the server; known access needs the effective query_data operation.
 */
export function canQueryDataBrowserObjectType(objectType: { operations?: string[] }) {
  return (
    objectType.operations === undefined ||
    hasKnowledgeNetworkRecordOperation(objectType, "query_data")
  );
}
