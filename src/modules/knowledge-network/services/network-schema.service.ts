/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { http } from "@/framework/request/http";
import { transformPrecisionSafeJSONResponse } from "@/framework/request/precision-safe-json";
import type {
  BackendListResponse,
  BackendObjectType,
} from "@/modules/knowledge-network/services/mappers/backend-types";
import { listKnowledgeNetworkObjectTypes } from "@/modules/knowledge-network/services/object-type.service";
import { listKnowledgeNetworkRelationTypes } from "@/modules/knowledge-network/services/relation-type.service";

/*
 * What a page needs to know about a network's model, read from bkn-backend. Pages read these,
 * not Context Loader: its answers are shaped for agents and narrow past their limits.
 */

export type NetworkSchemaObjectType = { id: string; name: string; color?: string };

export type NetworkSchemaRelationType = {
  id: string;
  name: string;
  sourceId: string;
  targetId: string;
  join?: { sourceProperty: string; targetProperty: string };
};

export type NetworkSchema = {
  objectTypes: NetworkSchemaObjectType[];
  relationTypes: NetworkSchemaRelationType[];
};

/** Every object type and relation type of the network the caller may see. */
export async function loadNetworkSchema(
  networkId: string,
  options?: { includeRelationJoins?: boolean },
): Promise<NetworkSchema> {
  const [objectTypes, relationTypes] = await Promise.all([
    listKnowledgeNetworkObjectTypes(networkId, { skipErrorToast: true }),
    listKnowledgeNetworkRelationTypes(networkId, {
      skipErrorToast: true,
      ...(options?.includeRelationJoins ? { includePropertyMappings: true } : {}),
    }),
  ]);
  return {
    objectTypes: objectTypes.map(({ id, name, color }) => ({ id, name, color })),
    relationTypes: relationTypes.map((item) => ({
      id: item.id,
      name: item.name,
      sourceId: item.sourceObjectTypeId,
      targetId: item.targetObjectTypeId,
      ...(item.propertyMappings?.length === 1 && item.mappingMode === "direct"
        ? {
            join: {
              sourceProperty: item.propertyMappings[0].sourcePropertyName,
              targetProperty: item.propertyMappings[0].targetPropertyName,
            },
          }
        : {}),
    })),
  };
}

/** How many object types one definition read names; the ids travel in the path. */
export const OBJECT_TYPE_DEFINITION_BATCH = 50;

/**
 * The full definitions of the given object types (properties, primary keys, display key, data
 * source), as bkn-backend returns them. Read in batches; an unknown id fails its batch, so pass
 * ids from the network's lists.
 */
export async function getObjectTypeDefinitions(
  networkId: string,
  objectTypeIds: readonly string[],
): Promise<BackendObjectType[]> {
  const batches: string[][] = [];
  for (let start = 0; start < objectTypeIds.length; start += OBJECT_TYPE_DEFINITION_BATCH) {
    batches.push(objectTypeIds.slice(start, start + OBJECT_TYPE_DEFINITION_BATCH));
  }
  const pages = await Promise.all(
    batches.map((ids) =>
      http.get<BackendListResponse<BackendObjectType>>(
        `/bkn-backend/v1/knowledge-networks/${encodeURIComponent(networkId)}/object-types/${ids.map(encodeURIComponent).join(",")}`,
        { skipErrorToast: true, transformResponse: transformPrecisionSafeJSONResponse },
      ),
    ),
  );
  return pages.flatMap((page) => page.data.entries ?? []);
}
