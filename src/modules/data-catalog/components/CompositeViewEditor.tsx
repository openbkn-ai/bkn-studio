/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Alert, Radio, Select } from "antd";
import {
  type ComponentProps,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useAppServices } from "@/framework/context/use-app-services";
import {
  isRequestForbidden,
  isRequestNotFound,
  type RequestErrorDetails,
} from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import {
  compositeOutputFields,
  compositeSources,
  isJoin,
  newCompositeId,
  newCompositeInput,
  prepareCompositeDefinition,
  unionSourceField,
  type CompositeDraft,
  type CompositeDraftInput,
} from "../lib/composite-view";
import { emptyFilterGroup } from "../lib/filter-tree";
import { isQueryableTable, isQueryableViewSourceField } from "../lib/view-query-source";
import { getCatalogResource } from "../services/resource.service";
import type {
  CatalogResource,
  CompositeSource,
  CompositeViewDefinition,
  ResourceSchemaField,
  ViewSourceResource,
} from "../types/data-catalog";
import { FilterTreeEditor } from "./FilterTreeEditor";
import { SqlQueryOutputFields } from "./SqlQueryOutputFields";
import { CompositeSourceFields } from "./CompositeSourceFields";
import { SourceSelect } from "./SqlQuerySourcePicker";
import styles from "./CompositeViewEditor.module.css";

const OPERATIONS = ["inner_join", "left_join", "union", "union_all"] as const;
type SourceDetails = CatalogResource | "forbidden" | "loadFailed" | null;

function reorder<T>(items: T[], index: number, offset: number) {
  const next = [...items];
  const [item] = next.splice(index, 1);
  next.splice(index + offset, 0, item);
  return next;
}

function FieldSelect({
  label,
  fields,
  value,
  onChange,
}: {
  label: string;
  fields: ResourceSchemaField[];
  value: string;
  onChange: (value: string) => void;
}) {
  const selectableFields = fields.filter(isQueryableViewSourceField);
  return (
    <Select
      aria-label={label}
      className={styles.fieldSelect}
      disabled={!selectableFields.length}
      optionFilterProp="label"
      options={selectableFields.map(({ name, displayName, type }) => ({
        value: name,
        label:
          displayName && displayName !== name
            ? `${displayName} (${name}, ${type})`
            : `${name} (${type})`,
      }))}
      onChange={onChange}
      showSearch
      value={value || undefined}
    />
  );
}

export function CompositeViewEditor({
  catalogId,
  draft,
  savedDefinition,
  savedSchema,
  savedSources,
  outputMetadata,
  previewLoading,
  previewError,
  previewStale,
  onChange,
  onPreview,
}: {
  catalogId: string;
  draft: CompositeDraft;
  savedDefinition?: CompositeViewDefinition;
  savedSchema?: ResourceSchemaField[];
  savedSources?: ViewSourceResource[];
  outputMetadata: Pick<
    ComponentProps<typeof SqlQueryOutputFields>,
    "fields" | "previewSchema" | "duplicateDisplayNames" | "onChange"
  >;
  previewLoading?: boolean;
  previewError?: RequestErrorDetails & { nodeId?: string };
  previewStale?: boolean;
  onChange: (value: CompositeDraft) => void;
  onPreview: (definition: CompositeViewDefinition) => void;
}) {
  const { t } = useTranslation();
  const { modal } = useAppServices();
  const titleId = useId();
  const [sources, setSources] = useState<Map<string, SourceDetails>>(new Map());
  const sourceRequests = useRef(new Map<string, symbol>());
  const [validation, setValidation] = useState<{ error: string; node?: string }>();
  const sourceIds = JSON.stringify(
    [...new Set(draft.inputs.map((input) => input.resourceId).filter(Boolean))].sort(),
  );
  const joining = isJoin(draft.type);
  const loadSource = useCallback(async (id: string) => {
    const request = Symbol();
    sourceRequests.current.set(id, request);
    let detail: SourceDetails;
    try {
      detail = await getCatalogResource(id);
    } catch (cause) {
      detail = isRequestForbidden(cause)
        ? "forbidden"
        : isRequestNotFound(cause)
          ? null
          : "loadFailed";
    }
    if (sourceRequests.current.get(id) !== request) return;
    sourceRequests.current.delete(id);
    setSources((current) => new Map(current).set(id, detail));
  }, []);
  useEffect(() => {
    const requests = sourceRequests.current;
    const ids = JSON.parse(sourceIds) as string[];
    for (const id of ids) void loadSource(id);
    return () => {
      requests.clear();
    };
  }, [catalogId, loadSource, sourceIds]);

  const fieldsByInput = useMemo(() => {
    const result = new Map<string, ResourceSchemaField[]>();
    for (const input of draft.inputs) {
      const resource = sources.get(input.resourceId);
      if (resource && typeof resource !== "string" && isQueryableTable(resource, catalogId)) {
        result.set(input.id, resource.schema);
      }
    }
    return result;
  }, [catalogId, draft.inputs, sources]);
  const sourcesWithoutDetails = new Map<string, CompositeSource>();
  if (savedDefinition) {
    for (const savedSource of compositeSources(savedDefinition)) {
      if (
        sources.get(savedSource.resource_id) === "forbidden" &&
        draft.inputs.some(
          ({ id, resourceId }) => id === savedSource.id && resourceId === savedSource.resource_id,
        )
      ) {
        sourcesWithoutDetails.set(savedSource.id, savedSource);
      }
    }
  }
  const preserved = sourcesWithoutDetails.size
    ? {
        sources: sourcesWithoutDetails,
        resultFilter: savedDefinition?.filter_condition,
        schema: savedSchema,
      }
    : undefined;
  const sourcesLoading = draft.inputs.some(
    ({ resourceId }) => resourceId && !sources.has(resourceId),
  );
  const resultFilterFields = compositeOutputFields(draft, fieldsByInput, preserved);
  const columnType = (inputId: string, name: string) =>
    fieldsByInput.get(inputId)?.find((field) => field.name === name)?.type;
  const label = (index: number) =>
    joining
      ? t(
          index === 0
            ? "dataCatalog.viewEditor.composite.left"
            : "dataCatalog.viewEditor.composite.right",
        )
      : t("dataCatalog.viewEditor.composite.input", { number: index + 1 });
  const joinOutputColumns = joining
    ? draft.inputs.flatMap((input, index) => {
        const resource = sources.get(input.resourceId);
        const name =
          (resource && typeof resource !== "string" ? resource.name : undefined) ??
          savedSources?.find(({ id }) => id === input.resourceId)?.name;
        const origin = name ? `${label(index)} · ${name}` : label(index);
        return input.columns.map((column) => ({
          id: column.id,
          name: column.outputField,
          type: columnType(input.id, column.sourceField),
          origin,
          inputId: input.id,
        }));
      })
    : [];
  const update = (next: CompositeDraft) => {
    setValidation(undefined);
    onChange(next);
  };
  const changeInput = (next: CompositeDraftInput) =>
    update({
      ...draft,
      inputs: draft.inputs.map((input) => (input.id === next.id ? next : input)),
    });
  const retrySource = (id: string) => {
    if (sourceRequests.current.has(id)) return;
    setSources((current) => {
      const next = new Map(current);
      next.delete(id);
      return next;
    });
    setValidation(undefined);
    void loadSource(id);
  };
  const selectSource = (input: CompositeDraftInput, nextId: string) => {
    if (input.resourceId === nextId) {
      const detail = sources.get(nextId);
      if (detail === "loadFailed" || detail === null) retrySource(nextId);
      return;
    }
    const joinSide = input.id === draft.inputs[0].id ? "left_field" : "right_field";
    const apply = () =>
      update({
        ...draft,
        inputs: draft.inputs.map((current) =>
          current.id === input.id
            ? { ...current, resourceId: nextId, columns: [], filter: emptyFilterGroup() }
            : current,
        ),
        on: draft.on.map((key) => ({ ...key, [joinSide]: "" })),
        unionColumns: draft.unionColumns.map((column) => ({
          ...column,
          fields: { ...column.fields, [input.id]: "" },
        })),
      });
    if (
      (joining
        ? input.columns.length || draft.on.some((key) => key[joinSide])
        : draft.unionColumns.some((column) => unionSourceField(column, input.id))) ||
      input.filter.children.length
    ) {
      void modal.confirm({
        title: t("dataCatalog.viewEditor.sourceChangeTitle"),
        content: t("dataCatalog.viewEditor.composite.changeSourceHint"),
        onOk: apply,
      });
    } else apply();
  };
  const changeType = (type: CompositeDraft["type"]) => {
    if (joining === isJoin(type)) {
      update({ ...draft, type });
      return;
    }
    const inputs = (isJoin(type) ? draft.inputs.slice(0, 2) : draft.inputs).map((input) => ({
      ...input,
      columns: [],
    }));
    const apply = () =>
      update({
        ...draft,
        type,
        inputs,
        on: isJoin(type) ? [{ id: newCompositeId(), left_field: "", right_field: "" }] : [],
        unionColumns: [],
        filter: emptyFilterGroup(),
      });
    const hasMappings = joining
      ? draft.inputs.some((input) => input.columns.length > 0) ||
        draft.on.some(({ left_field, right_field }) => left_field || right_field)
      : draft.unionColumns.length > 0 ||
        draft.inputs
          .slice(2)
          .some(({ resourceId, filter }) => resourceId || filter.children.length);
    if (hasMappings || draft.filter.children.length) {
      void modal.confirm({
        title: t("dataCatalog.viewEditor.composite.changeTypeTitle"),
        content: t("dataCatalog.viewEditor.composite.changeTypeHint"),
        onOk: apply,
      });
    } else apply();
  };
  const submitPreview = () => {
    const result = prepareCompositeDefinition(draft, fieldsByInput, preserved);
    if ("error" in result) {
      setValidation(result);
      return;
    }
    setValidation(undefined);
    onPreview(result.definition);
  };

  const previewErrorAlert = previewError && (
    <Alert
      type="error"
      showIcon
      message={previewError.description}
      description={
        previewError.details !== previewError.description ? previewError.details : undefined
      }
    />
  );
  return (
    <section aria-labelledby={titleId} className={styles.editor}>
      <h2 id={titleId}>{t("dataCatalog.viewEditor.composite.operation")}</h2>
      <Radio.Group
        aria-labelledby={titleId}
        options={OPERATIONS.map((value) => ({
          label: value.toUpperCase().replace("_", " "),
          value,
        }))}
        value={draft.type}
        onChange={(event) => changeType(event.target.value as CompositeDraft["type"])}
      />
      <div className={joining ? `${styles.sources} ${styles.joinSources}` : styles.sources}>
        {draft.inputs.map((input, index) => {
          const fields = fieldsByInput.get(input.id) ?? [];
          const detail = sources.get(input.resourceId);
          const resource = typeof detail === "string" ? null : detail;
          const preservedSource = sourcesWithoutDetails.has(input.id);
          const sourceOutsideCatalog = resource != null && resource.catalogId !== catalogId;
          const sourceAvailable = fieldsByInput.has(input.id);
          const name =
            resource?.name ?? savedSources?.find(({ id }) => id === input.resourceId)?.name;
          return (
            <fieldset className={styles.source} key={input.id}>
              <legend>{label(index)}</legend>
              <SourceSelect
                catalogId={catalogId}
                label={t("dataCatalog.viewEditor.composite.chooseTable", { source: label(index) })}
                selected={
                  sourceAvailable || preservedSource
                    ? { value: input.resourceId, label: name || input.resourceId }
                    : undefined
                }
                onSelect={({ value }) => selectSource(input, value)}
              />
              {input.resourceId && sources.has(input.resourceId) && !sourceAvailable && (
                <Alert
                  type="warning"
                  showIcon
                  message={t(
                    detail === "loadFailed"
                      ? "dataCatalog.viewEditor.composite.sourceDetailsLoadFailed"
                      : sourceOutsideCatalog
                        ? "dataCatalog.viewEditor.composite.sourceOutsideCatalog"
                        : preservedSource
                          ? "dataCatalog.viewEditor.composite.sourceDetailsForbidden"
                          : "dataCatalog.viewEditor.sourceBlocked",
                  )}
                  action={
                    detail === "loadFailed" ? (
                      <AppButton
                        htmlType="button"
                        size="small"
                        onClick={() => retrySource(input.resourceId)}
                      >
                        {t("common.retry")}
                      </AppButton>
                    ) : undefined
                  }
                />
              )}
              <CompositeSourceFields
                key={input.resourceId}
                label={label(index)}
                fields={fields}
                rows={
                  joining
                    ? input.columns.map((column) => ({
                        id: column.id,
                        outputName: column.outputField,
                        fieldName: column.sourceField,
                        required:
                          validation?.node === input.id && validation.error === "invalidColumns",
                      }))
                    : draft.unionColumns.map((column) => ({
                        id: column.id,
                        outputName: column.outputField,
                        fieldName: unionSourceField(column, input.id),
                        expectedType: columnType(
                          draft.inputs[0].id,
                          unionSourceField(column, draft.inputs[0].id),
                        ),
                        required: validation?.error === "invalidColumns" && sourceAvailable,
                      }))
                }
                onAdd={(fieldName) => {
                  if (joining) {
                    changeInput({
                      ...input,
                      columns: [
                        ...input.columns,
                        { id: newCompositeId(), sourceField: fieldName, outputField: fieldName },
                      ],
                    });
                    return;
                  }
                  const position = draft.unionColumns.findIndex(
                    (column) => !unionSourceField(column, input.id),
                  );
                  if (position === -1) {
                    update({
                      ...draft,
                      unionColumns: [
                        ...draft.unionColumns,
                        {
                          id: newCompositeId(),
                          outputField: fieldName,
                          fields: { [input.id]: fieldName },
                        },
                      ],
                    });
                    return;
                  }
                  update({
                    ...draft,
                    unionColumns: draft.unionColumns.map((column, index) =>
                      index === position
                        ? {
                            ...column,
                            outputField: column.outputField || fieldName,
                            fields: { ...column.fields, [input.id]: fieldName },
                          }
                        : column,
                    ),
                  });
                }}
                onMove={(index, direction) => {
                  if (joining) {
                    changeInput({ ...input, columns: reorder(input.columns, index, direction) });
                    return;
                  }
                  const values = reorder(
                    draft.unionColumns.map((column) => unionSourceField(column, input.id)),
                    index,
                    direction,
                  );
                  update({
                    ...draft,
                    unionColumns: draft.unionColumns.map((column, position) => ({
                      ...column,
                      fields: { ...column.fields, [input.id]: values[position] },
                    })),
                  });
                }}
                onRemove={(position) => {
                  if (joining) {
                    changeInput({
                      ...input,
                      columns: input.columns.filter((_, index) => index !== position),
                    });
                    return;
                  }
                  update({
                    ...draft,
                    unionColumns: draft.unionColumns.map((column, index) =>
                      index === position
                        ? { ...column, fields: { ...column.fields, [input.id]: "" } }
                        : column,
                    ),
                  });
                }}
              />
              <details open={input.filter.children.length ? true : undefined}>
                <summary>{t("dataCatalog.viewEditor.composite.sourceFilter")}</summary>
                {preservedSource || (input.resourceId && !sources.has(input.resourceId)) ? (
                  <FilterTreeEditor fields={fields} readOnly value={input.filter} />
                ) : (
                  <FilterTreeEditor
                    fields={fields}
                    onChange={(filter) => changeInput({ ...input, filter })}
                    value={input.filter}
                  />
                )}
              </details>
              {!joining && (
                <div className={styles.actions}>
                  <AppButton
                    disabled={index === 0}
                    onClick={() => update({ ...draft, inputs: reorder(draft.inputs, index, -1) })}
                  >
                    {t("dataCatalog.viewEditor.composite.moveSourceUp")}
                  </AppButton>
                  <AppButton
                    disabled={index + 1 === draft.inputs.length}
                    onClick={() => update({ ...draft, inputs: reorder(draft.inputs, index, 1) })}
                  >
                    {t("dataCatalog.viewEditor.composite.moveSourceDown")}
                  </AppButton>
                  <AppButton
                    danger
                    disabled={draft.inputs.length <= 2}
                    onClick={() => {
                      const inputs = draft.inputs.filter(({ id }) => id !== input.id);
                      const unionColumns = draft.unionColumns.map((column) => ({
                        ...column,
                        fields: Object.fromEntries(
                          inputs.map(({ id }) => [id, unionSourceField(column, id)]),
                        ),
                      }));
                      update({ ...draft, inputs, unionColumns });
                    }}
                    type="link"
                  >
                    {t("dataCatalog.viewEditor.composite.removeSource")}
                  </AppButton>
                </div>
              )}
              {previewError?.nodeId === input.id && previewErrorAlert}
              {validation?.node === input.id && (
                <Alert type="error" showIcon message={errorMessage(validation.error, t)} />
              )}
            </fieldset>
          );
        })}
        {!joining && (
          <AppButton
            className={styles.addSource}
            onClick={() => update({ ...draft, inputs: [...draft.inputs, newCompositeInput()] })}
          >
            {t("dataCatalog.viewEditor.composite.addSource")}
          </AppButton>
        )}
      </div>
      {joining ? (
        <fieldset className={styles.section}>
          <legend>{t("dataCatalog.viewEditor.composite.joinKeys")}</legend>
          {draft.on.map((key, index) => (
            <div className={styles.mapping} key={key.id}>
              {(["left_field", "right_field"] as const).map((side, sourceIndex) => (
                <FieldSelect
                  key={side}
                  fields={fieldsByInput.get(draft.inputs[sourceIndex].id) ?? []}
                  label={t("dataCatalog.viewEditor.composite.joinField", {
                    source: label(sourceIndex),
                    number: index + 1,
                  })}
                  onChange={(value) =>
                    update({
                      ...draft,
                      on: draft.on.map((item) =>
                        item.id === key.id ? { ...item, [side]: value } : item,
                      ),
                    })
                  }
                  value={key[side]}
                />
              ))}
              <AppButton
                danger
                disabled={draft.on.length === 1}
                onClick={() => update({ ...draft, on: draft.on.filter(({ id }) => id !== key.id) })}
                type="link"
              >
                {t("common.delete")}
              </AppButton>
            </div>
          ))}
          <AppButton
            onClick={() =>
              update({
                ...draft,
                on: [...draft.on, { id: newCompositeId(), left_field: "", right_field: "" }],
              })
            }
          >
            {t("dataCatalog.viewEditor.composite.addJoinKey")}
          </AppButton>
        </fieldset>
      ) : null}
      <SqlQueryOutputFields
        {...outputMetadata}
        heading={
          joining
            ? "dataCatalog.viewEditor.fields"
            : "dataCatalog.viewEditor.composite.unionOutputs"
        }
        previewRequiredHint="dataCatalog.viewEditor.composite.previewRequired"
        metadataHint="dataCatalog.viewEditor.composite.fieldMetadataHint"
        columnEditor={
          joining
            ? {
                columns: joinOutputColumns,
                rename: (index, outputField) => {
                  const column = joinOutputColumns[index];
                  update({
                    ...draft,
                    inputs: draft.inputs.map((input) =>
                      input.id === column.inputId
                        ? {
                            ...input,
                            columns: input.columns.map((item) =>
                              item.id === column.id ? { ...item, outputField } : item,
                            ),
                          }
                        : input,
                    ),
                  });
                },
              }
            : {
                columns: draft.unionColumns.map((column) => ({
                  id: column.id,
                  name: column.outputField,
                  type: columnType(
                    draft.inputs[0].id,
                    unionSourceField(column, draft.inputs[0].id),
                  ),
                })),
                rename: (index, outputField) =>
                  update({
                    ...draft,
                    unionColumns: draft.unionColumns.map((column, position) =>
                      position === index ? { ...column, outputField } : column,
                    ),
                  }),
                actions: {
                  move: (index, offset) =>
                    update({
                      ...draft,
                      unionColumns: reorder(draft.unionColumns, index, offset),
                    }),
                  remove: (index) =>
                    update({
                      ...draft,
                      unionColumns: draft.unionColumns.filter((_, position) => position !== index),
                    }),
                },
              }
        }
      />
      {joining ? (
        <details open={draft.filter.children.length ? true : undefined}>
          <summary>{t("dataCatalog.viewEditor.composite.resultFilter")}</summary>
          {sourcesLoading ? (
            <FilterTreeEditor fields={resultFilterFields} readOnly value={draft.filter} />
          ) : (
            <FilterTreeEditor
              fields={resultFilterFields}
              onChange={(filter) => update({ ...draft, filter })}
              value={draft.filter}
            />
          )}
        </details>
      ) : draft.filter.children.length > 0 ? (
        <Alert
          type="info"
          showIcon
          message={t("dataCatalog.viewEditor.composite.savedUnionFilter")}
          action={
            <AppButton
              size="small"
              onClick={() => update({ ...draft, filter: emptyFilterGroup() })}
            >
              {t("dataCatalog.viewEditor.composite.removeResultFilter")}
            </AppButton>
          }
        />
      ) : null}
      <div>
        <AppButton loading={previewLoading} htmlType="button" onClick={submitPreview}>
          {t("dataCatalog.viewEditor.composite.preview")}
        </AppButton>
      </div>
      {validation && !validation.node && (
        <Alert type="error" showIcon message={errorMessage(validation.error, t)} />
      )}
      {previewStale && (
        <Alert type="info" showIcon message={t("dataCatalog.viewEditor.composite.previewStale")} />
      )}
      {previewError &&
        !draft.inputs.some((input) => input.id === previewError.nodeId) &&
        previewErrorAlert}
    </section>
  );
}

function errorMessage(error: string, t: ReturnType<typeof useTranslation>["t"]) {
  return ["invalidSources", "invalidColumns", "invalidJoin"].includes(error)
    ? t(`dataCatalog.viewEditor.composite.${error}`)
    : t(`dataCatalog.filter.errors.${error}`);
}
