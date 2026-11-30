/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { EvalTemplateRule, EvalTargetKind } from "./types";
import type { EvalRuleCheck } from "./rule-check-model";
import { caseUiText } from "./case-ui-text";
import { definitionText } from "./eval-definition-view";

const applicabilityLabels: Partial<Record<string, Parameters<typeof caseUiText>[0]>> = {
  id: "resourceId",
  "data_source.id": "dataSourceId",
  primary_keys: "primaryKey",
  display_key: "displayKey",
  data_properties: "dataProperties",
  "data_properties.name": "propertyName",
  "data_properties.type": "propertyType",
  "data_properties.required": "propertyRequiredDeclaration",
  source_object_type_id: "sourceObjectType",
  target_object_type_id: "targetObjectType",
  type: "relationType",
  mapping_rules: "joinKeyMappings",
  cardinality: "relationCardinality",
  "constraints.required": "requiredRelationEndpoints",
  "constraints.characteristics": "relationCharacteristics",
  reverse_name: "reverseName",
  verification: "verificationStatus",
  fallback_for: "fallbackRelation",
  "definition.result_semantics.value.physical_type": "metricResultType",
  "definition.result_semantics.statistical_grain": "statisticalGrain",
  "definition.specification.kind": "calculationDefinitionType",
  object_type_id: "boundObjectType",
  action_type: "actionType",
  "action_source.type": "capabilitySourceType",
  parameters: "parameters",
  condition: "preconditions",
  impact_contracts: "impactContracts",
  affect: "writeTargets",
  capability_id: "capabilityBindingId",
};

export function applicabilityFieldLabel(field: string) {
  const label = applicabilityLabels[field];
  return label && Object.hasOwn(applicabilityLabels, field) ? caseUiText(label) : field;
}

export function templateRuleScopeText(rule: EvalTemplateRule): string {
  if (rule.origin !== "custom") return rule.appliesWhen;
  const conditions = rule.applicability?.all;
  if (!conditions) return definitionText("unconfigured");
  if (!conditions.length) return caseUiText("knowledgeNetwork.eval.definitionUi.allResources");
  return conditions
    .map(({ field, operator, value }) =>
      caseUiText("matchCondition", {
        field: applicabilityFieldLabel(field),
        comparison:
          operator === "exists" ? caseUiText("exists") : caseUiText("equalsValue", { value }),
      }),
    )
    .join(caseUiText("and"));
}

export function isLegacyDescriptionRule(rule: EvalTemplateRule, supportedCheck?: EvalRuleCheck) {
  return rule.origin === "custom" && !(rule.check ?? supportedCheck);
}

export function rulePreset(rule: EvalTemplateRule): "required" | "standard" {
  return rule.preset ?? "standard";
}

export const resourceKindGroups: { key: "conceptGroup" | "modelGroup"; kinds: EvalTargetKind[] }[] =
  [
    { key: "conceptGroup", kinds: ["objectType", "relationType"] },
    { key: "modelGroup", kinds: ["action", "metric", "function", "api", "mcp", "skill"] },
  ];

/** Temporarily deferred from rule selection; stored definitions remain compatible. */
export function isVisibleTemplateRule(rule: EvalTemplateRule): boolean {
  return rule.id !== "relation-property-values";
}
