/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useLocation, useNavigate } from "react-router-dom";

import { CypherQueryScene } from "@/modules/knowledge-network/components/cypher/CypherQueryScene";
import { knowledgeNetworkReturnState } from "@/modules/knowledge-network/lib/knowledge-network-navigation";

/**
 * The data query page in a network's workspace. A build with the function toolboxes adds a
 * "publish as function" action beside the editor through the agentCypherPublishFunction slot.
 */
export function CypherQueryPage({ networkId, knId }: { networkId: string; knId: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <CypherQueryScene
      knId={knId}
      networkId={networkId}
      onEditObjectType={(objectTypeId) =>
        void navigate(
          `/knowledge-network/workspace/${encodeURIComponent(networkId)}/object-types/${encodeURIComponent(objectTypeId)}/edit`,
          { state: knowledgeNetworkReturnState(`${location.pathname}${location.search}`) },
        )
      }
    />
  );
}
