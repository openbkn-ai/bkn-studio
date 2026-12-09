/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { ComponentType, ReactNode } from "react";
import type { NavigateFunction } from "react-router-dom";

import type { ObjectTypeDataProperty } from "@/modules/knowledge-network/types/object-type";

/** Which object types of a network are event classes. Community has none. */
export type ObjectTypeEventClassesState = {
  /** Keyed by object type ID; the values are the extension's own. */
  byClassId: ReadonlyMap<string, unknown>;
  /** True while the event classes are still being read: edit and delete wait for it. */
  loading: boolean;
};

/** One count in the overview of an object type, rendered by the scene with its own styles. */
export type ObjectTypeDetailStat = {
  /** Null until it is known (the scene shows a spinner, or `error` when there is one). */
  count: number | null;
  disabled?: boolean;
  error?: string | null;
  key: string;
  label: string;
  onClick: () => void;
};

export type ObjectTypeDetailDynamicModelInput = {
  activeTab: string;
  detailReady: boolean;
  networkId: string;
  objectTypeId: string;
  openTab: (tab: string, params?: Record<string, string>) => void;
  /** Reads the object type again (an event class takes its type's name). */
  reloadDetail: () => void;
  /** The related keyword as typed, and as sent to requests (debounced, empty outside the related tab). */
  relatedKeyword: string;
  relatedRequestKeyword: string;
  /** The `relatedSection` URL value; the extension decides which sections exist. */
  requestedRelatedSection: string | null;
};

/** What the object type detail page takes from the extension: related sections, overview parts, event class editing. */
export type ObjectTypeDetailDynamicModel = {
  /** Event class specifics of the header: the edit button of its event type. */
  headerAction: ReactNode;
  /** True when this object type is an event class (its source and properties are managed). */
  isEventClass: boolean;
  /** Edit and delete of the definition are offered (event classes are read first, and only edited where writable). */
  definitionWritable: boolean;
  /** Deletes the event class with its event type. Returns false when this is not an event class. */
  deleteEventClass: (onDeleted: () => void) => boolean;
  /** Mounted next to the page (the event class form). */
  drawer: ReactNode;
  /** Tag beside the title of the overview; `declaresEventTime` is true when the type declares an event time. */
  eventClassTag: (declaresEventTime: boolean) => ReactNode;
  overviewStats: {
    afterRelations: ObjectTypeDetailStat[];
    beforeRelations: ObjectTypeDetailStat[];
  };
  /** The card under the overview identity (recognition of an event class). */
  renderOverviewCard: (options: { canQueryData: boolean }) => ReactNode;
  /** The panel of a related section the extension contributed; null for any other. */
  renderRelatedSection: (section: string) => ReactNode;
  /** The section on screen, "relations" unless the extension offers the requested one. */
  relatedSection: string;
  /** Sections after "relations". */
  relatedSections: { label: ReactNode; value: string }[];
  relatedSectionSubtitle: (section: string) => string | undefined;
};

export type ObjectTypeMetricParticipantPanelProps = {
  identityParam: string;
  networkId: string;
  objectTypeId: string;
  primaryKeys: string[];
  properties: ObjectTypeDataProperty[];
};

/**
 * Extension slots (object-type). Community has no event classes, related metrics or actions and no metric
 * trial, and renders without them; a build that carries the Dynamic Model (openbkn-ee studio) fills them
 * through registerExtension.
 */
export type ObjectTypeSlots = {
  /** Tag of an event class; with `onOpenDefinition` it also offers the link to its definition. */
  ObjectTypeEventClassMark?: ComponentType<{ managed?: boolean; onOpenDefinition?: () => void }>;
  /** The data tab's panel of the metric's participants, shown for `?metricInstance=`. */
  ObjectTypeMetricParticipantPanel?: ComponentType<ObjectTypeMetricParticipantPanelProps>;
  /** Opens the definition of an event class (its page lists them under the dynamic model). */
  openObjectTypeEventClass?: (options: {
    action: "delete" | "edit" | "view";
    code: string;
    navigate: NavigateFunction;
    networkId: string;
  }) => void;
  /** A hook: the object type detail page's Dynamic Model pieces. */
  useObjectTypeDetailDynamicModel?: (
    input: ObjectTypeDetailDynamicModelInput,
  ) => ObjectTypeDetailDynamicModel;
  /** A hook: the event classes of a network; `refreshKey` reads them again when it changes. */
  useObjectTypeEventClasses?: (
    networkId: string,
    refreshKey?: unknown,
  ) => ObjectTypeEventClassesState;
};
