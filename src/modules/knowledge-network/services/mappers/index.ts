/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type {
  KnowledgeNetworkActionTypeKind,
  KnowledgeNetworkActionTypeRecord,
  ConceptGroupDetail,
  ConceptGroupRecord,
  ConceptGroupRelatedItem,
  ConceptGroupRelatedResourceRef,
  DataPropertyDeclarationBaseline,
  KnowledgeNetworkObjectTypeMutationPayload,
  KnowledgeNetworkObjectTypeRecord,
  KnowledgeNetworkRecord,
  KnowledgeNetworkRecentObject,
  KnowledgeNetworkRelationTypeRecord,
  ObjectTypeDataProperty,
  ObjectTypeDetail,
  ObjectTypeLogicAttributeType,
  ObjectTypeLogicParameter,
  ObjectTypeLogicParameterValueFrom,
  ObjectTypeLogicProperty,
  ObjectTypeMaskRule,
  ObjectTypeSmallModel,
  RelationTypeDetail,
} from "@/modules/knowledge-network/types/knowledge-network";
import type {
  BackendActionType,
  BackendConceptGroup,
  BackendDataProperty,
  BackendKnowledgeNetwork,
  BackendLogicParameter,
  BackendLogicProperty,
  BackendObjectType,
  BackendObjectTypeMutation,
  BackendRelationType,
  BackendSmallModel,
} from "@/modules/knowledge-network/services/mappers/backend-types";
import { mapActionOperationConfig } from "../../utils/action-type-operation";
import { mapActionTypeActionSourceFromBackend, recognisedEventClass } from "./action-type.mapper";
import { formatTimestamp } from "@/modules/knowledge-network/services/shared/runtime";
import {
  definitionDeclarationPatch,
  mapDefinitionDeclarations,
  mapPropertyDeclarations,
  mapRelationDeclarations,
  propertyDeclarationPatch,
} from "./declarations";
import {
  mapRelationTypeMappingsFromBackend,
  mapStoredRelationProperties,
} from "./relation-type.mapper";

export function mapKnowledgeNetwork(item: BackendKnowledgeNetwork): KnowledgeNetworkRecord {
  return {
    id: item.id,
    identifier: item.display_id ?? item.code ?? item.id,
    name: item.name,
    description: item.comment ?? item.description ?? "",
    color: item.color?.trim() || "#1677ff",
    icon: item.icon,
    operations: item.operations ?? [],
    versioning: item.versioning?.enabled ? item.versioning : undefined,
    tags: item.tags ?? [],
    createTime: formatTimestamp(item.create_time),
    updateTime: formatTimestamp(item.update_time),
    creatorName: item.creator?.name ?? item.creator?.id ?? "-",
    updaterName: item.updater?.name ?? item.updater?.id ?? "-",
    embeddingModelId: item.embedding_model_id,
    embeddingDim: item.embedding_dim,
    statistics: {
      objectTypesTotal: item.statistics?.object_types_total ?? 0,
      relationTypesTotal: item.statistics?.relation_types_total ?? 0,
      actionTypesTotal: item.statistics?.action_types_total ?? 0,
      conceptGroupsTotal: item.statistics?.concept_groups_total ?? 0,
      metricsTotal: item.statistics?.metrics_total ?? 0,
      skillsTotal: item.statistics?.skills_total ?? 0,
      functionsTotal: item.statistics?.functions_total ?? 0,
      mcpToolsTotal: item.statistics?.mcp_tools_total ?? 0,
      apisTotal: item.statistics?.apis_total ?? 0,
      eventClassesTotal: item.statistics?.event_classes_total,
    },
  };
}

export function mapRecentObject(item: BackendObjectType): KnowledgeNetworkRecentObject {
  return {
    id: item.id,
    name: item.name,
    operations: item.operations,
    comment: item.comment ?? "",
    color: item.color ?? "#1677ff",
    icon: item.icon,
    tags: item.tags ?? [],
    updateTime: formatTimestamp(item.update_time),
    updaterName: item.updater?.name ?? item.updater?.id ?? "-",
  };
}

export function mapObjectType(item: BackendObjectType): KnowledgeNetworkObjectTypeRecord {
  const indexStatus = item.index_status?.state
    ? { state: item.index_status.state, sourceStatus: item.index_status.source_status }
    : { state: item.data_source ? ("unknown" as const) : ("not_applicable" as const) };
  const declarations = mapDefinitionDeclarations(item);

  return {
    ...(declarations ? { declarations } : {}),
    id: item.id,
    name: item.name,
    operations: item.operations,
    description: item.comment ?? "",
    color: item.color?.trim() || "#1677ff",
    icon: item.icon,
    tags: item.tags ?? [],
    conceptGroupIds: (item.concept_groups ?? []).map((group) => group.id),
    conceptGroupNames: (item.concept_groups ?? []).map((group) => group.name ?? group.id),
    dataSource: item.data_source
      ? {
          id: item.data_source.id,
          name: item.data_source.name ?? "",
          type: item.data_source.type,
        }
      : undefined,
    indexStatus,
    // The UI still keeps a boolean for graph rendering, but it is derived exclusively from the
    // current BKN index_status; there is no persisted-status fallback.
    hasIndex: indexStatus.state === "available",
    updateTime: formatTimestamp(item.update_time),
    updaterName: item.updater?.name ?? item.updater?.id ?? "-",
  };
}

export function mapDataProperty(
  item: BackendDataProperty,
  meta: {
    displayKey: string;
    incrementalKey?: string;
    primaryKeys: string[];
  },
): ObjectTypeDataProperty {
  const name = item.name ?? item.original_name ?? item.display_name ?? "";
  const displayName = item.display_name ?? name;
  const declarations = mapPropertyDeclarations(item);

  return {
    comment: item.comment,
    ...(declarations ? { declarations } : {}),
    displayKey: name === meta.displayKey,
    displayName,
    incrementalKey: Boolean(meta.incrementalKey) && name === meta.incrementalKey,
    indexFeatures: item.index_features?.map((feature) => ({
      available: feature.available ?? null,
      configured: feature.configured ?? false,
      type: feature.type,
    })),
    maskRule: item.mask_rule ? mapMaskRuleFromBackend(item.mask_rule) : undefined,
    mappedField: item.mapped_field
      ? {
          displayName: item.mapped_field.display_name ?? item.mapped_field.name ?? "",
          name: item.mapped_field.name ?? "",
          type: item.mapped_field.type ?? "string",
        }
      : undefined,
    name,
    primaryKey: meta.primaryKeys.includes(name),
    type: item.type ?? "string",
  };
}

function mapMaskRuleFromBackend(
  rule: NonNullable<BackendDataProperty["mask_rule"]>,
): ObjectTypeMaskRule {
  switch (rule.kind) {
    case "partial":
      return {
        keepEnd: rule.keep_end,
        keepStart: rule.keep_start,
        kind: rule.kind,
        replacement: rule.replacement,
      };
    case "email":
      return {
        kind: rule.kind,
        localKeepStart: rule.local_keep_start,
        preserveDomain: rule.preserve_domain,
        replacement: rule.replacement,
      };
    default:
      return rule;
  }
}

function mapMaskRuleToBackend(
  rule: ObjectTypeMaskRule | undefined,
): BackendDataProperty["mask_rule"] {
  if (!rule) {
    return undefined;
  }
  switch (rule.kind) {
    case "partial":
      return {
        keep_end: rule.keepEnd,
        keep_start: rule.keepStart,
        kind: rule.kind,
        replacement: rule.replacement,
      };
    case "email":
      return {
        kind: rule.kind,
        local_keep_start: rule.localKeepStart,
        preserve_domain: rule.preserveDomain,
        replacement: rule.replacement,
      };
    default:
      return rule;
  }
}

export function mapLogicProperty(item: BackendLogicProperty): ObjectTypeLogicProperty {
  return {
    comment: item.comment,
    dataSource: item.data_source
      ? {
          boxId: item.data_source.box_id,
          id: item.data_source.id,
          name: item.data_source.name,
          resultPath: item.data_source.result_path,
          statement: item.data_source.statement,
          toolId: item.data_source.tool_id,
          type: item.data_source.type as ObjectTypeLogicAttributeType,
        }
      : null,
    displayName: item.display_name ?? item.name,
    name: item.name,
    parameters:
      item.parameters?.map((parameter) => ({
        description: parameter.description,
        id: parameter.id ?? parameter.name,
        ifSystemGenerate: parameter.if_system_generate,
        name: parameter.name,
        operation: parameter.operation,
        required: parameter.required,
        source: parameter.source,
        type: parameter.type,
        value: parameter.value,
        valueFrom: (parameter.value_from ?? "property") as ObjectTypeLogicParameterValueFrom,
      })) ?? null,
    type: item.type,
  };
}

export function mapObjectTypeDetail(item: BackendObjectType): ObjectTypeDetail {
  const primaryKeys = item.primary_keys ?? [];
  const displayKey = item.display_key ?? "";
  const incrementalKey = item.incremental_key ?? "";

  return {
    ...mapObjectType(item),
    dataProperties: (item.data_properties ?? []).map((property) =>
      mapDataProperty(property, { displayKey, incrementalKey, primaryKeys }),
    ),
    dataSource: item.data_source
      ? {
          id: item.data_source.id,
          name: item.data_source.name ?? "",
          type: item.data_source.type,
        }
      : undefined,
    displayKey,
    incrementalKey,
    logicProperties: (item.logic_properties ?? []).map(mapLogicProperty),
    primaryKeys,
  };
}

/**
 * A data property as a save sends it. Its declarations are sent only against a baseline, and then
 * only those that changed; without one, the backend keeps the stored declarations.
 */
export function toBackendDataProperty(
  property: ObjectTypeDataProperty,
  baseline?: DataPropertyDeclarationBaseline,
): BackendDataProperty {
  return {
    ...(baseline
      ? propertyDeclarationPatch(property.declarations, baseline.get(property.name), {
          primaryKey: property.primaryKey,
        })
      : {}),
    comment: property.comment,
    display_name: property.displayName,
    mask_rule: mapMaskRuleToBackend(property.maskRule),
    mapped_field: property.mappedField
      ? {
          display_name: property.mappedField.displayName,
          name: property.mappedField.name,
          type: property.mappedField.type,
        }
      : undefined,
    name: property.name,
    original_name: property.name,
    type: property.type,
  };
}

export function toBackendLogicParameter(
  parameter: ObjectTypeLogicParameter,
): BackendLogicParameter {
  return {
    description: parameter.description,
    id: parameter.id,
    if_system_generate: parameter.ifSystemGenerate,
    name: parameter.name,
    operation: parameter.operation,
    required: parameter.required,
    source: parameter.source,
    type: parameter.type,
    value: parameter.value,
    value_from: parameter.valueFrom,
  };
}

export function toBackendLogicProperty(property: ObjectTypeLogicProperty): BackendLogicProperty {
  return {
    comment: property.comment,
    data_source: property.dataSource
      ? {
          box_id: property.dataSource.boxId,
          id: property.dataSource.id,
          name: property.dataSource.name,
          result_path: property.dataSource.resultPath,
          statement: property.dataSource.statement,
          tool_id: property.dataSource.toolId,
          type: property.dataSource.type,
        }
      : null,
    display_name: property.displayName,
    name: property.name,
    parameters: property.parameters?.map(toBackendLogicParameter) ?? null,
    type: property.type,
  };
}

// The types the backend accepts for an incremental key.
const INCREMENTAL_KEY_TYPES = new Set(["datetime", "integer", "timestamp"]);

/**
 * The stored incremental key, sent back while it still names a data property of a type the backend
 * accepts for it. Otherwise it is left out and the backend stores none, rather than refusing the save.
 */
function keptIncrementalKey(key: string | undefined, dataProperties: ObjectTypeDataProperty[]) {
  const property = key ? dataProperties.find((item) => item.name === key) : undefined;
  return property && INCREMENTAL_KEY_TYPES.has(property.type) ? { incremental_key: key } : {};
}

export function buildBackendObjectTypePayload(
  input: KnowledgeNetworkObjectTypeMutationPayload,
  conceptGroups: Array<{ id: string; name: string }>,
  objectTypeId?: string,
): BackendObjectTypeMutation {
  const dataProperties = input.dataProperties ?? [];

  return {
    branch: "main",
    color: input.color,
    comment: input.description,
    concept_groups: conceptGroups.map((group) => ({
      id: group.id,
      name: group.name,
    })),
    data_properties: dataProperties.map((property) =>
      toBackendDataProperty(property, input.declarationBaseline),
    ),
    data_source: input.dataSource
      ? {
          type: "resource",
          id: input.dataSource.id,
          name: input.dataSource.name,
        }
      : undefined,
    display_key: dataProperties.find((item) => item.displayKey)?.name ?? "",
    icon: input.icon,
    id: objectTypeId ?? input.id,
    ...keptIncrementalKey(input.incrementalKey, dataProperties),
    logic_properties: (input.logicProperties ?? []).map(toBackendLogicProperty),
    name: input.name,
    primary_keys: dataProperties.filter((item) => item.primaryKey).map((item) => item.name),
    tags: input.tags,
    ...(input.definitionDeclarationEdit
      ? definitionDeclarationPatch(
          input.definitionDeclarationEdit.current,
          input.definitionDeclarationEdit.baseline,
        )
      : {}),
  };
}

export function mapSmallModel(item: BackendSmallModel): ObjectTypeSmallModel {
  return {
    batchSize: item.batch_size ?? 0,
    embeddingDim: item.embedding_dim ?? 0,
    label: item.model_name ?? item.model_id,
    maxTokens: item.max_tokens ?? 0,
    value: item.model_id,
  };
}

export function mapConceptGroup(item: BackendConceptGroup): ConceptGroupRecord {
  return {
    id: item.id,
    name: item.name,
    operations: item.operations,
    description: item.comment ?? "",
    color: item.color,
    tags: item.tags ?? [],
    objectTypesTotal: item.statistics?.object_types_total ?? 0,
    relationTypesTotal: item.statistics?.relation_types_total ?? 0,
    actionTypesTotal: item.statistics?.action_types_total ?? 0,
    updateTime: formatTimestamp(item.update_time),
    updaterName: item.updater?.name ?? item.updater_name,
  };
}

export function mapConceptGroupRelatedItem(item: BackendObjectType): ConceptGroupRelatedItem {
  return {
    id: item.id,
    name: item.name,
    description: item.comment ?? "",
    color: item.color,
    icon: item.icon,
    tags: item.tags ?? [],
  };
}

function mapConceptGroupResourceRef(value?: {
  color?: string;
  icon?: string;
  id?: string;
  name?: string;
}): ConceptGroupRelatedResourceRef | undefined {
  if (!value?.id || !value.name) {
    return undefined;
  }

  return {
    color: value.color,
    icon: value.icon,
    id: value.id,
    name: value.name,
  };
}

function mapConceptGroupRelationItem(
  item: BackendObjectType & {
    source_object_type?: {
      color?: string;
      icon?: string;
      id?: string;
      name?: string;
    };
    target_object_type?: {
      color?: string;
      icon?: string;
      id?: string;
      name?: string;
    };
  },
): ConceptGroupRelatedItem {
  return {
    ...mapConceptGroupRelatedItem(item),
    sourceObjectType: mapConceptGroupResourceRef(item.source_object_type),
    targetObjectType: mapConceptGroupResourceRef(item.target_object_type),
  };
}

function mapConceptGroupActionItem(
  item: BackendObjectType & {
    action_type?: BackendActionType["action_type"];
    object_type?: {
      color?: string;
      icon?: string;
      id?: string;
      name?: string;
    };
  },
): ConceptGroupRelatedItem {
  return {
    ...mapConceptGroupRelatedItem(item),
    actionKind: mapActionKind(item.action_type),
    boundObjectType: mapConceptGroupResourceRef(item.object_type),
  };
}

export function mapConceptGroupDetail(item: BackendConceptGroup): ConceptGroupDetail {
  return {
    ...mapConceptGroup(item),
    objectTypes: (item.object_types ?? []).map(mapConceptGroupRelatedItem),
    relationTypes: (item.relation_types ?? []).map(mapConceptGroupRelationItem),
    actionTypes: (item.action_types ?? []).map(mapConceptGroupActionItem),
  };
}

export function mapRelationType(item: BackendRelationType): KnowledgeNetworkRelationTypeRecord {
  const mappingMode =
    item.mapping_mode === "indirect" || item.type === "indirect" ? "resource" : "direct";

  return {
    id: item.id,
    name: item.name,
    operations: item.operations,
    description: item.comment ?? "",
    color: item.color?.trim() || "#7c3aed",
    mappingMode,
    sourceObjectTypeId: item.source_object_type_id ?? item.source_object_type?.id ?? "",
    sourceObjectTypeName: item.source_object_type?.name ?? item.source_object_type_id ?? "-",
    targetObjectTypeId: item.target_object_type_id ?? item.target_object_type?.id ?? "",
    targetObjectTypeName: item.target_object_type?.name ?? item.target_object_type_id ?? "-",
    tags: item.tags ?? [],
    updateTime: formatTimestamp(item.update_time),
    updaterName: item.updater?.name ?? item.updater?.id ?? "-",
    ...withRelationDeclarations(item),
  };
}

function withRelationDeclarations(
  item: BackendRelationType,
): Pick<KnowledgeNetworkRelationTypeRecord, "declarations" | "definitionDeclarations"> {
  const declarations = mapRelationDeclarations(item);
  const definitionDeclarations = mapDefinitionDeclarations(item);
  return {
    ...(declarations ? { declarations } : {}),
    ...(definitionDeclarations ? { definitionDeclarations } : {}),
  };
}

export function mapRelationTypeDetail(item: BackendRelationType): RelationTypeDetail {
  const record = mapRelationType(item);
  const mappings = mapRelationTypeMappingsFromBackend(item.mapping_rules, record.mappingMode);
  const relationProperties = mapStoredRelationProperties(item.mapping_rules);

  return {
    ...record,
    backingDataSourceId: mappings.backingDataSourceId,
    backingDataSourceName: mappings.backingDataSourceName,
    resourceMappings: mappings.resourceMappings,
    propertyMappings: mappings.propertyMappings,
    ...(relationProperties.length ? { relationProperties } : {}),
  };
}

export function mapActionKind(
  value?: BackendActionType["action_type"],
): KnowledgeNetworkActionTypeKind {
  switch (value) {
    case "modify":
    case "UPDATE":
      return "update";
    case "delete":
    case "DELETE":
      return "delete";
    case "notify":
    case "NOTIFY":
      return "notify";
    case "add":
    case "ADD":
    default:
      return "create";
  }
}

export function mapActionType(item: BackendActionType): KnowledgeNetworkActionTypeRecord {
  const declarations = mapDefinitionDeclarations(item);
  const eventClassId = recognisedEventClass(item.operation_config);
  return {
    ...(item.action_source
      ? { actionSource: mapActionTypeActionSourceFromBackend(item.action_source) }
      : {}),
    ...(item.operation_config
      ? { operationConfig: mapActionOperationConfig(item.operation_config) }
      : {}),
    ...(declarations ? { declarations } : {}),
    ...(eventClassId ? { eventClassId } : {}),
    id: item.id,
    name: item.name,
    operations: item.operations,
    description: item.comment ?? "",
    color: item.color?.trim() || "#16a34a",
    actionKind: mapActionKind(item.action_type),
    objectTypeId: item.object_type_id ?? item.object_type?.id ?? "",
    objectTypeName: item.object_type?.name ?? item.object_type_id ?? "-",
    tags: item.tags ?? [],
    updateTime: formatTimestamp(item.update_time),
    updaterName: item.updater?.name ?? item.updater?.id ?? "-",
  };
}

export {
  mapCapabilityBinding,
  mapCapabilityBindingsList,
  mapCapabilityBoxSummary,
  toBackendAttachEntry,
} from "./capability.mapper";

export {
  mapRelationTypeMappingsFromBackend,
  mapRelationTypePropertyMappingsFromBackend,
  toBackendRelationTypeCreateEntry,
  toBackendRelationTypeUpdatePayload,
} from "./relation-type.mapper";
export {
  mapActionTypeDetail,
  toBackendActionTypeEnum,
  toBackendActionTypeCreateEntry,
  toBackendActionTypeUpdatePayload,
} from "./action-type.mapper";
export {
  buildActionExecutionLogQueryParams,
  buildActionExecutionResultQueryParams,
  mapActionTypeExecutionLogDetail,
  mapActionTypeExecutionLogList,
  mapActionTypeExecutionResultPage,
} from "./action-execution.mapper";
