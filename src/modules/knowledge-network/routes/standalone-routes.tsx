/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { RouteObject } from "react-router-dom";
import type { ReactNode } from "react";

import type { WorkspaceNavEntry, WorkspaceNavPage } from "@/framework/extension/registry";

import { CAPABILITIES } from "@/framework/entitlement/capabilities";
import { RequireEdition, type EditionUpgradeCopy } from "@/framework/entitlement/RequireEdition";
import {
  ConceptGroupCreatePage,
  ConceptGroupDetailPage,
  ConceptGroupEditPage,
  GraphOverviewPage,
  EvalRoutePage,
  ObjectTypeCreatePage,
  ObjectTypeAuthorizationPage,
  ObjectTypeDetailPage,
  ObjectTypeEditPage,
  RelationTypeCreatePage,
  RelationTypeDetailPage,
  RelationTypeEditPage,
  RelationTypeMappingPage,
  workspaceExtensionPage,
  workspaceSectionPage,
} from "@/modules/knowledge-network/routes/lazy-pages";
import {
  KnowledgeNetworkChildModifyRouteGate,
  type KnowledgeNetworkChildRecordLoader,
} from "@/modules/knowledge-network/routes/KnowledgeNetworkChildModifyRouteGate";
import { KnowledgeNetworkModifyRouteGate } from "@/modules/knowledge-network/routes/KnowledgeNetworkModifyRouteGate";
import { LegacyKnowledgeBasesRedirect } from "@/modules/knowledge-network/routes/LegacyKnowledgeBasesRedirect";
import { LegacyMcpExperienceRedirect } from "@/modules/knowledge-network/routes/LegacyMcpExperienceRedirect";
import { createKnowledgeNetworkRoute } from "@/modules/knowledge-network/routes/route-factory";
import {
  getKnowledgeNetworkConceptGroup,
  getKnowledgeNetworkObjectTypeDetail,
  getKnowledgeNetworkRelationTypeDetail,
} from "@/modules/knowledge-network/services/knowledge-network.service";

function modifyRoute(element: ReactNode) {
  return <KnowledgeNetworkModifyRouteGate>{element}</KnowledgeNetworkModifyRouteGate>;
}

function professionalWorkspaceRoute(
  capability: string,
  element: ReactNode,
  upgradeCopy?: EditionUpgradeCopy,
) {
  return (
    <RequireEdition
      capability={capability}
      minEdition="professional"
      mountLockedContent={false}
      upgradeCopy={upgradeCopy}
    >
      {element}
    </RequireEdition>
  );
}

function childModifyRoute(
  element: ReactNode,
  resourceIdParam: string,
  loadResource: KnowledgeNetworkChildRecordLoader,
) {
  return (
    <KnowledgeNetworkChildModifyRouteGate
      loadResource={loadResource}
      resourceIdParam={resourceIdParam}
    >
      {element}
    </KnowledgeNetworkChildModifyRouteGate>
  );
}

/** The route of another build's sidebar entry that opens inside the workspace. */
export function workspaceExtensionPageRoute(
  entry: WorkspaceNavEntry & { key: string; page: WorkspaceNavPage },
): RouteObject {
  return createKnowledgeNetworkRoute(
    entry.page.route,
    {
      assistant: entry.page.assistant,
      descriptionKey: entry.page.descriptionKey ?? entry.labelKey,
      titleKey: entry.labelKey,
    },
    workspaceExtensionPage(entry.key),
  );
}

export const knowledgeNetworkStandaloneRoutes: RouteObject[] = [
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/evals",
    {
      assistant: { pageId: "kn.evals", params: ["kn_id"], query: ["suite_id"], agents: true },
      descriptionKey: "knowledgeNetwork.eval.description",
      titleKey: "knowledgeNetwork.eval.title",
    },
    <RequireEdition
      capability={CAPABILITIES.EVAL}
      minEdition="professional"
      mountLockedContent={false}
    >
      <EvalRoutePage />
    </RequireEdition>,
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/overview",
    {
      assistant: { pageId: "kn.overview", params: ["kn_id"] },
      descriptionKey: "knowledgeNetwork.overviewDescription",
      titleKey: "knowledgeNetwork.workspaceOverview",
    },
    workspaceSectionPage("overview"),
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/develop",
    {
      assistant: { pageId: "kn.develop", params: ["kn_id"] },
      descriptionKey: "knowledgeNetwork.appDevelopment.description",
      titleKey: "knowledgeNetwork.appDevelopment.title",
    },
    workspaceSectionPage("develop"),
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/versions",
    {
      assistant: { pageId: "kn.versions", params: ["kn_id"] },
      descriptionKey: "knowledgeNetwork.versions.description",
      titleKey: "knowledgeNetwork.versions.title",
    },
    professionalWorkspaceRoute(CAPABILITIES.KN_DRAFT_VERSIONS, workspaceSectionPage("versions")),
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/permissions",
    {
      assistant: { pageId: "kn.permissions", params: ["kn_id"] },
      descriptionKey: "knowledgeNetwork.permissionMatrix.description",
      titleKey: "knowledgeNetwork.permissionMatrix.title",
    },
    <RequireEdition
      capability={CAPABILITIES.PERMISSION_MATRIX}
      minEdition="enterprise"
      mountLockedContent={false}
    >
      {workspaceSectionPage("permissions")}
    </RequireEdition>,
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/experience",
    {
      assistant: { pageId: "kn.experience", params: ["kn_id"] },
      descriptionKey: "knowledgeNetwork.experienceDescription",
      titleKey: "knowledgeNetwork.experienceAgentTitle",
    },
    workspaceSectionPage("experience-agent"),
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/experience/agent",
    {
      assistant: { pageId: "kn.qa", params: ["kn_id"] },
      descriptionKey: "knowledgeNetwork.experienceDescription",
      titleKey: "knowledgeNetwork.experienceAgentTitle",
    },
    workspaceSectionPage("experience-agent"),
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/experience/mcp",
    {
      descriptionKey: "knowledgeNetwork.experienceMcpDescription",
      titleKey: "knowledgeNetwork.experienceMcpTitle",
    },
    <LegacyMcpExperienceRedirect />,
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/experience/cypher",
    {
      assistant: { pageId: "kn.cypher", params: ["kn_id"], agents: true },
      descriptionKey: "knowledgeNetwork.cypherQuery.description",
      titleKey: "knowledgeNetwork.cypherQuery.title",
    },
    workspaceSectionPage("experience-cypher"),
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/graph-overview",
    {
      assistant: { pageId: "kn.graph", params: ["kn_id"] },
      descriptionKey: "knowledgeNetwork.graphOverview.description",
      titleKey: "knowledgeNetwork.graphOverview.title",
    },
    <GraphOverviewPage />,
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/concept-groups",
    {
      assistant: { pageId: "kn.concept-groups", params: ["kn_id"] },
      descriptionKey: "knowledgeNetwork.conceptGroupsDescription",
      titleKey: "knowledgeNetwork.workspaceConceptGroups",
    },
    workspaceSectionPage("concept-groups"),
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/concept-groups/create",
    {
      assistant: { pageId: "kn.concept-group-create", params: ["kn_id"] },
      descriptionKey: "knowledgeNetwork.conceptGroupCreateDescription",
      titleKey: "knowledgeNetwork.conceptGroupCreateTitle",
    },
    modifyRoute(<ConceptGroupCreatePage />),
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/concept-groups/:conceptGroupId/edit",
    {
      assistant: { pageId: "kn.concept-group-edit", params: ["kn_id", "concept_group_id"] },
      descriptionKey: "knowledgeNetwork.conceptGroupEditDescription",
      titleKey: "knowledgeNetwork.conceptGroupEditTitle",
    },
    childModifyRoute(<ConceptGroupEditPage />, "conceptGroupId", getKnowledgeNetworkConceptGroup),
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/concept-groups/:conceptGroupId/detail",
    {
      assistant: { pageId: "kn.concept-group", params: ["kn_id", "concept_group_id"] },
      descriptionKey: "knowledgeNetwork.conceptGroupDetailDescription",
      titleKey: "knowledgeNetwork.conceptGroupDetailTitle",
    },
    <ConceptGroupDetailPage />,
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/object-types",
    {
      assistant: { pageId: "kn.object-types", params: ["kn_id"] },
      descriptionKey: "knowledgeNetwork.objectTypesDescription",
      titleKey: "knowledgeNetwork.workspaceObjectTypes",
    },
    workspaceSectionPage("object-types"),
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/relation-types",
    {
      assistant: { pageId: "kn.relation-types", params: ["kn_id"] },
      descriptionKey: "knowledgeNetwork.relationTypesDescription",
      titleKey: "knowledgeNetwork.workspaceRelationTypes",
    },
    workspaceSectionPage("relation-types"),
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/knowledge-bases",
    {
      descriptionKey: "knowledgeNetwork.overviewDescription",
      titleKey: "knowledgeNetwork.workspaceOverview",
    },
    <LegacyKnowledgeBasesRedirect />,
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/object-types/create",
    {
      assistant: { pageId: "kn.object-type-create", params: ["kn_id"] },
      descriptionKey: "knowledgeNetwork.objectTypeCreateDescription",
      titleKey: "knowledgeNetwork.objectTypeCreateTitle",
    },
    modifyRoute(<ObjectTypeCreatePage />),
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/object-types/:objectTypeId/edit",
    {
      assistant: { pageId: "kn.object-type-edit", params: ["kn_id", "object_type_id"] },
      descriptionKey: "knowledgeNetwork.objectTypeEditDescription",
      titleKey: "knowledgeNetwork.objectTypeEditTitle",
    },
    childModifyRoute(<ObjectTypeEditPage />, "objectTypeId", getKnowledgeNetworkObjectTypeDetail),
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/object-types/:objectTypeId/detail",
    {
      assistant: { pageId: "kn.object-type", params: ["kn_id", "object_type_id"], query: ["tab"] },
      descriptionKey: "knowledgeNetwork.objectTypeDetailDescription",
      titleKey: "knowledgeNetwork.objectTypeDetailTitle",
    },
    <ObjectTypeDetailPage />,
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/object-types/:objectTypeId/authorization",
    {
      assistant: { pageId: "kn.object-type-authorization", params: ["kn_id", "object_type_id"] },
      descriptionKey: "knowledgeNetwork.propertyAuthorizationDescription",
      titleKey: "knowledgeNetwork.propertyAuthorizationAction",
    },
    <ObjectTypeAuthorizationPage />,
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/relation-types/create",
    {
      assistant: { pageId: "kn.relation-type-create", params: ["kn_id"] },
      descriptionKey: "knowledgeNetwork.relationTypeCreateDescription",
      titleKey: "knowledgeNetwork.relationTypeCreateTitle",
    },
    modifyRoute(<RelationTypeCreatePage />),
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/relation-types/:relationTypeId/edit",
    {
      assistant: { pageId: "kn.relation-type-edit", params: ["kn_id", "relation_type_id"] },
      descriptionKey: "knowledgeNetwork.relationTypeEditDescription",
      titleKey: "knowledgeNetwork.relationTypeEditTitle",
    },
    childModifyRoute(
      <RelationTypeEditPage />,
      "relationTypeId",
      getKnowledgeNetworkRelationTypeDetail,
    ),
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/relation-types/:relationTypeId/detail",
    {
      assistant: { pageId: "kn.relation-type", params: ["kn_id", "relation_type_id"] },
      descriptionKey: "knowledgeNetwork.relationTypeDetailDescription",
      titleKey: "knowledgeNetwork.relationTypeDetailTitle",
    },
    <RelationTypeDetailPage />,
  ),
  createKnowledgeNetworkRoute(
    "/knowledge-network/workspace/:networkId/relation-types/:relationTypeId/mapping",
    {
      assistant: { pageId: "kn.relation-type-mapping", params: ["kn_id", "relation_type_id"] },
      descriptionKey: "knowledgeNetwork.relationTypeMappingDescription",
      titleKey: "knowledgeNetwork.relationTypeMappingTitle",
    },
    childModifyRoute(
      <RelationTypeMappingPage />,
      "relationTypeId",
      getKnowledgeNetworkRelationTypeDetail,
    ),
  ),
];
