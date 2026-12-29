/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useMemo, useState } from "react";

import { graphOf, type GraphEdge } from "@/modules/assistant/lib/answer-blocks";
import { useLoaded } from "@/modules/assistant/lib/use-loaded";
import { OntologyGraphView } from "@/modules/knowledge-network/components/preview/OntologyGraphView";
import { listKnowledgeNetworkObjectTypes } from "@/modules/knowledge-network/services/object-type.service";

import styles from "./answer.module.css";

const NO_INDEX = new Set<string>();

/**
 * How a few things hang together, drawn as the ontology of a network is: an object type has the
 * same colour here as on the pages of its network.
 */
export default function Graph({ edges, networkId }: { edges: GraphEdge[]; networkId?: string }) {
  const { data: types, loading } = useLoaded(
    () =>
      networkId
        ? listKnowledgeNetworkObjectTypes(networkId, { skipErrorToast: true })
        : Promise.resolve([]),
    networkId,
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [named, setNamed] = useState(true);
  const graph = useMemo(() => graphOf(edges, types ?? []), [edges, types]);

  if (loading && !types) return <div className={styles.arriving} />;
  return (
    <figure
      aria-label={edges.map(({ from, to, label }) => `${from} ${label || "→"} ${to}`).join(", ")}
      className={styles.graph}
      style={{ height: Math.min(400, 200 + 20 * graph.nodes.length) }}
    >
      <OntologyGraphView
        compact
        edgeLabelsVisible={named}
        graph={graph}
        indexedIds={NO_INDEX}
        onEdgeLabelsVisibleChange={setNamed}
        onSelect={setSelected}
        responsiveFit
        selectedId={selected}
      />
    </figure>
  );
}
