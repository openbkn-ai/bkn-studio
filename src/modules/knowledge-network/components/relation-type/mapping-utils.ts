/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type {
  RelationTypeResourceRowMapping,
  RelationTypeMappingConfig,
  RelationTypePropertyMapping,
  StoredRelationProperty,
} from "@/modules/knowledge-network/types/knowledge-network";
import {
  constraintFieldsForType,
  isRangeReversed,
  rangeBoundFits,
} from "@/modules/knowledge-network/utils/property-declarations";

/** A field or property a mapping can name, as the mapping tables list them. */
export type RelationTypeMappingField = {
  comment?: string;
  displayName: string;
  name: string;
  type: string;
};

/**
 * Where the mapping reads object types' properties and data resources' fields from, for a caller
 * whose object types are not a network's own, such as a project's draft. Absent, the network's are
 * read.
 */
export type RelationTypeMappingReaders = {
  readObjectTypeProperties: (objectTypeId: string) => Promise<RelationTypeMappingField[]>;
  readResourceFields: (resourceId: string) => Promise<RelationTypeMappingField[]>;
};

export type RelationTypeMappingFormValues = {
  mappingMode: "direct" | "resource";
  mappingRules: RelationTypeMappingConfig;
};

export function createEmptyPropertyMapping(): RelationTypePropertyMapping {
  return {
    sourcePropertyName: "",
    targetPropertyName: "",
  };
}

export function createEmptyResourceMapping(): RelationTypeResourceRowMapping {
  return {
    resourceSourcePropertyName: "",
    resourceTargetPropertyName: "",
    sourceObjectPropertyName: "",
    targetObjectPropertyName: "",
  };
}

export function createDefaultDirectMappingRules(): RelationTypeMappingConfig {
  return {
    backingDataSourceId: "",
    backingDataSourceName: "",
    resourceMappings: [createEmptyResourceMapping()],
    propertyMappings: [createEmptyPropertyMapping()],
    sourceObjectTypeId: "",
    targetObjectTypeId: "",
  };
}

export function createDefaultResourceMappingRules(): RelationTypeMappingConfig {
  return createDefaultDirectMappingRules();
}

export function createDefaultRelationTypeMappingValues(
  mappingMode: "direct" | "resource" = "direct",
): RelationTypeMappingFormValues {
  return {
    mappingMode,
    mappingRules:
      mappingMode === "resource"
        ? createDefaultResourceMappingRules()
        : createDefaultDirectMappingRules(),
  };
}

export function resetMappingRulesForMode(mode: "direct" | "resource"): RelationTypeMappingConfig {
  return mode === "resource"
    ? createDefaultResourceMappingRules()
    : createDefaultDirectMappingRules();
}

export function countValidResourceMappings(mappings: RelationTypeResourceRowMapping[]): number {
  return mappings.filter(
    (item) =>
      item.sourceObjectPropertyName &&
      item.resourceSourcePropertyName &&
      item.resourceTargetPropertyName &&
      item.targetObjectPropertyName,
  ).length;
}

/** Nothing of the mapping is filled in: the relation may be saved and mapped later. */
export function isRelationTypeMappingEmpty(value: RelationTypeMappingFormValues): boolean {
  const { mappingRules } = value;
  if (value.mappingMode === "direct") {
    return mappingRules.propertyMappings.every(
      (item) => !item.sourcePropertyName && !item.targetPropertyName,
    );
  }
  return (
    !mappingRules.backingDataSourceId &&
    !mappingRules.relationProperties?.length &&
    mappingRules.resourceMappings.every(
      (item) =>
        !item.sourceObjectPropertyName &&
        !item.resourceSourcePropertyName &&
        !item.resourceTargetPropertyName &&
        !item.targetObjectPropertyName,
    )
  );
}

function hasDuplicateValues(values: string[]): boolean {
  return new Set(values).size !== values.length;
}

export function normalizeRelationTypeMappingValues(
  value: RelationTypeMappingFormValues,
): RelationTypeMappingFormValues {
  if (value.mappingMode === "resource") {
    const resourceMappings = value.mappingRules.resourceMappings
      .filter(
        (item) =>
          item.sourceObjectPropertyName &&
          item.resourceSourcePropertyName &&
          item.resourceTargetPropertyName &&
          item.targetObjectPropertyName,
      )
      .map((item) => ({ ...item }));

    return {
      mappingMode: value.mappingMode,
      mappingRules: {
        ...(value.mappingRules.relationProperties !== undefined
          ? {
              relationProperties: value.mappingRules.relationProperties.map((property) => ({
                ...property,
              })),
            }
          : {}),
        backingDataSourceId: value.mappingRules.backingDataSourceId,
        backingDataSourceName: value.mappingRules.backingDataSourceName,
        resourceMappings:
          resourceMappings.length > 0 ? resourceMappings : [createEmptyResourceMapping()],
        propertyMappings: [createEmptyPropertyMapping()],
        sourceObjectTypeId: value.mappingRules.sourceObjectTypeId,
        targetObjectTypeId: value.mappingRules.targetObjectTypeId,
      },
    };
  }

  const propertyMappings = value.mappingRules.propertyMappings
    .filter((item) => item.sourcePropertyName && item.targetPropertyName)
    .map((item) => ({
      sourcePropertyName: item.sourcePropertyName,
      targetPropertyName: item.targetPropertyName,
    }));

  return {
    mappingMode: value.mappingMode,
    mappingRules: {
      backingDataSourceId: "",
      backingDataSourceName: "",
      resourceMappings: [createEmptyResourceMapping()],
      propertyMappings:
        propertyMappings.length > 0 ? propertyMappings : [createEmptyPropertyMapping()],
      sourceObjectTypeId: value.mappingRules.sourceObjectTypeId,
      targetObjectTypeId: value.mappingRules.targetObjectTypeId,
    },
  };
}

export function validateRelationTypeMappingValues(
  t: (key: string) => string,
  value: RelationTypeMappingFormValues,
): string | null {
  const { mappingRules } = value;

  if (!mappingRules.sourceObjectTypeId) {
    return t("knowledgeNetwork.relationTypeSourceObjectRequired");
  }

  if (!mappingRules.targetObjectTypeId) {
    return t("knowledgeNetwork.relationTypeTargetObjectRequired");
  }

  if (isRelationTypeMappingEmpty(value)) {
    return null;
  }

  if (value.mappingMode === "direct") {
    const validMappings = mappingRules.propertyMappings.filter(
      (item) => item.sourcePropertyName && item.targetPropertyName,
    );

    if (validMappings.length === 0) {
      return t("knowledgeNetwork.relationTypePropertyMappingRequired");
    }

    const mappingKeys = validMappings.map(
      (item) => `${item.sourcePropertyName}::${item.targetPropertyName}`,
    );

    if (hasDuplicateValues(mappingKeys)) {
      return t("knowledgeNetwork.relationTypeDuplicatePropertyMapping");
    }

    return null;
  }

  if (!mappingRules.backingDataSourceId) {
    return t("knowledgeNetwork.relationTypeResourceRequired");
  }

  if (countValidResourceMappings(mappingRules.resourceMappings) === 0) {
    return t("knowledgeNetwork.relationTypeResourceMappingRequired");
  }

  const validResourceMappings = mappingRules.resourceMappings.filter(
    (item) =>
      item.sourceObjectPropertyName &&
      item.resourceSourcePropertyName &&
      item.resourceTargetPropertyName &&
      item.targetObjectPropertyName,
  );
  const resourceMappingKeys = validResourceMappings.map(
    (item) =>
      `${item.sourceObjectPropertyName}::${item.resourceSourcePropertyName}::${item.resourceTargetPropertyName}::${item.targetObjectPropertyName}`,
  );

  if (hasDuplicateValues(resourceMappingKeys)) {
    return t("knowledgeNetwork.relationTypeDuplicateResourceMapping");
  }

  return validateRelationProperties(t, mappingRules.relationProperties);
}

export function validateRelationProperties(
  t: (key: string) => string,
  properties?: StoredRelationProperty[],
): string | null {
  if (!properties) return null;
  const key = "knowledgeNetwork.relationProperties.";
  const names = properties.map((property) => property.name.trim());
  if (names.some((name) => !name)) return t(key + "nameRequired");
  if (new Set(names).size !== names.length) return t(key + "duplicateName");
  for (const property of properties) {
    if (!property.type) return t(key + "typeRequired");
    if (!property.mappedField) return t(key + "fieldRequired");
    const range = property.constraints?.range;
    const kind = constraintFieldsForType(property.type).range;
    if (range) {
      if (
        !kind ||
        [range.min, range.max].some(
          (bound) => bound !== undefined && !rangeBoundFits(kind, bound),
        ) ||
        isRangeReversed(kind, range)
      )
        return t(key + "invalidRange");
    }
  }
  return null;
}

export function buildRelationTypeMappingRulesFromDetail(detail: {
  backingDataSourceId?: string;
  backingDataSourceName?: string;
  resourceMappings: RelationTypeResourceRowMapping[];
  mappingMode: "direct" | "resource";
  propertyMappings: RelationTypePropertyMapping[];
  sourceObjectTypeId: string;
  targetObjectTypeId: string;
}): RelationTypeMappingConfig {
  return {
    backingDataSourceId: detail.backingDataSourceId ?? "",
    backingDataSourceName: detail.backingDataSourceName,
    resourceMappings:
      detail.resourceMappings.length > 0
        ? detail.resourceMappings.map((item) => ({ ...item }))
        : [createEmptyResourceMapping()],
    propertyMappings:
      detail.propertyMappings.length > 0
        ? detail.propertyMappings.map((item) => ({ ...item }))
        : [createEmptyPropertyMapping()],
    sourceObjectTypeId: detail.sourceObjectTypeId,
    targetObjectTypeId: detail.targetObjectTypeId,
  };
}
