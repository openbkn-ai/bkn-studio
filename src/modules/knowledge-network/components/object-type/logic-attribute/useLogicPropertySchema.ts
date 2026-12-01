/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useState } from "react";

import { getKnowledgeNetworkObjectTypeDetail } from "@/modules/knowledge-network/services/object-type.service";
import { listKnowledgeNetworkRelationTypePage } from "@/modules/knowledge-network/services/relation-type.service";

import type { LogicRelationType } from "./logic-builder";

export type LogicSchemaProperty = { displayName?: string; name: string; type?: string };

export type LogicPropertySchema = {
  loading: boolean;
  /** The properties of each related object type, by id, as far as they have been read. */
  properties: Readonly<Record<string, LogicSchemaProperty[]>>;
  /** The relation types the object type is the source or target of. */
  relations: LogicRelationType[];
};

const EMPTY: LogicPropertySchema = { loading: false, properties: {}, relations: [] };
/** Related object types read at once. */
const DETAIL_BATCH = 6;

/**
 * The relation types around a saved object type and the properties of the object types they lead
 * to, read each time the drawer opens. An unsaved object type has no relations yet.
 */
export function useLogicPropertySchema(input: {
  networkId: string;
  objectTypeId: string;
  open: boolean;
}): LogicPropertySchema {
  const { networkId, objectTypeId, open } = input;
  const [schema, setSchema] = useState<LogicPropertySchema>(EMPTY);

  useEffect(() => {
    if (!open || !networkId || !objectTypeId) {
      setSchema(EMPTY);
      return;
    }
    let cancelled = false;
    setSchema({ ...EMPTY, loading: true });
    void (async () => {
      const page = await listKnowledgeNetworkRelationTypePage(networkId, {
        boundObjectTypeId: objectTypeId,
        direction: "asc",
        limit: -1,
        offset: 0,
        sort: "name",
      }).catch(() => null);
      if (cancelled) return;
      const relations: LogicRelationType[] = (page?.entries ?? []).map((item) => ({
        id: item.id,
        name: item.name,
        sourceObjectTypeId: item.sourceObjectTypeId,
        sourceObjectTypeName: item.sourceObjectTypeName,
        targetObjectTypeId: item.targetObjectTypeId,
        targetObjectTypeName: item.targetObjectTypeName,
      }));
      setSchema({ loading: true, properties: {}, relations });
      // The current object type's properties come from the form being edited, not from here.
      const related = [
        ...new Set(relations.flatMap((item) => [item.sourceObjectTypeId, item.targetObjectTypeId])),
      ].filter((id) => id && id !== objectTypeId);
      const properties: Record<string, LogicSchemaProperty[]> = {};
      for (let start = 0; start < related.length; start += DETAIL_BATCH) {
        const details = await Promise.all(
          related.slice(start, start + DETAIL_BATCH).map((id) =>
            getKnowledgeNetworkObjectTypeDetail(networkId, id, {
              includeOperations: false,
              skipErrorToast: true,
            }).catch(() => null),
          ),
        );
        if (cancelled) return;
        for (const detail of details) {
          if (!detail) continue;
          properties[detail.id] = detail.dataProperties.map((property) => ({
            displayName: property.displayName,
            name: property.name,
            type: property.type,
          }));
        }
        setSchema({
          loading: start + DETAIL_BATCH < related.length,
          properties: { ...properties },
          relations,
        });
      }
      if (!cancelled) setSchema({ loading: false, properties, relations });
    })();
    return () => {
      cancelled = true;
    };
  }, [networkId, objectTypeId, open]);

  return schema;
}
