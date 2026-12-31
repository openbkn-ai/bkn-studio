/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useState } from "react";

import { typeColors } from "@/modules/knowledge-network/lib/graph-style";
import { listKnowledgeNetworkObjectTypes } from "@/modules/knowledge-network/services/object-type.service";

/**
 * The colour of every object type of a network, for graphs that hold only some of the types: a
 * colour depends on all of them. Empty until the types are read, and without a network.
 */
export function useTypeColors(networkId: string, refreshVersion = 0): ReadonlyMap<string, string> {
  const [colors, setColors] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    if (!networkId) return undefined;
    let current = true;
    listKnowledgeNetworkObjectTypes(networkId, { skipErrorToast: true }).then(
      (types) => {
        if (current) setColors(typeColors(types));
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [networkId, refreshVersion]);
  return colors;
}
