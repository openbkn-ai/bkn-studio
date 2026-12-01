/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { DeleteOutlined, PlusOutlined, TableOutlined } from "@ant-design/icons";
import { Checkbox, Input, Radio, Select, Tooltip } from "antd";
import type { TextAreaRef } from "antd/es/input/TextArea";
import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import { AppButton } from "@/framework/ui/common/AppButton";

import {
  LOGIC_AGGREGATE_FUNCTIONS,
  LOGIC_ARITHMETIC_OPERATORS,
  LOGIC_DECIMALS,
  LOGIC_FILTER_OPERATORS,
  aggregateTakesNumbers,
  aggregateTakesProperty,
  compileInstanceExpression,
  filterTakesValue,
  isNumericPropertyType,
  logicHopKey,
  logicPropertyLabel,
  matchesOption,
  readInstanceExpression,
  type LogicAggregateFunction,
  type LogicArithmetic,
  type LogicArithmeticOperator,
  type LogicBuilderKind,
  type LogicBuilderSpec,
  type LogicCondition,
  type LogicExpressionMode,
  type LogicFilter,
  type LogicHopOption,
  type LogicPeers,
} from "./logic-builder";
import type { LogicSchemaProperty } from "./useLogicPropertySchema";

import styles from "./LogicPropertyBuilder.module.css";

type LogicPropertyBuilderProps = {
  /** The current object type's properties, which an expression refers to as `n.<name>`. */
  currentProperties: LogicSchemaProperty[];
  hopOptions: LogicHopOption[];
  loading: boolean;
  onChange: (spec: LogicBuilderSpec) => void;
  /** Opens the data of an object type; absent when there is none to read. */
  onViewData?: (objectTypeId: string) => void;
  /** The current object type's keys, which no two instances share. */
  primaryKeys: readonly string[];
  /** The properties of a related object type, empty until they are read. */
  relatedProperties: (objectTypeId: string) => LogicSchemaProperty[];
  /** Relations need a saved object type. */
  relationsAvailable: boolean;
  spec: LogicBuilderSpec;
};

const KINDS: LogicBuilderKind[] = ["aggregate", "lookup", "peers", "expression"];
/** The kinds that follow a relation, which needs a saved object type. */
const RELATION_KINDS = new Set<LogicBuilderKind>(["aggregate", "lookup"]);
const EXPRESSION_MODES: LogicExpressionMode[] = ["arithmetic", "condition", "custom"];
const ARITHMETIC_KEYS: Record<LogicArithmeticOperator, string> = {
  "*": "multiply",
  "+": "add",
  "-": "subtract",
  "/": "divide",
};
/** The right operand's choice of a fixed number; property names cannot start with `_`. */
const NUMBER_OPERAND = "__number__";

/** The objects a statistic reads: the related ones, or the current object type's own. */
type StatisticTarget = {
  aggregate: LogicAggregateFunction;
  filters: LogicFilter[];
  patch: (patch: Partial<Pick<LogicPeers, "aggregate" | "filters" | "property">>) => void;
  properties: LogicSchemaProperty[];
  property?: string;
  /** Whether the object type is known, so its properties can be chosen. */
  ready: boolean;
};

function propertyOptions(properties: readonly LogicSchemaProperty[]) {
  return properties.map((property) => ({
    label: logicPropertyLabel(property),
    value: property.name,
  }));
}

/** The form a logic property is built from: what to compute, over which objects. */
export function LogicPropertyBuilder({
  currentProperties,
  hopOptions,
  loading,
  onChange,
  onViewData,
  primaryKeys,
  relatedProperties,
  relationsAvailable,
  spec,
}: LogicPropertyBuilderProps) {
  const { t } = useTranslation();
  const expressionRef = useRef<TextAreaRef>(null);
  // Two radio groups: each needs its own name, or checking one clears the other.
  const groupId = useId();
  const key = (name: string) => `knowledgeNetwork.objectTypeLogicBuilder.${name}`;

  const related = spec.hop ? relatedProperties(spec.hop.objectTypeId) : [];
  const relatedOptions = propertyOptions(related);

  const hopSelectOptions = hopOptions.map((option) => ({
    label: t(key(option.hop.direction === "out" ? "hopOut" : "hopIn"), {
      objectType: option.objectTypeName,
      relation: option.relationName,
    }),
    value: option.key,
  }));

  const update = (patch: Partial<LogicBuilderSpec>) => onChange({ ...spec, ...patch });
  const updatePeers = (patch: Partial<LogicPeers>) =>
    update({ peers: { ...spec.peers, ...patch } });

  const relatedTarget: StatisticTarget = {
    aggregate: spec.aggregate,
    filters: spec.filters,
    patch: update,
    properties: related,
    property: spec.property,
    ready: Boolean(spec.hop),
  };
  const peersTarget: StatisticTarget = {
    ...spec.peers,
    patch: updatePeers,
    properties: currentProperties,
    ready: true,
  };

  const currentOptions = propertyOptions(currentProperties);
  // A key is never shared by two instances, so it groups nothing.
  const groupOptions = propertyOptions(
    currentProperties.filter((property) => !primaryKeys.includes(property.name)),
  );
  const numericOptions = currentProperties
    .filter((property) => isNumericPropertyType(property.type))
    .map((property) => ({ label: logicPropertyLabel(property), value: property.name }));
  const currentTypes = Object.fromEntries(
    currentProperties.map((property) => [property.name, property.type ?? ""]),
  );
  const updateArithmetic = (patch: Partial<LogicArithmetic>) =>
    update({ arithmetic: { ...spec.arithmetic, ...patch } });
  const updateCondition = (patch: Partial<LogicCondition>) =>
    update({ condition: { ...spec.condition, ...patch } });
  const updateWhen = (patch: Partial<LogicFilter>) =>
    updateCondition({ when: { ...spec.condition.when, ...patch } });

  const switchExpressionMode = (mode: LogicExpressionMode) => {
    if (mode === "custom") {
      // What the form built carries over, to be edited further.
      const built = compileInstanceExpression(spec, currentTypes);
      update({ expression: built ?? spec.expression, expressionMode: mode });
      return;
    }
    // A written expression in this mode's shape fills the mode's fields.
    const read = spec.expressionMode === "custom" ? readInstanceExpression(spec.expression) : null;
    update(read?.expressionMode === mode ? read : { expressionMode: mode });
  };

  const insertProperty = (name: string) => {
    const reference = `n.${/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `\`${name}\``}`;
    const element = expressionRef.current?.resizableTextArea?.textArea;
    const text = spec.expression;
    const start = element?.selectionStart ?? text.length;
    const end = element?.selectionEnd ?? text.length;
    update({ expression: `${text.slice(0, start)}${reference}${text.slice(end)}` });
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(start + reference.length, start + reference.length);
    });
  };

  const hopField = (
    <div className={styles.row}>
      <span className={styles.label}>{t(key("hop"))}</span>
      <div className={styles.inline}>
        <Select
          aria-label={t(key("hop"))}
          className={styles.wide}
          filterOption={matchesOption}
          loading={loading}
          notFoundContent={loading ? undefined : t(key("hopEmpty"))}
          onChange={(value: string) => {
            const option = hopOptions.find((item) => item.key === value);
            // Another object type has other properties: what was picked from the old one goes.
            update({ filters: [], hop: option?.hop, orderBy: undefined, property: undefined });
          }}
          options={hopSelectOptions}
          placeholder={t(key("hopPlaceholder"))}
          showSearch
          value={spec.hop ? logicHopKey(spec.hop) : undefined}
        />
        {onViewData && spec.hop ? (
          <AppButton
            icon={<TableOutlined />}
            onClick={() => onViewData(spec.hop!.objectTypeId)}
            size="small"
            type="link"
          >
            {t("knowledgeNetwork.objectTypeLogicData.view")}
          </AppButton>
        ) : null}
      </div>
    </div>
  );

  const filtersField = (target: StatisticTarget) => {
    const options = propertyOptions(target.properties);
    const types: Record<string, string | undefined> = Object.fromEntries(
      target.properties.map((property) => [property.name, property.type]),
    );
    const updateFilter = (index: number, patch: Partial<LogicFilter>) =>
      target.patch({
        filters: target.filters.map((filter, at) =>
          at === index ? { ...filter, ...patch } : filter,
        ),
      });
    return (
      <div className={styles.row}>
        <span className={styles.label}>{t(key("filters"))}</span>
        <div className={styles.filters}>
          {target.filters.map((filter, index) => (
            <div className={styles.filter} key={index}>
              <Select
                aria-label={t(key("filterProperty"))}
                className={styles.filterProperty}
                filterOption={matchesOption}
                onChange={(property: string) =>
                  // How the old value was written says nothing of the new property.
                  updateFilter(index, { literal: undefined, property })
                }
                options={options}
                placeholder={t(key("propertyPlaceholder"))}
                showSearch
                value={filter.property}
              />
              <Select
                aria-label={t(key("filterOperator"))}
                className={styles.filterOperator}
                onChange={(operator: LogicFilter["operator"]) =>
                  updateFilter(index, {
                    operator,
                    ...(filterTakesValue(operator) ? {} : { value: undefined }),
                  })
                }
                options={LOGIC_FILTER_OPERATORS.map((operator) => ({
                  label: t(key(`operator.${operator}`)),
                  value: operator,
                }))}
                value={filter.operator}
              />
              {filterTakesValue(filter.operator) ? (
                <Input
                  aria-label={t(key("filterValue"))}
                  className={styles.filterValue}
                  onChange={(event) => updateFilter(index, { value: event.target.value })}
                  placeholder={
                    filter.property && isNumericPropertyType(types[filter.property])
                      ? t(key("filterValueNumber"))
                      : t(key("filterValuePlaceholder"))
                  }
                  value={filter.value ?? ""}
                />
              ) : (
                <span className={styles.filterValue} />
              )}
              <AppButton
                aria-label={t(key("filterRemove"))}
                icon={<DeleteOutlined />}
                onClick={() =>
                  target.patch({ filters: target.filters.filter((_, at) => at !== index) })
                }
                type="text"
              />
            </div>
          ))}
          <div>
            <AppButton
              disabled={!target.ready}
              icon={<PlusOutlined />}
              onClick={() => target.patch({ filters: [...target.filters, { operator: "eq" }] })}
              size="small"
              type="link"
            >
              {t(key("filterAdd"))}
            </AppButton>
            {target.filters.length > 1 ? (
              <span className={styles.hint}>{t(key("filtersAll"))}</span>
            ) : null}
          </div>
        </div>
      </div>
    );
  };

  const aggregateField = (target: StatisticTarget) => {
    const types: Record<string, string | undefined> = Object.fromEntries(
      target.properties.map((property) => [property.name, property.type]),
    );
    const options = aggregateTakesNumbers(target.aggregate)
      ? propertyOptions(
          target.properties.filter((property) => isNumericPropertyType(property.type)),
        )
      : propertyOptions(target.properties);
    return (
      <div className={styles.row}>
        <span className={styles.label}>{t(key("aggregate"))}</span>
        <div className={styles.inline}>
          <Select
            aria-label={t(key("aggregate"))}
            className={styles.aggregate}
            onChange={(aggregate: LogicAggregateFunction) => {
              const keep =
                aggregateTakesProperty(aggregate) &&
                (!aggregateTakesNumbers(aggregate) ||
                  isNumericPropertyType(types[target.property ?? ""]));
              target.patch({ aggregate, property: keep ? target.property : undefined });
            }}
            options={LOGIC_AGGREGATE_FUNCTIONS.map((fn) => ({
              label: t(key(`aggregates.${fn}`)),
              value: fn,
            }))}
            value={target.aggregate}
          />
          {aggregateTakesProperty(target.aggregate) ? (
            <Select
              aria-label={t(key("property"))}
              className={styles.wide}
              disabled={!target.ready}
              filterOption={matchesOption}
              notFoundContent={
                aggregateTakesNumbers(target.aggregate) ? t(key("noNumericProperty")) : undefined
              }
              onChange={(property: string) => target.patch({ property })}
              options={options}
              placeholder={t(key("propertyPlaceholder"))}
              showSearch
              value={target.property}
            />
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <div className={styles.builder}>
      <div className={styles.row}>
        <span className={styles.label}>{t(key("kind"))}</span>
        <Radio.Group
          aria-label={t(key("kind"))}
          name={`${groupId}-kind`}
          onChange={(event) => update({ kind: event.target.value as LogicBuilderKind })}
          optionType="button"
          value={spec.kind}
        >
          {KINDS.map((kind) => {
            const disabled = RELATION_KINDS.has(kind) && !relationsAvailable;
            const button = (
              <Radio.Button disabled={disabled} key={kind} value={kind}>
                {t(key(`kinds.${kind}`))}
              </Radio.Button>
            );
            return disabled ? (
              <Tooltip key={kind} title={t(key("relationsUnavailable"))}>
                {button}
              </Tooltip>
            ) : (
              button
            );
          })}
        </Radio.Group>
      </div>
      <p className={styles.kindHint}>{t(key(`kindHints.${spec.kind}`))}</p>

      {spec.kind === "aggregate" ? (
        <>
          {hopField}
          {aggregateField(relatedTarget)}
          {filtersField(relatedTarget)}
        </>
      ) : null}

      {spec.kind === "peers" ? (
        <>
          <div className={styles.row}>
            <span className={styles.label}>{t(key("peerKeys"))}</span>
            <div className={styles.expression}>
              <div className={styles.inline}>
                <Select
                  allowClear
                  aria-label={t(key("peerKeys"))}
                  className={styles.wide}
                  filterOption={matchesOption}
                  mode="multiple"
                  onChange={(keys: string[]) => updatePeers({ keys })}
                  options={groupOptions}
                  placeholder={t(key("peerKeysPlaceholder"))}
                  showSearch
                  value={spec.peers.keys}
                />
                <Checkbox
                  checked={spec.peers.excludeSelf}
                  className={styles.exclude}
                  onChange={(event) => updatePeers({ excludeSelf: event.target.checked })}
                >
                  {t(key("excludeSelf"))}
                </Checkbox>
              </div>
              <span className={styles.modeHint}>
                {t(key(spec.peers.keys.length > 0 ? "peerKeysHint" : "peersAll"))}
              </span>
            </div>
          </div>
          {aggregateField(peersTarget)}
          {filtersField(peersTarget)}
        </>
      ) : null}

      {spec.kind === "lookup" ? (
        <>
          {hopField}
          <div className={styles.row}>
            <span className={styles.label}>{t(key("property"))}</span>
            <Select
              aria-label={t(key("property"))}
              className={styles.wide}
              disabled={!spec.hop}
              filterOption={matchesOption}
              onChange={(property: string) => update({ property })}
              options={relatedOptions}
              placeholder={t(key("propertyPlaceholder"))}
              showSearch
              value={spec.property}
            />
          </div>
          <div className={styles.row}>
            <span className={styles.label}>{t(key("pick"))}</span>
            <div className={styles.inline}>
              <Select
                allowClear
                aria-label={t(key("orderBy"))}
                className={styles.wide}
                disabled={!spec.hop}
                filterOption={matchesOption}
                onChange={(orderBy?: string) => update({ orderBy })}
                options={relatedOptions}
                placeholder={t(key("orderByPlaceholder"))}
                showSearch
                value={spec.orderBy}
              />
              <Select
                aria-label={t(key("order"))}
                className={styles.order}
                disabled={!spec.orderBy}
                onChange={(order: LogicBuilderSpec["order"]) => update({ order })}
                options={[
                  { label: t(key("orderDesc")), value: "desc" },
                  { label: t(key("orderAsc")), value: "asc" },
                ]}
                value={spec.order}
              />
            </div>
          </div>
          {filtersField(relatedTarget)}
        </>
      ) : null}

      {spec.kind === "expression" ? (
        <>
          <div className={styles.row}>
            <span className={styles.label}>{t(key("expression"))}</span>
            <div className={styles.expression}>
              <Radio.Group
                aria-label={t(key("expression"))}
                name={`${groupId}-expression`}
                onChange={(event) =>
                  switchExpressionMode(event.target.value as LogicExpressionMode)
                }
                optionType="button"
                size="small"
                value={spec.expressionMode}
              >
                {EXPRESSION_MODES.map((mode) => (
                  <Radio.Button key={mode} value={mode}>
                    {t(key(`expressionModes.${mode}`))}
                  </Radio.Button>
                ))}
              </Radio.Group>
              <span className={styles.modeHint}>
                {t(key(`expressionModeHints.${spec.expressionMode}`))}
              </span>
            </div>
          </div>

          {spec.expressionMode === "arithmetic" ? (
            <>
              <div className={styles.row}>
                <span className={styles.label}>{t(key("arithmetic"))}</span>
                <div className={styles.inline}>
                  <Select
                    aria-label={t(key("arithmeticLeft"))}
                    className={styles.wide}
                    filterOption={matchesOption}
                    notFoundContent={t(key("noNumericProperty"))}
                    onChange={(left: string) => updateArithmetic({ left })}
                    options={numericOptions}
                    placeholder={t(key("propertyPlaceholder"))}
                    showSearch
                    value={spec.arithmetic.left}
                  />
                  <Select
                    aria-label={t(key("arithmeticOperator"))}
                    className={styles.arithmeticOperator}
                    onChange={(operator: LogicArithmeticOperator) => updateArithmetic({ operator })}
                    options={LOGIC_ARITHMETIC_OPERATORS.map((operator) => ({
                      label: t(key(`arithmeticOperators.${ARITHMETIC_KEYS[operator]}`)),
                      value: operator,
                    }))}
                    value={spec.arithmetic.operator}
                  />
                  <Select
                    aria-label={t(key("arithmeticRight"))}
                    className={styles.wide}
                    filterOption={matchesOption}
                    onChange={(value: string) =>
                      updateArithmetic(
                        value === NUMBER_OPERAND
                          ? { right: "", rightIsNumber: true }
                          : { right: value, rightIsNumber: false },
                      )
                    }
                    options={[
                      ...numericOptions,
                      { label: t(key("arithmeticNumberOption")), value: NUMBER_OPERAND },
                    ]}
                    placeholder={t(key("arithmeticRightPlaceholder"))}
                    showSearch
                    value={spec.arithmetic.rightIsNumber ? NUMBER_OPERAND : spec.arithmetic.right}
                  />
                  {spec.arithmetic.rightIsNumber ? (
                    <Input
                      aria-label={t(key("arithmeticNumber"))}
                      className={styles.number}
                      onChange={(event) => updateArithmetic({ right: event.target.value })}
                      placeholder={t(key("filterValueNumber"))}
                      value={spec.arithmetic.right ?? ""}
                    />
                  ) : null}
                </div>
              </div>
              <div className={styles.row}>
                <span className={styles.label}>{t(key("decimals"))}</span>
                <Select
                  aria-label={t(key("decimals"))}
                  className={styles.decimals}
                  onChange={(value: number | "none") =>
                    updateArithmetic({ decimals: value === "none" ? undefined : value })
                  }
                  options={[
                    { label: t(key("decimalsNone")), value: "none" },
                    ...LOGIC_DECIMALS.map((decimals) => ({
                      label:
                        decimals === 0
                          ? t(key("decimalsZero"))
                          : t(key("decimalsCount"), { decimals }),
                      value: decimals,
                    })),
                  ]}
                  value={spec.arithmetic.decimals ?? "none"}
                />
              </div>
            </>
          ) : null}

          {spec.expressionMode === "condition" ? (
            <>
              <div className={styles.row}>
                <span className={styles.label}>{t(key("conditionIf"))}</span>
                <div className={styles.condition}>
                  <Select
                    aria-label={t(key("conditionProperty"))}
                    className={styles.filterProperty}
                    filterOption={matchesOption}
                    onChange={(property: string) => updateWhen({ literal: undefined, property })}
                    options={currentOptions}
                    placeholder={t(key("propertyPlaceholder"))}
                    showSearch
                    value={spec.condition.when.property}
                  />
                  <Select
                    aria-label={t(key("conditionOperator"))}
                    className={styles.filterOperator}
                    onChange={(operator: LogicFilter["operator"]) =>
                      updateWhen({
                        operator,
                        ...(filterTakesValue(operator) ? {} : { value: undefined }),
                      })
                    }
                    options={LOGIC_FILTER_OPERATORS.map((operator) => ({
                      label: t(key(`operator.${operator}`)),
                      value: operator,
                    }))}
                    value={spec.condition.when.operator}
                  />
                  {filterTakesValue(spec.condition.when.operator) ? (
                    <Input
                      aria-label={t(key("conditionValue"))}
                      className={styles.filterValue}
                      onChange={(event) => updateWhen({ value: event.target.value })}
                      placeholder={
                        spec.condition.when.property &&
                        isNumericPropertyType(currentTypes[spec.condition.when.property])
                          ? t(key("filterValueNumber"))
                          : t(key("filterValuePlaceholder"))
                      }
                      value={spec.condition.when.value ?? ""}
                    />
                  ) : (
                    <span className={styles.filterValue} />
                  )}
                </div>
              </div>
              <div className={styles.row}>
                <span className={styles.label}>{t(key("conditionThen"))}</span>
                <Input
                  aria-label={t(key("conditionThen"))}
                  onChange={(event) => updateCondition({ then: event.target.value })}
                  placeholder={t(key("thenPlaceholder"))}
                  value={spec.condition.then}
                />
              </div>
              <div className={styles.row}>
                <span className={styles.label}>{t(key("conditionElse"))}</span>
                <Input
                  aria-label={t(key("conditionElse"))}
                  onChange={(event) => updateCondition({ otherwise: event.target.value })}
                  placeholder={t(key("elsePlaceholder"))}
                  value={spec.condition.otherwise}
                />
              </div>
            </>
          ) : null}

          {spec.expressionMode === "custom" ? (
            <div className={styles.row}>
              <span className={styles.label} />
              <div className={styles.expression}>
                <Input.TextArea
                  aria-label={t(key("expressionText"))}
                  autoSize={{ maxRows: 6, minRows: 2 }}
                  className={styles.code}
                  onChange={(event) => update({ expression: event.target.value })}
                  placeholder={t(key("expressionPlaceholder"))}
                  ref={expressionRef}
                  value={spec.expression}
                />
                <div className={styles.inline}>
                  <Select
                    aria-label={t(key("insertProperty"))}
                    className={styles.insert}
                    filterOption={matchesOption}
                    onChange={(name: string) => insertProperty(name)}
                    options={currentOptions}
                    placeholder={t(key("insertProperty"))}
                    showSearch
                    value={null}
                  />
                  <span className={styles.hint}>{t(key("expressionHint"))}</span>
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
