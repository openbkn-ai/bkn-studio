/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { KnowledgeNetworkGraphSelection } from "@/modules/knowledge-network/lib/knowledge-network-navigation";

import type { ObjectTypeGraphSelectedResource } from "./ObjectTypeResourceGraph";

/** The selection to keep in the address for a resource the graph reports. */
export function graphSelectionOfResource(
  resource: ObjectTypeGraphSelectedResource,
): KnowledgeNetworkGraphSelection {
  if (resource.kind === "relation") return { id: resource.value.id, kind: "relation" };
  if (resource.kind === "object") return { id: resource.id, kind: "object" };
  return {
    id: resource.id,
    kind: resource.kind,
    ...(resource.kind === "metric" && resource.version ? { version: resource.version } : {}),
  };
}
