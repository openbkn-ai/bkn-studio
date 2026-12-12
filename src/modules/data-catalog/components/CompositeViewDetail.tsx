/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";

import { compositeSources } from "../lib/composite-view";
import { parseFilterTree } from "../lib/filter-tree";
import type {
  CompositeViewDefinition,
  ResourceSchemaField,
  ViewSourceResource,
} from "../types/data-catalog";
import { FilterTreeEditor } from "./FilterTreeEditor";
import styles from "./CompositeViewDetail.module.css";
import detailStyles from "./ResourceDetailPanel.module.css";

function FixedFilter({
  label,
  condition,
  fields,
}: {
  label: string;
  condition: unknown;
  fields: ResourceSchemaField[];
}) {
  const filter = parseFilterTree(condition);
  if (!filter.children.length) return null;

  return (
    <details className={styles.fixedFilter}>
      <summary>{label}</summary>
      <FilterTreeEditor readOnly fields={fields} value={filter} />
    </details>
  );
}

export function CompositeViewDetail({
  definition,
  sourceResources,
  schema,
  renderSource,
}: {
  definition: CompositeViewDefinition;
  sourceResources: ViewSourceResource[];
  schema: ResourceSchemaField[];
  renderSource: (source: ViewSourceResource) => ReactNode;
}) {
  const { t } = useTranslation();
  const id = useId();
  const join = "on" in definition;
  const mappingId = id + "-mapping";
  const keysId = id + "-keys";
  const inputs = compositeSources(definition).map((source, index) => {
    const reference = sourceResources.find(({ id }) => id === source.resource_id) ?? {
      id: source.resource_id,
    };
    const label = join
      ? t(
          index === 0
            ? "dataCatalog.viewEditor.composite.left"
            : "dataCatalog.viewEditor.composite.right",
        )
      : t("dataCatalog.viewEditor.composite.input", { number: index + 1 });
    return { source, reference, label };
  });
  const mappings = join
    ? inputs.flatMap(({ source, label }) =>
        (source.columns ?? []).map((column) => ({
          key: `${source.id}/${column.output_field}`,
          name: column.output_field,
          cells: [label, column.source_field],
        })),
      )
    : (inputs[0]?.source.columns ?? []).map((column, index) => ({
        key: column.output_field,
        name: column.output_field,
        cells: inputs.map(({ source }) => source.columns?.[index]?.source_field ?? "–"),
      }));
  const headings = join
    ? [
        { key: "origin", label: t("dataCatalog.viewEditor.composite.outputOrigin") },
        { key: "field", label: t("dataCatalog.viewEditor.sourceField") },
      ]
    : inputs.map(({ source, label }) => ({ key: source.id, label }));

  return (
    <section aria-labelledby={id} className={`${detailStyles.sectionCard} ${styles.definition}`}>
      <h3 id={id} className={detailStyles.sectionTitle}>
        {t("dataCatalog.viewEditor.composite.definition")}
      </h3>

      <ul
        className={styles.sources}
        role="list"
        aria-label={t("dataCatalog.resource.viewDataSources")}
      >
        {inputs.map(({ source, reference, label }) => (
          <li key={source.id} className={`${detailStyles.viewSource} ${styles.source}`}>
            <h4>{label}</h4>
            {renderSource(reference)}
            {source.filter_condition != null && (
              <FixedFilter
                label={t("dataCatalog.viewEditor.composite.sourceFilter")}
                condition={source.filter_condition}
                fields={(source.columns ?? []).flatMap(({ source_field, output_field }) => {
                  const field = schema.find(({ name }) => name === output_field);
                  return field ? [{ name: source_field, type: field.type }] : [];
                })}
              />
            )}
          </li>
        ))}
      </ul>
      <div className={styles.operation}>
        <span aria-hidden="true" className={styles.flowArrow}>
          ↓
        </span>
        <span className={styles.operationName}>
          {definition.type.toUpperCase().replace("_", " ")}
        </span>
      </div>

      {join && definition.on.length > 0 && (
        <div className={styles.tableScroll} role="region" tabIndex={0} aria-labelledby={keysId}>
          <table className={styles.table}>
            <caption id={keysId}>{t("dataCatalog.viewEditor.composite.joinKeys")}</caption>
            <thead>
              <tr>
                <th scope="col">{inputs[0].label}</th>
                <th scope="col">{t("dataCatalog.filter.operator")}</th>
                <th scope="col">{inputs[1].label}</th>
              </tr>
            </thead>
            <tbody>
              {definition.on.map(({ left_field, right_field }, index) => (
                <tr key={index}>
                  <th scope="row">
                    <code>{left_field}</code>
                  </th>
                  <td>=</td>
                  <td>
                    <code>{right_field}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {mappings.length > 0 && (
        <div className={styles.tableScroll} role="region" tabIndex={0} aria-labelledby={mappingId}>
          <table className={styles.table}>
            <caption id={mappingId}>{t("dataCatalog.viewEditor.composite.outputMappings")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("dataCatalog.viewEditor.outputName")}</th>
                {headings.map(({ key, label }) => (
                  <th scope="col" key={key}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {mappings.map(({ key, name, cells }) => (
                <tr key={key}>
                  <th scope="row">
                    <code>{name}</code>
                  </th>
                  {cells.map((value, index) => (
                    <td key={headings[index].key}>
                      {join && index === 0 ? value : <code>{value}</code>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <FixedFilter
        label={t("dataCatalog.viewEditor.composite.resultFilter")}
        condition={definition.filter_condition}
        fields={schema}
      />
    </section>
  );
}
