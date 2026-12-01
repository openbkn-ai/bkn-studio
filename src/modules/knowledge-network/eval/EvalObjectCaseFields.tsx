/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { EvalDeclarationCaseFields } from "./EvalDeclarationCaseFields";
import { isLegacyDescriptionRule, templateRuleScopeText } from "./eval-template-rules";
import { EvalRuleProgramFields } from "./EvalRuleProgramFields";
import {
  newRuleProgram,
  ruleCheckCapabilityText,
  ruleCheckScope,
  ruleCheckScopeKind,
  validateRuleProgram,
  type EvalRuleCheck,
  type EvalRuleProgram,
} from "./rule-check-model";
import { caseUiText } from "./case-ui-text";
import { evalScalarText } from "./eval-scalar-text";

import { Alert, Button, Input, InputNumber, Select, Space, Spin, Typography } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getEvalTemplateConfig,
  type EvalCaseDefinition,
  type EvalCaseResource,
  type EvalTemplateConfig,
} from "./m0-run.service";
import { previewRuleApplication, type RuleApplicationRow } from "./rule-application.service";
import styles from "./EvalCaseEditorDrawer.module.css";
import { EvalFieldLabel } from "./EvalFieldLabel";
import {
  parsePrecisionPreservingJSON,
  transformPrecisionSafeJSONRequest,
} from "@/framework/request/precision-safe-json";
import { EvalLogicalPropertyCaseFields } from "./EvalLogicalPropertyCaseFields";
import { EvalDefinitionOnlyFields } from "./EvalDefinitionOnlyFields";
import { useEvalTranslation } from "./useEvalTranslation";
import { getKnowledgeNetworkObjectTypeDetail } from "../services/object-type.service";
import type { ObjectTypeDetail } from "../types/object-type";

function propertyRuleMatchesType(
  rule: EvalTemplateConfig["rules"][number],
  type: "dataProperty" | "logicProperty",
) {
  const target = rule.check?.declaration?.target;
  if (target === "property") return true;
  if (target === "dataProperty") return type === "dataProperty";
  if (
    target === "logicProperty" ||
    rule.id === "object-logic-property" ||
    rule.id.startsWith("logic-property-")
  ) {
    return type === "logicProperty";
  }
  return type === "dataProperty";
}

function propertyFieldName(row: RuleApplicationRow) {
  const prefix = `${row.resource_name} / `;
  return row.target_name.startsWith(prefix)
    ? row.target_name.slice(prefix.length)
    : row.target_name;
}

function qualityProgram(ruleId?: string): EvalRuleProgram {
  const empty = { field: "", operator: "non_empty" };
  switch (ruleId) {
    case "quality-conditional-required":
      return {
        version: 1,
        where: { mode: "all", conditions: [{ field: "", operator: "eq" }] },
        expect: { mode: "all", conditions: [empty] },
      };
    case "quality-field-consistency":
      return {
        version: 1,
        expect: { mode: "all", conditions: [{ field: "", operator: "eq", other_field: "" }] },
      };
    case "quality-business-key-unique":
      return {
        version: 1,
        expect: { mode: "all", conditions: [empty, { ...empty }] },
        aggregates: [{ function: "duplicate_count", fields: ["", ""], operator: "eq", value: 0 }],
        aggregate_scope: "sample",
      };
    default:
      return newRuleProgram("objectType");
  }
}

type Props = {
  networkId: string;
  resource: EvalCaseResource;
  initialDefinition?: EvalCaseDefinition;
  onDefinitionOnlyChange?: (value: boolean) => void;
  onPrepared: (definition?: EvalCaseDefinition) => void;
};

// The server owns rule matching and executable definitions. Text is never compiled into a query here.
export function EvalObjectCaseFields({
  networkId,
  resource,
  initialDefinition,
  onPrepared,
  onDefinitionOnlyChange,
}: Props) {
  const { t } = useEvalTranslation();
  const definitionText = (key: string) => t(`knowledgeNetwork.eval.definitionOnly.${key}`);
  const text = (key: string) => t(`knowledgeNetwork.eval.objectRuleUi.${key}`);
  const [config, setConfig] = useState<EvalTemplateConfig>();
  const [kind, setKind] = useState<"objectType" | "objectProperty">(
    initialDefinition?.diagnostic_spec.rule_snapshot &&
      (initialDefinition.diagnostic_spec.rule_snapshot as { kind?: string }).kind ===
        "objectProperty"
      ? "objectProperty"
      : "objectType",
  );
  const [ruleId, setRuleId] = useState<string | undefined>(
    evalScalarText(initialDefinition?.diagnostic_spec.template_rule_id ?? "") || undefined,
  );
  const [rows, setRows] = useState<RuleApplicationRow[]>([]);
  const [target, setTarget] = useState<string>();
  const [propertyKey, setPropertyKey] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [configRetry, setConfigRetry] = useState(0);
  const [propertyRetry, setPropertyRetry] = useState(0);
  const [propertyDetails, setPropertyDetails] = useState<{
    networkId: string;
    resourceId: string;
    detail: ObjectTypeDetail;
  }>();
  const [propertyError, setPropertyError] = useState(false);
  const [sampleRows, setSampleRows] = useState("");
  const [businessProgram, setBusinessProgram] = useState<EvalRuleProgram>(() => qualityProgram());
  const [allowedValues, setAllowedValues] = useState("");
  const [threshold, setThreshold] = useState<number>();
  const [standardVersion, setStandardVersion] = useState("");
  const [recordDefinition, setRecordDefinition] = useState(
    !!initialDefinition?.diagnostic_spec.definition_only,
  );
  const [sampleRefs, setSampleRefs] = useState("");
  const [sampleFields, setSampleFields] = useState("");
  const [filterOperator, setFilterOperator] = useState("eq");
  const [filterValue, setFilterValue] = useState("");
  const generation = useRef(0);
  const recheckSelection = useRef(false);
  const invalidate = useCallback(() => {
    generation.current++;
  }, []);
  const initialTargetName = evalScalarText(initialDefinition?.diagnostic_spec.target_name ?? "");
  const prefix = `${resource.name} / `;
  const initialName = initialTargetName.startsWith(prefix)
    ? initialTargetName.slice(prefix.length)
    : initialTargetName;
  useEffect(() => {
    invalidate();
    return invalidate;
  }, [networkId, resource.kind, resource.id, ruleId, target, propertyKey, invalidate]);
  useEffect(() => {
    setSampleRows("");
    const initialRule = evalScalarText(initialDefinition?.diagnostic_spec.template_rule_id ?? "");
    const initialTarget = initialDefinition?.execution_spec.target as
      { resource_id?: string } | undefined;
    const savedCheck =
      initialRule === ruleId &&
      initialTarget?.resource_id === resource.id &&
      (propertyKey === undefined || propertyKey === `dataProperty:${initialName}`)
        ? (initialDefinition?.execution_spec.check as EvalRuleCheck | undefined)
        : undefined;
    setBusinessProgram(savedCheck?.program ?? qualityProgram(ruleId));
    setAllowedValues(
      savedCheck?.type === "enum" && savedCheck.values?.length
        ? transformPrecisionSafeJSONRequest(savedCheck.values)
        : "",
    );
    setThreshold(
      savedCheck?.type === "fill_rate" && savedCheck.minimum
        ? Number(savedCheck.minimum)
        : savedCheck?.type === "freshness" && savedCheck.maximum
          ? Number(savedCheck.maximum)
          : undefined,
    );
    setStandardVersion(savedCheck?.program?.standard?.version ?? "");
    setSampleRefs(savedCheck?.program?.standard?.evidence_refs.join("\n") ?? "");
    setSampleFields("");
    setFilterValue("");
  }, [networkId, resource.kind, resource.id, ruleId, propertyKey, initialDefinition, initialName]);
  useEffect(() => {
    let active = true;
    setError("");
    getEvalTemplateConfig(networkId)
      .then((value) => {
        if (active) setConfig(value);
      })
      .catch(() => {
        if (active) setError(caseUiText("failedToLoadChecksTryAgain"));
      });
    return () => {
      active = false;
    };
  }, [networkId, configRetry]);
  const catalogRules = useMemo(
    () =>
      config?.rules.filter(
        (rule) =>
          rule.kind === kind &&
          !isLegacyDescriptionRule(rule, config.execution_support?.[rule.id]?.check),
      ) ?? [],
    [config, kind],
  );
  const rules = useMemo(() => catalogRules.filter((rule) => rule.enabled), [catalogRules]);
  useEffect(() => {
    setPropertyDetails(undefined);
    setPropertyError(false);
    if (kind !== "objectProperty") return;
    let active = true;
    void getKnowledgeNetworkObjectTypeDetail(networkId, resource.id, {
      skipErrorToast: true,
      includeOperations: false,
    })
      .then((detail) => {
        if (!active) return;
        if (detail) setPropertyDetails({ networkId, resourceId: resource.id, detail });
        else setPropertyError(true);
      })
      .catch(() => {
        if (active) setPropertyError(true);
      });
    return () => {
      active = false;
    };
  }, [kind, networkId, resource.id, propertyRetry]);

  const detail =
    propertyDetails?.networkId === networkId && propertyDetails.resourceId === resource.id
      ? propertyDetails.detail
      : undefined;
  const properties = useMemo(() => {
    const options = (
      entries: ObjectTypeDetail["dataProperties"] | ObjectTypeDetail["logicProperties"],
      type: "dataProperty" | "logicProperty",
    ) =>
      entries.map(({ name, displayName }) => ({
        key: `${type}:${name}`,
        name,
        label: displayName.trim() || name,
        type,
      }));
    return detail
      ? [
          ...options(detail.dataProperties, "dataProperty"),
          ...options(detail.logicProperties, "logicProperty"),
        ]
      : [];
  }, [detail]);
  const initialRule = rules.find(
    (rule) => rule.id === initialDefinition?.diagnostic_spec.template_rule_id,
  );
  const initialProperty = properties.find(
    (entry) =>
      entry.name === initialName &&
      (!initialRule || propertyRuleMatchesType(initialRule, entry.type)),
  );
  const property =
    properties.find((entry) => entry.key === propertyKey) ??
    (propertyKey === undefined ? initialProperty : undefined);
  const propertyRules = useMemo(
    () => (property ? rules.filter((rule) => propertyRuleMatchesType(rule, property.type)) : []),
    [rules, property],
  );
  const instanceRuleId = kind === "objectType" ? ruleId : undefined;
  const previewRuleIds = useMemo(
    () =>
      kind === "objectProperty"
        ? propertyRules.map((rule) => rule.id)
        : instanceRuleId
          ? [instanceRuleId]
          : [],
    [kind, propertyRules, instanceRuleId],
  );
  const hasConfig = !!config;
  const initialTargetId = evalScalarText(initialDefinition?.diagnostic_spec.target_id ?? "");
  const initialRuleId = evalScalarText(initialDefinition?.diagnostic_spec.template_rule_id ?? "");
  useEffect(() => {
    onPrepared(undefined);
    setBusy(false);
    setRows([]);
    setTarget(undefined);
    if (!previewRuleIds.length) {
      if (recheckSelection.current && hasConfig) {
        recheckSelection.current = false;
        setRuleId(undefined);
      }
      return;
    }
    let active = true;
    setBusy(true);
    setError("");
    const request = {
      resources: [{ kind: resource.kind, id: resource.id }],
      rule_ids: previewRuleIds,
      page: 1,
      limit: 100,
      ...(property ? { q: property.name } : {}),
    };
    const load = async () => {
      const first = await previewRuleApplication(networkId, request);
      if (!property) return first.entries;
      const matches = first.entries.filter((row) => propertyFieldName(row) === property.name);
      for (let page = 2; active && (page - 1) * first.limit < first.total; page++) {
        const next = await previewRuleApplication(networkId, { ...request, page });
        matches.push(...next.entries.filter((row) => propertyFieldName(row) === property.name));
      }
      return matches;
    };
    void load()
      .then((entries) => {
        if (!active) return;
        setRows(entries);
        if (kind === "objectProperty" && recheckSelection.current) {
          recheckSelection.current = false;
          setRuleId((selected) => {
            const matches = entries.filter((entry) => entry.rule_id === selected);
            return matches.length === 1 && matches[0].match === "applicable" ? selected : undefined;
          });
        }
        if (kind === "objectType" && entries.length === 1) {
          const row = entries[0];
          setTarget(row.target_key);
          if (row.match === "applicable" && row.ready_for_save) onPrepared(row.prepared_definition);
        }
      })
      .catch(() => {
        if (active) setError(caseUiText("failedToLoadTheCheckConfigurationTryAgain"));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [
    networkId,
    resource.kind,
    resource.id,
    previewRuleIds,
    kind,
    property,
    retry,
    onPrepared,
    hasConfig,
  ]);
  const propertyRows = useMemo(() => {
    const grouped = new Map<string, RuleApplicationRow[]>();
    for (const row of rows) {
      const matches = grouped.get(row.rule_id);
      if (matches) matches.push(row);
      else grouped.set(row.rule_id, [row]);
    }
    return new Map(
      [...grouped].map(([id, matches]) => [
        id,
        matches.length === 1
          ? matches[0]
          : id === initialRuleId
            ? matches.find((row) => row.target_id === initialTargetId)
            : undefined,
      ]),
    );
  }, [rows, initialRuleId, initialTargetId]);
  const selectedRule = rules.find((r) => r.id === ruleId);
  const scopeText = selectedRule && templateRuleScopeText(selectedRule);
  const checkType =
    selectedRule?.check?.type ?? config?.execution_support?.[ruleId ?? ""]?.check?.type;
  const definitionOnly =
    !!selectedRule &&
    (recordDefinition || config?.execution_support?.[selectedRule.id]?.status !== "supported");
  const modeCallback = useRef(onDefinitionOnlyChange);
  modeCallback.current = onDefinitionOnlyChange;
  useEffect(() => {
    modeCallback.current?.(definitionOnly);
    return () => modeCallback.current?.(false);
  }, [definitionOnly]);
  const selectedRow =
    kind === "objectProperty" && ruleId
      ? propertyRows.get(ruleId)
      : rows.find((row) => row.target_key === target);
  useEffect(() => {
    if (
      kind === "objectProperty" &&
      !definitionOnly &&
      checkType !== "declaration" &&
      checkType !== "logical_property"
    ) {
      onPrepared(
        selectedRow?.match === "applicable" && selectedRow.ready_for_save
          ? selectedRow.prepared_definition
          : undefined,
      );
    }
  }, [kind, selectedRow, definitionOnly, checkType, onPrepared]);
  const selectedTarget = useMemo(
    () => (selectedRow ? { id: selectedRow.target_id, name: selectedRow.target_name } : undefined),
    [selectedRow],
  );
  const selectedReason =
    selectedRow?.match_reason ||
    selectedRow?.missing.join("；") ||
    selectedRow?.execution_reason ||
    definitionText("runtimeMissing");
  const needsProgram = checkType === "program" && !!selectedRule?.check?.program_input;
  const propertyReference = kind === "objectProperty" && checkType === "mapped_values";
  const needsAllowedValues = checkType === "enum" && !!selectedRule?.check?.program_input;
  const needsThreshold =
    !!selectedRule?.check?.program_input &&
    (checkType === "fill_rate" || checkType === "freshness");
  const thresholdLabel = text(checkType === "fill_rate" ? "minimumFillRate" : "maximumAge");
  const needsSamples =
    needsProgram ||
    needsAllowedValues ||
    needsThreshold ||
    ["instance_lookup", "mapped_values", "property_filter"].includes(checkType ?? "");
  const checkCapability = config?.check_capabilities?.find(
    (capability) => capability.type === checkType,
  );
  const editSample = (set: (value: string) => void, value: string) => {
    generation.current++;
    setBusy(false);
    set(value);
    setError("");
    onPrepared(undefined);
  };
  const prepareSample = async () => {
    const row = selectedRow;
    if (!row || !ruleId) return;
    const current = ++generation.current;
    onPrepared(undefined);
    setError("");
    setBusy(true);
    try {
      const evidenceRefs = sampleRefs
        .split("\n")
        .map((value) => value.trim())
        .filter(Boolean);
      if (needsProgram) validateRuleProgram(businessProgram);
      const args: Record<string, unknown> = needsProgram
        ? {
            program: {
              ...businessProgram,
              standard: { version: standardVersion.trim(), evidence_refs: evidenceRefs },
            },
          }
        : needsAllowedValues
          ? { values: parsePrecisionPreservingJSON(allowedValues) }
          : needsThreshold
            ? { threshold }
            : {
                rows: parsePrecisionPreservingJSON(sampleRows),
                evidence_refs: sampleRefs
                  .split("\n")
                  .map((value) => value.trim())
                  .filter(Boolean),
              };
      if (checkType === "mapped_values" && !propertyReference)
        args.fields = sampleFields
          .split(/[,，]/)
          .map((value) => value.trim())
          .filter(Boolean);
      if (checkType === "property_filter") {
        args.operator = filterOperator;
        args.value = parsePrecisionPreservingJSON(filterValue);
      }
      const scopeKind = needsProgram
        ? ruleCheckScopeKind({ type: "program", program: businessProgram })
        : needsAllowedValues || needsThreshold
          ? ruleCheckScopeKind(selectedRule?.check, ruleId, row.paged_full_scope)
          : "specifiedSamples";
      const preview = await previewRuleApplication(networkId, {
        resources: [{ kind: resource.kind, id: resource.id }],
        rule_ids: [ruleId],
        samples: [
          {
            ...row.sample,
            arguments: args,
            scope:
              ruleCheckScope(scopeKind, row.sample.scope as EvalRuleCheck["scope"]) ??
              row.sample.scope,
          },
        ],
        only_samples: true,
        page: 1,
        limit: 100,
      });
      if (current !== generation.current) return;
      const prepared = preview.entries.find((item) => item.target_key === row.target_key);
      if (!prepared?.ready_for_save || !prepared.prepared_definition) {
        setError(
          prepared?.missing.join("；") ||
            prepared?.save_error ||
            text(
              needsProgram
                ? "businessInvalid"
                : needsThreshold
                  ? "invalidQualityThreshold"
                  : needsAllowedValues
                    ? "allowedValuesInvalid"
                    : "sampleInvalid",
            ),
        );
        return;
      }
      setRows((currentRows) =>
        currentRows.map((item) => (item.target_key === row.target_key ? prepared : item)),
      );
      onPrepared(prepared.prepared_definition);
    } catch {
      if (current === generation.current)
        setError(
          text(
            needsProgram
              ? "businessInvalid"
              : needsThreshold
                ? "invalidQualityThreshold"
                : needsAllowedValues
                  ? "allowedValuesInvalid"
                  : "sampleInvalid",
          ),
        );
    } finally {
      if (current === generation.current) setBusy(false);
    }
  };
  return (
    <Space direction="vertical" size={12} style={{ width: "100%" }}>
      <div className={styles.criteriaValues}>
        <div>
          <div className={styles.fieldLabel}>
            {caseUiText("knowledgeNetwork.eval.templateUi.columns.check")}
          </div>
          <Select
            aria-label={caseUiText("knowledgeNetwork.eval.templateUi.columns.check")}
            style={{ width: "100%" }}
            value={kind}
            disabled={!!initialDefinition?.diagnostic_spec.definition_only}
            options={[
              { value: "objectType", label: caseUiText("objectInstances") },
              { value: "objectProperty", label: caseUiText("objectProperties") },
            ]}
            onChange={(value) => {
              setKind(value);
              recheckSelection.current = false;
              setRecordDefinition(false);
              setRuleId(undefined);
              setPropertyKey("");
              setError("");
              onPrepared(undefined);
            }}
          />
        </div>
        {kind === "objectProperty" && (
          <div>
            <EvalFieldLabel required>{caseUiText("propertyToCheckRequired")}</EvalFieldLabel>
            <Select
              aria-label={caseUiText("knowledgeNetwork.eval.relationChecks.property")}
              style={{ width: "100%" }}
              placeholder={caseUiText("selectAnActualPropertyToCheckSearchBy")}
              showSearch
              optionFilterProp="searchText"
              loading={!detail && !propertyError}
              value={property?.key}
              disabled={!!initialDefinition?.diagnostic_spec.definition_only}
              options={properties.map((entry) => ({
                value: entry.key,
                label:
                  entry.type === "logicProperty"
                    ? t("knowledgeNetwork.eval.objectRuleUi.logicalField", { field: entry.label })
                    : entry.label,
                searchText: `${entry.name} ${entry.label}`,
              }))}
              onChange={(value) => {
                setPropertyKey(value);
                setRows([]);
                setBusy(true);
                recheckSelection.current = true;
                setError("");
                setRecordDefinition(false);
                onPrepared(undefined);
              }}
            />
          </div>
        )}
        <div style={kind === "objectProperty" ? { gridColumn: "1 / -1" } : undefined}>
          <EvalFieldLabel
            required
            hint={
              selectedRule &&
              (checkCapability
                ? ruleCheckCapabilityText(checkCapability, "help")
                : selectedRule.description)
            }
          >
            {caseUiText("checkRequired")}
          </EvalFieldLabel>
          <Select
            aria-label={caseUiText("knowledgeNetwork.eval.relationChecks.check")}
            showSearch
            optionFilterProp="label"
            style={{ width: "100%" }}
            placeholder={definitionText("chooseCheck")}
            value={ruleId}
            disabled={
              !!initialDefinition?.diagnostic_spec.definition_only ||
              (kind === "objectProperty" && (!property || busy || !!error))
            }
            loading={(!config && !error) || (kind === "objectProperty" && busy)}
            options={catalogRules
              .map((rule) => {
                const entry = propertyRows.get(rule.id);
                const otherPropertyType = property && !propertyRuleMatchesType(rule, property.type);
                const unmatched = kind === "objectProperty" && entry?.match !== "applicable";
                const unavailable = !rule.enabled || !!otherPropertyType || unmatched;
                const reason = !rule.enabled
                  ? text("ruleDisabledInLibrary")
                  : otherPropertyType
                    ? text(
                        property?.type === "dataProperty"
                          ? "ruleForLogicalProperty"
                          : "ruleForDataProperty",
                      )
                    : unmatched
                      ? (entry?.match === "not_applicable"
                          ? templateRuleScopeText(rule)
                          : entry?.match_reason) ||
                        entry?.match_reason ||
                        text("propertyRuleUnavailable")
                      : config?.execution_support?.[rule.id]?.reason;
                return {
                  value: rule.id,
                  label: rule.title,
                  disabled: unavailable,
                  title: reason,
                  reason: unavailable ? reason : undefined,
                };
              })
              .sort((left, right) => Number(left.disabled) - Number(right.disabled))}
            optionRender={({ data }) => (
              <>
                <div>{data.label}</div>
                {data.reason && <Typography.Text type="secondary">{data.reason}</Typography.Text>}
              </>
            )}
            onChange={(value) => {
              setRuleId(value);
              setError("");
              setRecordDefinition(false);
              onPrepared(undefined);
            }}
          />
        </div>
      </div>
      {busy && <Spin size="small" />}
      {!definitionOnly && checkType === "declaration" && selectedRow?.match === "applicable" && (
        <EvalDeclarationCaseFields
          key={selectedRow.target_key}
          networkId={networkId}
          row={selectedRow}
          initialDefinition={initialDefinition}
          onPrepared={onPrepared}
        />
      )}
      {!definitionOnly &&
        checkType === "logical_property" &&
        selectedRow &&
        selectedRow.match === "applicable" && (
          <EvalLogicalPropertyCaseFields
            key={selectedRow.target_key}
            networkId={networkId}
            row={selectedRow}
            initialDefinition={initialDefinition}
            onPrepared={onPrepared}
          />
        )}
      {definitionOnly && selectedRule && selectedTarget && (
        <EvalDefinitionOnlyFields
          key={`${selectedRule.id}:${selectedTarget.id}`}
          networkId={networkId}
          resource={resource}
          rule={selectedRule}
          target={selectedTarget}
          reason={
            recordDefinition
              ? selectedReason
              : config?.execution_support?.[selectedRule.id]?.reason ||
                definitionText("notSupported")
          }

          initialDefinition={initialDefinition}
          onPrepared={onPrepared}
        />
      )}
      {recordDefinition &&
        selectedRule &&
        config?.execution_support?.[selectedRule.id]?.status === "supported" &&
        selectedRow?.match === "applicable" && (
          <Button
            onClick={() => {
              onPrepared(selectedRow.ready_for_save ? selectedRow.prepared_definition : undefined);
              setRecordDefinition(false);
            }}
          >
            {definitionText("configureExecution")}
          </Button>
        )}
      {!definitionOnly &&
        selectedRule &&
        selectedRow &&
        !busy &&
        !error &&
        !selectedRow.ready_for_save &&
        !(needsSamples && selectedRow.match === "applicable") &&
        checkType !== "logical_property" &&
        checkType !== "declaration" && (
          <Alert
            type="info"
            message={t("knowledgeNetwork.eval.objectRuleUi.targetNotReady", {
              target:
                kind === "objectProperty"
                  ? property?.label || propertyFieldName(selectedRow)
                  : resource.name,
            })}
            description={
              <>
                <div>{selectedReason}</div>
                {selectedRow.match === "not_applicable" && scopeText && (
                  <div>
                    {t("knowledgeNetwork.eval.objectRuleUi.applicability", {
                      condition: scopeText,
                    })}
                  </div>
                )}
              </>
            }
            action={
              selectedRow.match === "applicable" && (
                <Button
                  size="small"
                  onClick={() => {
                    onPrepared(undefined);
                    setRecordDefinition(true);
                  }}
                >
                  {definitionText("configure")}
                </Button>
              )
            }
          />
        )}
      {!definitionOnly && needsSamples && ruleId && selectedRow?.match === "applicable" && (
        <Space direction="vertical" style={{ width: "100%" }}>
          {checkType === "mapped_values" && !propertyReference && (
            <label style={{ display: "block", width: "100%" }}>
              {text("fields")}
              <Input
                aria-label={text("fields")}
                value={sampleFields}
                onChange={(e) => editSample(setSampleFields, e.target.value)}
              />
            </label>
          )}
          {checkType === "property_filter" && (
            <div className={styles.criteriaValues}>
              <label>
                {text("operator")}
                <Select
                  aria-label={text("operator")}
                  value={filterOperator}
                  style={{ width: "100%" }}
                  options={["eq", "ne", "gt", "gte", "lt", "lte"].map((value) => ({
                    value,
                    label: { eq: "=", ne: "≠", gt: ">", gte: "≥", lt: "<", lte: "≤" }[value],
                  }))}
                  onChange={(value) => editSample(setFilterOperator, value)}
                />
              </label>
              <label>
                {text("filterValue")}
                <Input
                  aria-label={text("filterValue")}
                  value={filterValue}
                  onChange={(e) => editSample(setFilterValue, e.target.value)}
                />
              </label>
            </div>
          )}
          {needsAllowedValues ? (
            <label style={{ display: "block", width: "100%" }}>
              <EvalFieldLabel required hint={text("allowedValuesHelp")}>
                {text("allowedValues")}
              </EvalFieldLabel>
              <Input.TextArea
                aria-label={text("allowedValues")}
                rows={3}
                value={allowedValues}
                onChange={(e) => editSample(setAllowedValues, e.target.value)}
              />
            </label>
          ) : needsThreshold ? (
            <div>
              <EvalFieldLabel required>{thresholdLabel}</EvalFieldLabel>
              <InputNumber
                aria-label={thresholdLabel}
                min={1}
                max={checkType === "fill_rate" ? 100 : 525600}
                precision={0}
                value={threshold}
                onChange={(value) => {
                  generation.current++;
                  setBusy(false);
                  setThreshold(value ?? undefined);
                  setError("");
                  onPrepared(undefined);
                }}
              />
            </div>
          ) : needsProgram ? (
            <>
              <label style={{ display: "block", width: "100%" }}>
                <EvalFieldLabel hint={text("businessHelp")}>
                  {text("standardVersion")}
                </EvalFieldLabel>
                <Input
                  aria-label={text("standardVersion")}
                  value={standardVersion}
                  onChange={(e) => editSample(setStandardVersion, e.target.value)}
                />
              </label>
              <EvalRuleProgramFields
                key={JSON.stringify([networkId, resource.id, ruleId])}
                kind="objectType"
                value={businessProgram}
                onChange={(value) => {
                  generation.current++;
                  setBusy(false);
                  setBusinessProgram(value);
                  setError("");
                  onPrepared(undefined);
                }}
              />
            </>
          ) : (
            <label style={{ display: "block", width: "100%" }}>
              <EvalFieldLabel
                hint={text(
                  propertyReference
                    ? "propertyReferenceHelp"
                    : checkType === "mapped_values"
                      ? "mappingHelp"
                      : checkType === "instance_lookup"
                        ? "lookupHelp"
                        : "sampleHelp",
                )}
              >
                {text("rows")}
              </EvalFieldLabel>
              <Input.TextArea
                aria-label={text("rows")}
                rows={4}
                value={sampleRows}
                onChange={(e) => editSample(setSampleRows, e.target.value)}
              />
            </label>
          )}
          {!needsAllowedValues && !needsThreshold && (
            <>
              <label style={{ display: "block", width: "100%" }}>
                <EvalFieldLabel required={needsProgram || propertyReference}>
                  {text(needsProgram ? "standardRefs" : "refs")}
                </EvalFieldLabel>
                <Input.TextArea
                  aria-label={text(needsProgram ? "standardRefs" : "refs")}
                  rows={2}
                  value={sampleRefs}
                  onChange={(e) => editSample(setSampleRefs, e.target.value)}
                />
              </label>
              <Typography.Text type="secondary">
                {text(needsProgram ? "standardRequired" : "sampleRequired")}
              </Typography.Text>
            </>
          )}
          <Button
            loading={busy}
            disabled={
              !selectedRow ||
              (needsProgram
                ? !standardVersion.trim() || !sampleRefs.trim()
                : needsAllowedValues
                  ? !allowedValues.trim()
                  : needsThreshold
                    ? threshold === undefined
                    : !sampleRows.trim() || (propertyReference && !sampleRefs.trim()))
            }
            onClick={() => void prepareSample()}
          >
            {text(needsProgram ? "prepareBusiness" : "prepare")}
          </Button>
        </Space>
      )}
      {!busy && ruleId && !rows.length && !error && (
        <Typography.Text type="secondary">
          {caseUiText("noMatchingCheckTargetsAreAvailableForThis")}
        </Typography.Text>
      )}
      {(error || propertyError) && (
        <Alert
          type="error"
          showIcon
          message={propertyError ? text("propertyLoadFailed") : error}
          action={
            <Button
              size="small"
              onClick={() => {
                if (propertyError) setPropertyRetry((v) => v + 1);
                else if (!config) setConfigRetry((v) => v + 1);
                else setRetry((v) => v + 1);
              }}
            >
              {caseUiText("knowledgeNetwork.eval.suiteCaseUi.retry")}
            </Button>
          }
        />
      )}
    </Space>
  );
}
