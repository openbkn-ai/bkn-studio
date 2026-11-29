/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";

import { useAppServices } from "@/framework/context/use-app-services";
import { extensionSlot } from "@/framework/extension/registry";
import type { KnowledgeNetworkWorkspaceSection } from "@/modules/knowledge-network/contracts/scenes";
import { ConceptGroupListPanel } from "@/modules/knowledge-network/components/concept-group/ConceptGroupListPanel";
import { ObjectTypeListPanel } from "@/modules/knowledge-network/components/object-type/ObjectTypeListPanel";
import { RelationTypeListPanel } from "@/modules/knowledge-network/components/relation-type/RelationTypeListPanel";
import {
  deleteKnowledgeNetworkConceptGroup,
  deleteKnowledgeNetworkObjectType,
  deleteKnowledgeNetworkRelationType,
  importKnowledgeNetworkConceptGroup,
} from "@/modules/knowledge-network/services/knowledge-network.service";
import { useWorkspaceData } from "@/modules/knowledge-network/scenes/workspace/useWorkspaceData";
import { useDefinitionDeleteRefusal } from "@/modules/knowledge-network/components/definition-declarations/definition-delete-refusal";

type WorkspaceData = ReturnType<typeof useWorkspaceData>;

type WorkspaceResourceSectionProps = {
  canDelete: boolean;
  canModify: boolean;
  data: WorkspaceData;
  networkId: string;
  networkName: string;
  section: KnowledgeNetworkWorkspaceSection;
};

/**
 * Deletes each record, all of them even when one fails, so the list can refresh to what is left.
 * Returns the first failure, or undefined when every delete succeeded.
 */
async function deleteEach<T>(records: readonly T[], remove: (record: T) => Promise<unknown>) {
  const results = await Promise.allSettled(records.map(remove));
  return results.find((result) => result.status === "rejected");
}

export function WorkspaceResourceSection({
  canDelete,
  canModify,
  data,
  networkId,
  networkName,
  section,
}: WorkspaceResourceSectionProps) {
  const { t } = useTranslation();
  const { message } = useAppServices();
  const showDeleteError = useDefinitionDeleteRefusal();
  const DynamicSection = extensionSlot("WorkspaceDynamicSection");

  switch (section) {
    case "concept-groups":
      return (
        <ConceptGroupListPanel
          canModify={canModify}
          canDelete={canDelete}
          networkId={networkId}
          networkName={networkName}
          onDelete={async (records) => {
            await Promise.all(
              records.map((record) => deleteKnowledgeNetworkConceptGroup(networkId, record.id)),
            );
            void message.success(t("common.success"));
          }}
          onImport={(payload, importMode, confirmClearDeclarations) =>
            importKnowledgeNetworkConceptGroup(
              networkId,
              payload,
              importMode,
              confirmClearDeclarations,
            )
          }
        />
      );
    case "object-types":
      return (
        <ObjectTypeListPanel
          canModify={canModify}
          canDelete={canDelete}
          networkId={networkId}
          networkName={networkName}
          onDelete={async (records) => {
            const failed = await deleteEach(records, (record) =>
              deleteKnowledgeNetworkObjectType(networkId, record.id),
            );
            if (failed) {
              showDeleteError(failed.reason, records);
              return;
            }
            void message.success(t("common.success"));
          }}
        />
      );
    case "relation-types":
      return (
        <RelationTypeListPanel
          canModify={canModify}
          canDelete={canDelete}
          networkId={networkId}
          networkName={networkName}
          onDelete={async (records) => {
            const failed = await deleteEach(records, (record) =>
              deleteKnowledgeNetworkRelationType(networkId, record.id),
            );
            if (failed) {
              showDeleteError(failed.reason, records);
              return;
            }
            void message.success(t("common.success"));
          }}
        />
      );
    case "action-types":
    case "event-classes":
    case "metrics":
    case "functions":
    case "apis":
    case "mcp":
    case "skills":
      // Pages of the Dynamic Model: a build without them has nothing to show here.
      return DynamicSection ? (
        <DynamicSection
          applyStatistics={data.applyStatistics}
          canDelete={canDelete}
          canModify={canModify}
          networkId={networkId}
          networkName={networkName}
          reloadDetail={data.reloadDetail}
          section={section}
        />
      ) : null;
    default:
      return null;
  }
}
