/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { listKnowledgeNetworkConceptGroups } from "@/modules/knowledge-network/services/concept-group.service";
import { getKnowledgeNetwork } from "@/modules/knowledge-network/services/network.service";
import { listKnowledgeNetworkObjectTypes } from "@/modules/knowledge-network/services/object-type.service";
import { listKnowledgeNetworkRelationTypes } from "@/modules/knowledge-network/services/relation-type.service";

/*
 * A network's business vocabulary (names and descriptions of its object types, relation types
 * and concept groups), read from bkn-backend for pages that describe the network to the user or
 * to a model. Context Loader's get_kn_detail narrows to a navigation shell on large networks, so
 * pages do not read it.
 */

export type NetworkOutlineObjectType = { id: string; name: string; comment?: string };

export type NetworkOutlineRelationType = {
  id: string;
  name: string;
  comment?: string;
  sourceId: string;
  targetId: string;
};

export type NetworkOutlineConceptGroup = { id: string; name: string };

export type NetworkOutline = {
  id: string;
  name?: string;
  comment?: string;
  object_types: NetworkOutlineObjectType[];
  relation_types: NetworkOutlineRelationType[];
  concept_groups: NetworkOutlineConceptGroup[];
};

const withComment = <T extends object>(item: T, description: string): T & { comment?: string } =>
  description.trim() ? { ...item, comment: description.trim() } : item;

/**
 * The whole outline of the network the caller may see. Concept groups and the network record
 * are optional: a failure there leaves them out rather than failing the outline.
 */
export async function loadNetworkOutline(networkId: string): Promise<NetworkOutline> {
  const [network, objectTypes, relationTypes, conceptGroups] = await Promise.all([
    getKnowledgeNetwork(networkId, { skipErrorToast: true }).catch(() => null),
    listKnowledgeNetworkObjectTypes(networkId, { skipErrorToast: true }),
    listKnowledgeNetworkRelationTypes(networkId, { skipErrorToast: true }),
    listKnowledgeNetworkConceptGroups(networkId, { skipErrorToast: true }).catch(() => []),
  ]);
  return {
    id: networkId,
    ...(network?.name ? { name: network.name } : {}),
    ...(network?.description?.trim() ? { comment: network.description.trim() } : {}),
    object_types: objectTypes.map((item) =>
      withComment({ id: item.id, name: item.name }, item.description ?? ""),
    ),
    relation_types: relationTypes.map((item) =>
      withComment(
        {
          id: item.id,
          name: item.name,
          sourceId: item.sourceObjectTypeId,
          targetId: item.targetObjectTypeId,
        },
        item.description ?? "",
      ),
    ),
    concept_groups: conceptGroups.map((item) => ({ id: item.id, name: item.name })),
  };
}

/** How much of an outline goes into a model prompt. */
export const OUTLINE_PROMPT_LIMITS = {
  commentChars: 200,
  conceptGroups: 40,
  objectTypes: 80,
  relationTypes: 160,
} as const;

const clip = (text: string | undefined): string | undefined =>
  text === undefined || text.length <= OUTLINE_PROMPT_LIMITS.commentChars
    ? text
    : `${text.slice(0, OUTLINE_PROMPT_LIMITS.commentChars)}…`;

const clipComment = <T extends { comment?: string }>(item: T): T =>
  item.comment === undefined ? item : { ...item, comment: clip(item.comment) };

/**
 * The outline cut to a prompt-sized sample: the first entries of each list, with long
 * descriptions shortened. The lists keep the order bkn-backend returns (most recently updated
 * first).
 */
export function outlineForPrompt(outline: NetworkOutline): NetworkOutline {
  return {
    ...outline,
    ...(outline.comment === undefined ? {} : { comment: clip(outline.comment) }),
    object_types: outline.object_types.slice(0, OUTLINE_PROMPT_LIMITS.objectTypes).map(clipComment),
    relation_types: outline.relation_types
      .slice(0, OUTLINE_PROMPT_LIMITS.relationTypes)
      .map(clipComment),
    concept_groups: outline.concept_groups.slice(0, OUTLINE_PROMPT_LIMITS.conceptGroups),
  };
}
