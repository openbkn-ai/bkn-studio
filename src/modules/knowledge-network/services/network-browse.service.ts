/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { listKnowledgeNetworkConceptGroups } from "@/modules/knowledge-network/services/concept-group.service";
import { getObjectTypeDefinitions } from "@/modules/knowledge-network/services/network-schema.service";
import {
  listKnowledgeNetworkObjectTypes,
  queryObjectTypeInstances,
} from "@/modules/knowledge-network/services/object-type.service";
import { listKnowledgeNetworkRelationTypes } from "@/modules/knowledge-network/services/relation-type.service";

/*
 * The network as the Context Loader console browses it and fills test requests from: object
 * types with their properties and data source, concept groups with their members, relation
 * types. Read from bkn-backend as the signed-in user, not through get_kn_detail: that answer is
 * shaped for agents and narrows to a navigation shell past its size budget. Field names follow
 * the console's request builders, which take these records as they are.
 */

export type BrowseDataSource = { type?: string; id: string; name?: string };

export type BrowseDataProperty = {
  name: string;
  display_name?: string;
  type?: string;
  comment?: string;
};

export type BrowseObjectType = {
  id: string;
  name?: string;
  comment?: string;
  color?: string;
  /** The caller's record operations on this object type. */
  operations?: string[];
  data_source?: BrowseDataSource | null;
  data_properties?: BrowseDataProperty[] | null;
};

export type BrowseConceptGroup = { id: string; name?: string; object_type_ids?: string[] };

export type BrowseRelationType = { id: string; name?: string; sourceId: string; targetId: string };

export type NetworkBrowseData = {
  object_types: BrowseObjectType[];
  concept_groups: BrowseConceptGroup[];
  relation_types: BrowseRelationType[];
};

function abortError() {
  return new DOMException("Aborted", "AbortError");
}

/** Settles with the read, or rejects as soon as the signal aborts; the read itself runs on. */
function untilAborted<T>(read: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return read;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    read.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

/** Every object type, concept group and relation type of the network the caller may see. */
export async function loadNetworkBrowseData(
  networkId: string,
  signal?: AbortSignal,
): Promise<NetworkBrowseData> {
  const [records, relationTypes, groups] = await untilAborted(
    Promise.all([
      listKnowledgeNetworkObjectTypes(networkId, { skipErrorToast: true }),
      listKnowledgeNetworkRelationTypes(networkId, { skipErrorToast: true }),
      listKnowledgeNetworkConceptGroups(networkId, { skipErrorToast: true }),
    ]),
    signal,
  );
  // The lists carry no properties or group membership; the definitions do.
  const definitions = await untilAborted(
    getObjectTypeDefinitions(
      networkId,
      records.map((record) => record.id),
    ),
    signal,
  );
  const definitionById = new Map(definitions.map((definition) => [definition.id, definition]));

  const members = new Map<string, string[]>();
  const objectTypes = records.map((record): BrowseObjectType => {
    const definition = definitionById.get(record.id);
    for (const group of definition?.concept_groups ?? []) {
      members.set(group.id, [...(members.get(group.id) ?? []), record.id]);
    }
    const dataSource = definition?.data_source ?? record.dataSource;
    return {
      id: record.id,
      name: record.name,
      comment: definition?.comment ?? (record.description || undefined),
      color: record.color,
      operations: record.operations,
      data_source: dataSource
        ? { type: dataSource.type, id: dataSource.id, name: dataSource.name }
        : null,
      data_properties: (definition?.data_properties ?? []).map((property) => ({
        name: property.name,
        display_name: property.display_name,
        type: property.type,
        comment: property.comment,
      })),
    };
  });

  return {
    object_types: objectTypes,
    concept_groups: groups.map((group) => ({
      id: group.id,
      name: group.name,
      object_type_ids: members.get(group.id) ?? [],
    })),
    relation_types: relationTypes
      .map((relation) => ({
        id: relation.id,
        name: relation.name,
        sourceId: relation.sourceObjectTypeId,
        targetId: relation.targetObjectTypeId,
      }))
      .filter((relation) => relation.id && relation.sourceId && relation.targetId),
  };
}

/** The first rows of an object type, read through the network's authorization. */
export async function loadObjectTypeSampleRows(
  networkId: string,
  objectTypeId: string,
  limit: number,
  signal?: AbortSignal,
): Promise<Array<Record<string, unknown>>> {
  const { rows } = await queryObjectTypeInstances(networkId, objectTypeId, {
    limit,
    needTotal: false,
    signal,
  });
  return rows;
}
