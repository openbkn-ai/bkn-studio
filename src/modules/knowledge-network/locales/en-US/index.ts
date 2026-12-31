/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { networkPart } from "./network";
import { versionsPart } from "./versions";
import { conceptgroupPart } from "./concept-group";
import { objecttypePart } from "./object-type";
import { objectTypeDatasetPart } from "./object-type-dataset";
import { relationtypePart } from "./relation-type";
import { objectTypeDeletionPart } from "./object-type-deletion";
import { integrationPart } from "./integration";
import { packageImportPart } from "./package-import";
import { declarationsPart } from "./declarations";
import { propertyDeclarationsPart } from "./property-declarations";
import { definitionDeclarationsPart } from "./definition-declarations";
import { relationDeclarationsPart } from "./relation-declarations";
import { valueTypesPart } from "./value-types";
import { propertyAuthorizationPart } from "./property-authorization";
import { agentChatPart } from "./agent-chat";
import { contextLoaderPanelPart } from "./context-loader-panel";
import { cypherQueryPart } from "./cypher-query";
import { graphOverviewPart } from "./graph-overview";
import { sampleExperiencePart } from "./sample-experience";
import { businessPathPart } from "./business-path";
import { appDevelopmentPart } from "./app-development";
import { evalPart } from "@/modules/knowledge-network/eval/locales/en-US";

export const knowledgeNetworkEnUS = {
  knowledgeNetwork: {
    ...networkPart,
    ...versionsPart,
    ...conceptgroupPart,
    ...objecttypePart,
    ...objectTypeDatasetPart,
    ...relationtypePart,
    ...objectTypeDeletionPart,
    ...integrationPart,
    ...packageImportPart,
    ...declarationsPart,
    ...propertyDeclarationsPart,
    ...definitionDeclarationsPart,
    ...relationDeclarationsPart,
    ...valueTypesPart,
    ...propertyAuthorizationPart,
    ...agentChatPart,
    ...contextLoaderPanelPart,
    ...cypherQueryPart,
    ...graphOverviewPart,
    ...sampleExperiencePart,
    ...appDevelopmentPart,
    ...businessPathPart,
    ...evalPart,
  },
} as const;
