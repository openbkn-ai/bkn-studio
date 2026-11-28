/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { extensionSlot } from "@/framework/extension/registry";
import type {
  ObjectTypeDetailDynamicModel,
  ObjectTypeDetailDynamicModelInput,
  ObjectTypeEventClassesState,
} from "@/framework/extension/slots/object-type";

/**
 * What the object type screens take from an extension that carries the Dynamic Model. Without one
 * (Community) an object type is never an event class and has no related metrics, actions or trial.
 */

const NO_EVENT_CLASSES: ObjectTypeEventClassesState = {
  byClassId: new Map(),
  loading: false,
};

function useNoObjectTypeEventClasses(): ObjectTypeEventClassesState {
  return NO_EVENT_CLASSES;
}

/** The event classes of a network; always none without the Dynamic Model. */
export function useObjectTypeEventClasses(
  networkId: string,
  refreshKey?: unknown,
): ObjectTypeEventClassesState {
  const useEventClasses = extensionSlot("useObjectTypeEventClasses") ?? useNoObjectTypeEventClasses;
  return useEventClasses(networkId, refreshKey);
}

const NO_DETAIL_DYNAMIC_MODEL: ObjectTypeDetailDynamicModel = {
  definitionWritable: true,
  deleteEventClass: () => false,
  drawer: null,
  eventClassTag: () => null,
  headerAction: null,
  isEventClass: false,
  overviewStats: { afterRelations: [], beforeRelations: [] },
  relatedSection: "relations",
  relatedSectionSubtitle: () => undefined,
  relatedSections: [],
  renderOverviewCard: () => null,
  renderRelatedSection: () => null,
};

function useNoObjectTypeDetailDynamicModel(): ObjectTypeDetailDynamicModel {
  return NO_DETAIL_DYNAMIC_MODEL;
}

/** The Dynamic Model pieces of the object type detail page. */
export function useObjectTypeDetailDynamicModel(
  input: ObjectTypeDetailDynamicModelInput,
): ObjectTypeDetailDynamicModel {
  const useDynamicModel =
    extensionSlot("useObjectTypeDetailDynamicModel") ?? useNoObjectTypeDetailDynamicModel;
  return useDynamicModel(input);
}
