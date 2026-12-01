/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import i18n from "i18next";
import { EvalFieldLabel } from "./EvalFieldLabel";
import { JsonTextBlock } from "@/framework/json/JsonTextBlock";
import { caseUiText } from "./case-ui-text";
import { useEvalTranslation } from "./useEvalTranslation";
import { Alert, Button, InputNumber, Select, Space, Typography } from "antd";
import { useRef, useState } from "react";
import { EvalRuleProgramFields } from "./EvalRuleProgramFields";
import { JsonInput } from "@/framework/json/JsonInput";
import { EvalCaseCriteria } from "./EvalCaseCriteria";
import { compileCriteria, newCriterion, type CaseCriterion } from "./case-form-model";
import {
  declarationRuleTemplateDescription,
  declarationRuleTemplateId,
  declarationRuleTemplates,
  newRuleProgram,
  type EvalRuleProgram,
  ruleCheckCapabilityText,
  ruleCheckCriteria,
  ruleCheckScope,
  ruleCheckScopeKind,
  ruleCheckUsesPagedFullScan,
  type DeclarationProgram,
  type EvalRuleCheck,
  type RuleCheckCapability,
} from "./rule-check-model";
import {
  formatPrecisionSafeJSON,
  parsePrecisionPreservingJSON,
  transformPrecisionSafeJSONRequest,
} from "@/framework/request/precision-safe-json";

import styles from "./EvalCaseEditorDrawer.module.css";

type Props = {
  kind: string;
  value?: EvalRuleCheck;
  capabilities: RuleCheckCapability[];
  disabled?: boolean;
  onChange: (value: EvalRuleCheck) => void;
};

function checkBindings(kind: string, capability?: RuleCheckCapability) {
  return (
    capability?.bindings?.filter(
      (binding) =>
        capability.type === "logical_property" ||
        (kind === "objectProperty" ? binding === "property" : binding !== "property"),
    ) ?? []
  );
}

export function EvalRuleCheckFields({ kind, value, capabilities, disabled, onChange }: Props) {
  const { t } = useEvalTranslation();
  const [criteria, setCriteria] = useState<CaseCriterion[]>(
    value?.type === "result_compare" ? ruleCheckCriteria(value) : [newCriterion()],
  );
  const [enumType, setEnumType] = useState(() => {
    const first = value?.values?.[0];
    return typeof first === "boolean"
      ? "boolean"
      : typeof first === "number" || (first != null && typeof first === "object")
        ? "number"
        : "string";
  });
  const [enumError, setEnumError] = useState("");
  const directProgramScope = useRef<EvalRuleCheck["scope"]>(undefined);
  const options = capabilities.filter((item) => item.kinds.includes(kind));
  const selected = options.find((item) => item.type === value?.type);
  const bindings = checkBindings(kind, selected);
  const scopeKind = ruleCheckScopeKind(value, undefined, selected?.paged_full_scope);
  const scope = ruleCheckScope(scopeKind, value?.scope);
  const timedFullScan = !!selected?.paged_full_scope && ruleCheckUsesPagedFullScan(value);
  const caseProgram = disabled && value?.program_input;
  const editableBuiltinScope =
    disabled &&
    !!selected?.builtin_scope_editable &&
    !caseProgram &&
    (scopeKind === "sample" || scopeKind === "sampleOrAll");
  const scopeDisabled = disabled && !editableBuiltinScope;
  const names: Record<string, string> = {
    primary_keys: caseUiText("objectPrimaryKeyAllComponents"),
    display_key: caseUiText("objectDisplayKey"),
    property: caseUiText("propertySelectedWhenApplyingTheRule"),
    fields: caseUiText("actualFieldsSpecifiedInTheRule"),
    call: caseUiText("callParameters"),
    result: caseUiText("expectedResultComparison"),
    "relation-definition": caseUiText("validRelationDefinitionAndMappings"),
    "relation-query": caseUiText("relationQueryAvailable"),
    "relation-result": caseUiText("correctRelationResults"),
    "relation-cardinality": caseUiText("relationCountsMatchTheDeclaration"),
    "relation-required": caseUiText("requiredRelationsPresent"),
    "relation-direction": caseUiText("correctForwardAndReverseTraversal"),
    "relation-integrity": caseUiText("validRelationEndpoints"),
    "relation-characteristics": caseUiText("relationCharacteristicsMatchTheDeclaration"),
    "relation-property-values": caseUiText("relationPropertyValuesSatisfyConstraints"),
  };
  const changeCheck = (check: EvalRuleCheck) => {
    const nextScope = ruleCheckScope(
      ruleCheckScopeKind(check, undefined, selected?.paged_full_scope),
      check.scope,
    );
    onChange({
      ...check,
      scope:
        nextScope?.mode === "all" && !ruleCheckUsesPagedFullScan(check)
          ? { mode: "all" }
          : nextScope,
    });
  };
  const update = (patch: Partial<EvalRuleCheck>) => value && changeCheck({ ...value, ...patch });
  const changeProgram = (program: EvalRuleProgram) => {
    if (!value) return;
    const wasReference = !!value.program?.reference;
    if (program.reference && !wasReference) directProgramScope.current = value.scope;
    update({
      program,
      scope: !program.reference && wasReference ? directProgramScope.current : value.scope,
    });
  };
  const changeCriteria = (next: CaseCriterion[]) => {
    setCriteria(next);
    try {
      const compiled = compileCriteria(next, true);
      update({ assertions: compiled.assertions, expected: compiled.expected_spec });
    } catch {
      update({ assertions: [], expected: {} });
    }
  };
  const scopeControls = value &&
    !caseProgram &&
    (scopeKind === "sample" || scopeKind === "sampleOrAll") && (
      <div className={styles.ruleScopeControls}>
        {scopeKind === "sampleOrAll" ? (
          <label className={styles.ruleInlineField}>
            <span>{caseUiText("defaultCheckScope")}</span>
            <Select
              aria-label={caseUiText("defaultCheckScope")}
              disabled={scopeDisabled}
              value={scope?.mode === "all" ? "all" : "sample"}
              options={[
                {
                  value: "sample",
                  label: caseUiText("knowledgeNetwork.eval.resultUi.sampleScope"),
                },
                { value: "all", label: caseUiText("knowledgeNetwork.eval.suiteCaseUi.allRows") },
              ]}
              onChange={(mode: "sample" | "all") => update({ scope: { mode } })}
            />
          </label>
        ) : (
          <span>{caseUiText("sampleOnlyScope")}</span>
        )}
        {scope?.mode === "sample" && (
          <label className={styles.ruleInlineField}>
            <span>{caseUiText("knowledgeNetwork.eval.ruleApplication.sampleRows")}</span>
            <InputNumber
              aria-label={caseUiText("knowledgeNetwork.eval.ruleApplication.sampleRows")}
              disabled={scopeDisabled}
              min={1}
              max={1000}
              precision={0}
              value={scope.limit}
              onChange={(limit) => update({ scope: { mode: "sample", limit: limit ?? 100 } })}
            />
          </label>
        )}
        {scope?.mode === "all" && timedFullScan && (
          <label className={styles.ruleInlineField}>
            <span>{caseUiText("scanRuntimeMinutes")}</span>
            <InputNumber
              aria-label={caseUiText("scanRuntimeMinutes")}
              disabled={scopeDisabled}
              min={1}
              max={1440}
              precision={0}
              value={scope.max_runtime_minutes ?? 10}
              onChange={(minutes) =>
                update({ scope: { mode: "all", max_runtime_minutes: minutes ?? 10 } })
              }
            />
          </label>
        )}
        {editableBuiltinScope && value.scope && (
          <Button type="link" onClick={() => onChange({ ...value, scope: undefined })}>
            {caseUiText("resetBuiltinCheckScope")}
          </Button>
        )}
      </div>
    );
  return (
    <Space direction="vertical" style={{ width: "100%" }} size={12}>
      <div className={styles.ruleCheckHeader}>
        <label>
          <EvalFieldLabel
            required={!disabled}
            hint={selected && ruleCheckCapabilityText(selected, "help")}
          >
            {caseUiText("checkMethod")}
          </EvalFieldLabel>
          <Select
            aria-label={caseUiText("checkMethod")}
            aria-required={!disabled}
            style={{ width: "100%" }}
            disabled={disabled}
            placeholder={caseUiText("selectExecutableCheckMethod")}
            value={value?.type}
            options={[
              ...options.map((item) => ({
                value: item.type,
                label: ruleCheckCapabilityText(item, "name"),
              })),
              ...(value && !selected
                ? [
                    {
                      value: value.type,
                      label: caseUiText("theCurrentCheckMethodIsUnavailable"),
                      disabled: true,
                    },
                  ]
                : []),
            ]}
            onChange={(type) => {
              const next = options.find((item) => item.type === type);
              if (!next) return;
              directProgramScope.current = undefined;
              changeCheck({
                type,
                binding: checkBindings(kind, next)[0],
                ...(type === "program" ? { program: newRuleProgram(kind) } : {}),
              });
              setCriteria([newCriterion()]);
              setEnumError("");
            }}
          />
        </label>
        {value && !!bindings.length && (
          <label>
            <EvalFieldLabel required={!disabled}>{caseUiText("checkField")}</EvalFieldLabel>
            <Select
              aria-label={caseUiText("checkField")}
              aria-required={!disabled}
              style={{ width: "100%" }}
              disabled={disabled}
              value={value.binding}
              options={bindings.map((binding) => ({
                value: binding,
                label: names[binding] ?? binding,
              }))}
              onChange={(binding) => update({ binding })}
            />
          </label>
        )}
      </div>
      {value?.type !== "program" && scopeControls}
      {scopeKind === "availability" && <span>{caseUiText("singleQueryScope")}</span>}
      {value?.type === "declaration" && (
        <EvalDeclarationRuleFields
          kind={kind}
          value={value.declaration}
          disabled={disabled}
          onChange={(declaration) => update({ declaration })}
        />
      )}
      {caseProgram && (
        <Typography.Text type="secondary">{caseUiText("builtinProgramSetPerCase")}</Typography.Text>
      )}
      {value?.type === "program" && !caseProgram && (
        <EvalRuleProgramFields
          kind={kind}
          value={value.program ?? newRuleProgram(kind)}
          disabled={disabled}
          scopeControls={scopeControls}
          onChange={changeProgram}
        />
      )}
      {value?.type === "numeric_range" && (
        <Space direction="vertical">
          <EvalFieldLabel required={!disabled}>
            {t("knowledgeNetwork.eval.foundation.ruleModel.boundaryRequired")}
          </EvalFieldLabel>
          <Space wrap>
            <InputNumber
              aria-label={caseUiText("knowledgeNetwork.eval.caseEditor.minimum")}
              placeholder={caseUiText("minimumInclusive")}
              stringMode
              disabled={disabled}
              value={value.minimum}
              onChange={(minimum) => update({ minimum: minimum ?? undefined })}
            />
            <InputNumber
              aria-label={caseUiText("knowledgeNetwork.eval.caseEditor.maximum")}
              placeholder={caseUiText("maximumInclusive")}
              stringMode
              disabled={disabled}
              value={value.maximum}
              onChange={(maximum) => update({ maximum: maximum ?? undefined })}
            />
          </Space>
        </Space>
      )}
      {(value?.type === "fill_rate" || value?.type === "freshness") && !value.program_input && (
        <Space direction="vertical">
          <EvalFieldLabel required={!disabled}>
            {i18n.t(
              value.type === "fill_rate"
                ? "knowledgeNetwork.eval.objectRuleUi.minimumFillRate"
                : "knowledgeNetwork.eval.objectRuleUi.maximumAge",
            )}
          </EvalFieldLabel>
          <InputNumber
            disabled={disabled}
            min={1}
            max={value.type === "fill_rate" ? 100 : 525600}
            precision={0}
            value={Number(value.type === "fill_rate" ? value.minimum : value.maximum) || null}
            onChange={(threshold) =>
              update(
                value.type === "fill_rate"
                  ? { minimum: threshold?.toString() }
                  : { maximum: threshold?.toString() },
              )
            }
          />
        </Space>
      )}
      {value?.type === "enum" && !value.program_input && (
        <>
          <Select
            aria-label={caseUiText("allowedValueType")}
            value={enumType}
            disabled={disabled}
            options={[
              {
                value: "string",
                label: caseUiText("knowledgeNetwork.eval.caseEditor.valueTypes.string"),
              },
              {
                value: "number",
                label: caseUiText("knowledgeNetwork.eval.caseEditor.valueTypes.number"),
              },
              { value: "boolean", label: caseUiText("boolean") },
            ]}
            onChange={(type) => {
              setEnumType(type);
              update({ values: [] });
              setEnumError("");
            }}
          />
          <EvalFieldLabel required={!disabled}>{caseUiText("allowedValues")}</EvalFieldLabel>
          <Select
            aria-label={caseUiText("allowedValues")}
            aria-required={!disabled}
            mode="tags"
            style={{ width: "100%" }}
            placeholder={caseUiText("enterAnAllowedValueAndPressEnter")}
            disabled={disabled}
            value={value.values?.map(String)}
            onChange={(values) => {
              try {
                update({
                  values: values.map((item) => {
                    if (enumType === "string") return item;
                    const v = parsePrecisionPreservingJSON(item);
                    if (
                      enumType === "boolean"
                        ? typeof v !== "boolean"
                        : !/^[-+0-9.eE]+$/.test(item) || !Number.isFinite(Number(item))
                    )
                      throw Error();
                    return v;
                  }),
                });
                setEnumError("");
              } catch {
                update({ values: [] });
                setEnumError(caseUiText("enterAllowedValuesMatchingTheSelectedType"));
              }
            }}
          />
          {enumError && <Alert type="error" message={enumError} />}
        </>
      )}
      {value?.type === "result_compare" &&
        (disabled ? (
          <JsonTextBlock maxHeight={360} text={JSON.stringify(value.assertions, null, 2)} />
        ) : (
          <EvalCaseCriteria
            value={criteria}
            onChange={changeCriteria}
            predicates={[
              "equals",
              "exists",
              "contains",
              "numeric_range",
              "approx",
              "regex",
              "json_schema",
            ]}
          />
        ))}
    </Space>
  );
}

function EvalDeclarationRuleFields({
  kind,
  value,
  disabled,
  onChange,
}: {
  kind: string;
  value?: DeclarationProgram;
  disabled?: boolean;
  onChange: (value?: DeclarationProgram) => void;
}) {
  const { t } = useEvalTranslation();
  const label = (key: string) => t(`knowledgeNetwork.eval.declaration.${key}`);
  const templates = declarationRuleTemplates(kind);
  const [selection, setSelection] = useState(() =>
    value ? (declarationRuleTemplateId(value, templates) ?? "advanced") : undefined,
  );
  const format = (program?: DeclarationProgram) =>
    program ? formatPrecisionSafeJSON(transformPrecisionSafeJSONRequest(program)) : "";
  const [text, setText] = useState(() => (selection === "advanced" ? format(value) : ""));
  const [invalidJson, setInvalidJson] = useState(false);
  const advanced = selection === "advanced";

  return (
    <Space direction="vertical" style={{ width: "100%" }} size={8}>
      <label>
        <EvalFieldLabel required={!disabled}>{label("template")}</EvalFieldLabel>
        <Select
          aria-label={label("template")}
          aria-required={!disabled}
          style={{ width: "100%" }}
          disabled={disabled}
          placeholder={label("chooseTemplate")}
          value={selection}
          options={[
            ...templates.map(({ id }) => ({ value: id, label: label(`templates.${id}.name`) })),
            { value: "advanced", label: label("advanced") },
          ]}
          onChange={(id) => {
            setSelection(id);
            setInvalidJson(false);
            if (id === "advanced") {
              setText(format(value));
            } else {
              onChange(templates.find((template) => template.id === id)?.program);
            }
          }}
        />
      </label>
      {selection && !advanced && <div>{declarationRuleTemplateDescription(selection)}</div>}
      {advanced && (
        <>
          <EvalFieldLabel required={!disabled}>{label("program")}</EvalFieldLabel>
          <JsonInput
            ariaLabel={label("program")}
            readOnly={disabled}
            height={360}
            value={text}
            onChange={(next) => {
              setText(next);
              try {
                onChange(
                  next.trim()
                    ? (parsePrecisionPreservingJSON(next) as DeclarationProgram)
                    : undefined,
                );
                setInvalidJson(false);
              } catch {
                onChange(undefined);
                setInvalidJson(true);
              }
            }}
          />
          {invalidJson && <Alert type="error" message={label("invalidJson")} />}
        </>
      )}
    </Space>
  );
}
