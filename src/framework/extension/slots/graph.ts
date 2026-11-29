/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { TableProps } from "antd";
import type { TFunction } from "i18next";
import type { ComponentType, ReactNode } from "react";

import type { ObjectTypeResourceGraphProps } from "@/modules/knowledge-network/components/object-type/ObjectTypeResourceGraph";
import type { ConceptGroupRelatedItem } from "@/modules/knowledge-network/types/concept-group";

/** What the concept group detail page hands the member table columns a build with action types adds. */
export type GraphConceptGroupMemberColumnContext = {
  networkId: string;
  openObjectType: (objectTypeId?: string) => void;
  /** Opens a page of this workspace, such as an action type's detail. */
  openPath: (path: string) => void;
  renderNameCell: (
    record: ConceptGroupRelatedItem,
    onClick?: () => void,
    fallbackIcon?: ReactNode,
  ) => ReactNode;
  renderObjectRefCell: (
    value: ConceptGroupRelatedItem["sourceObjectType"],
    onClick?: () => void,
  ) => ReactNode;
  renderTags: (tags: string[]) => ReactNode;
  t: TFunction;
};

/**
 * Extension slots (graph). Community leaves every slot empty and renders without the feature; a build
 * that carries the pages (openbkn-ee studio) fills them through registerExtension.
 */
export type GraphSlots = {
  /** The columns of the action type tab of a concept group (Community: no such tab). */
  graphConceptGroupActionTypeColumns?: (
    context: GraphConceptGroupMemberColumnContext,
  ) => TableProps<ConceptGroupRelatedItem>["columns"];
  /** The label of the action type tab of a concept group. */
  graphConceptGroupActionTypeTabLabel?: (t: TFunction) => string;
  /**
   * The graph of one object type, drawing the Dynamic Model resources (action types, metrics) next
   * to the relations. It takes the props of the Community graph and replaces it.
   */
  graphObjectTypeResourceGraph?: ComponentType<ObjectTypeResourceGraphProps>;
  /** Reads the name of an action type a declaration points at (Community: none). */
  graphReadActionTypeName?: (
    networkId: string,
    id: string,
    options: { skipErrorToast: boolean },
  ) => Promise<{ name?: string } | null | undefined>;
};
