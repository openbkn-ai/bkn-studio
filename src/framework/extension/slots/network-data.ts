/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { ComponentType } from "react";

import type { BackendConceptGroup } from "@/modules/knowledge-network/services/mappers/backend-types";
import type { ConceptGroupRelatedItem } from "@/modules/knowledge-network/types/concept-group";

/** What a build with the Dynamic Model made of the capabilities a package import declared. */
export type NetworkDataPackageImportSummary = {
  /** How many declared capabilities were mounted. */
  bound: number;
  /** The report itself, handed back to the report dialog as is. */
  report: unknown;
  /** How many declared capabilities could not be mounted. */
  skipped: number;
};

/**
 * Extension slots (network-data). Community leaves every slot empty and renders without the feature; a build
 * that carries the pages (openbkn-ee studio) fills them through registerExtension.
 */
export type NetworkDataSlots = {
  /** Maps the action types a concept group detail response lists (Community: none). */
  networkDataMapConceptGroupActionTypes?: (
    items: NonNullable<BackendConceptGroup["action_types"]>,
  ) => ConceptGroupRelatedItem[];
  /** Reads the `capabilities` field a package import replies with (Community ignores it). */
  networkDataReadPackageImportReport?: (
    capabilities: unknown,
  ) => NetworkDataPackageImportSummary | undefined;
  /** Lists the capabilities a package import could not mount. */
  NetworkDataPackageImportReportDialog?: ComponentType<{ onClose: () => void; report: unknown }>;
};
