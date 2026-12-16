/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  CheckCircleOutlined,
  CopyOutlined,
  ExclamationCircleOutlined,
  MinusCircleOutlined,
} from "@ant-design/icons";
import { Alert, Input, Space, Switch, Tag, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { useEntitlementContext } from "@/framework/entitlement/use-entitlement";

import { ReadOnlyCode } from "@/framework/code-preview/ReadOnlyCode";
import { compositeSources } from "@/modules/data-catalog/lib/composite-view";
import { writeTextToClipboard } from "@/framework/compat/clipboard";
import { useAppServices } from "@/framework/context/use-app-services";
import { formatDateTime } from "@/framework/i18n/format";
import { extractRequestErrorMessage, isRequestConflict } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { AppTable } from "@/framework/ui/common/AppTable";
import { LimitedTagsSelect } from "@/framework/ui/common/LimitedTagsSelect";
import { TablePaginationBar } from "@/framework/ui/common/TablePaginationBar";
import { TableSurface } from "@/framework/ui/common/TableSurface";
import { CompositeViewDetail } from "@/modules/data-catalog/components/CompositeViewDetail";
import { FilterTreeEditor } from "@/modules/data-catalog/components/FilterTreeEditor";
import { ResourceStatusMessage } from "@/modules/data-catalog/components/ResourceStatusMessage";
import {
  canEnableFieldFiltering,
  findUnsupportedFilterableField,
} from "@/modules/data-catalog/lib/field-filterability";
import { parseFilterTree } from "@/modules/data-catalog/lib/filter-tree";
import { resourceGateOf } from "@/modules/data-catalog/lib/index-state";
import {
  isDatasetFieldName,
  isReservedResourceFieldName,
} from "@/modules/data-catalog/lib/resource-field-names";
import { duplicateFieldNames } from "@/modules/data-catalog/lib/view-field-names";
import { isResourceIndexReadOnly } from "@/modules/data-catalog/lib/resource-index-access";
import { hasCatalogResourceOperation } from "@/modules/data-catalog/utils/resource-operations";
import { canManageDerivedViews } from "@/modules/data-catalog/lib/view-access";
import { sourceFilterQueryPath } from "@/modules/data-catalog/lib/view-query-source";
import {
  getCatalogResource,
  updateCatalogResource,
} from "@/modules/data-catalog/services/resource.service";
import type {
  CatalogResource,
  ResourceSchemaField,
  ViewSourceResource,
} from "@/modules/data-catalog/types/data-catalog";
import type { CatalogRecord } from "@/shared/catalog";
import {
  normalizeVegaTag,
  validateVegaTag,
  VEGA_TAGS_MAX_NUMBER,
} from "@/shared/catalog/vega-tags";

import styles from "./ResourceDetailPanel.module.css";

type ResourceDetailPanelProps = {
  active: boolean;
  canEdit: boolean;
  catalog: CatalogRecord | null;
  onEditingChange?: (editing: boolean) => void;
  onResourceRefreshed?: (resource: CatalogResource) => void;
  onUpdated?: () => Promise<void> | void;
  onEdit?: () => void;
  sourceMetadataContent?: ReactNode;
  resource: CatalogResource;
};

export function ResourceDetailPanel({
  active,
  canEdit,
  catalog,
  onEditingChange,
  onResourceRefreshed,
  onUpdated,
  onEdit,
  sourceMetadataContent,
  resource: resourceProp,
}: ResourceDetailPanelProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { message } = useAppServices();
  const { snapshot } = useEntitlementContext();
  const basicInfoId = useId();
  const [schemaPage, setSchemaPage] = useState(1);
  const [schemaPageSize, setSchemaPageSize] = useState(10);
  const [editing, setEditing] = useState<"basic" | "fields" | "combined" | null>(null);
  const [saving, setSaving] = useState(false);
  const [resource, setResource] = useState(resourceProp);
  const [resourceAfterConflict, setResourceAfterConflict] = useState<CatalogResource | null>(null);
  const [nameDraft, setNameDraft] = useState(resourceProp.name);
  const [tagsDraft, setTagsDraft] = useState(resourceProp.tags ?? []);
  const [descriptionDraft, setDescriptionDraft] = useState(resourceProp.description);
  const [schemaDraft, setSchemaDraft] = useState<ResourceSchemaField[]>(resourceProp.schema);
  const [filterSource, setFilterSource] = useState<CatalogResource | null>(null);
  const filterSourceFields = filterSource?.schema ?? [];
  const filterQueryPath = sourceFilterQueryPath(filterSource);
  const resourceIdentityKey = `${resourceProp.id}:${resource.expectedUpdateTime}`;
  const resourceIdentityRef = useRef(resourceIdentityKey);
  resourceIdentityRef.current = resourceIdentityKey;

  const gate = resourceGateOf(catalog);
  const readOnly =
    isResourceIndexReadOnly(catalog) || !canEdit || resource.category === "logical_view";
  const splitEditing = resource.category === "table";
  const editingDescription = editing === "basic" || editing === "combined";
  const editingFields = editing === "fields" || editing === "combined";
  const latestResource =
    resourceAfterConflict?.id === resourceProp.id &&
    resourceAfterConflict.expectedUpdateTime > resourceProp.expectedUpdateTime
      ? resourceAfterConflict
      : resourceProp;
  const updatedWhileEditing =
    editing !== null &&
    resource.id === latestResource.id &&
    latestResource.expectedUpdateTime > resource.expectedUpdateTime;
  const updatedWhileEditingRef = useRef(updatedWhileEditing);
  updatedWhileEditingRef.current = updatedWhileEditing;
  const hasDiscoveredFields = resource.category === "table" || resource.category === "index";
  const schemaOffset = (schemaPage - 1) * schemaPageSize;
  const rowCount = resource.rowCount ?? resource.estimatedRowCount;
  const fixedFilter = useMemo(
    () => parseFilterTree(resource.logicalViewDefinition?.filterCondition, filterQueryPath),
    [resource.logicalViewDefinition?.filterCondition, filterQueryPath],
  );
  const viewDefinition = resource.logicalViewDefinition;
  const composite = viewDefinition?.composite;
  const legacySourceId = viewDefinition?.sourceResourceId;
  const sourceResources =
    resource.sourceResources ??
    (composite
      ? [...new Set(compositeSources(composite).map((input) => input.resource_id))].map((id) => ({
          id,
          name: undefined,
        }))
      : legacySourceId
        ? [{ id: legacySourceId }]
        : []);
  const queryDefinition =
    resource.category === "logical_view" &&
    resource.logicalType === "query" &&
    viewDefinition &&
    "queryFormat" in viewDefinition &&
    viewDefinition.queryFormat === "sql"
      ? viewDefinition
      : undefined;
  const isEditableView =
    resource.category === "logical_view" &&
    (resource.logicalType === "derived" ||
      resource.logicalType === "query" ||
      resource.logicalType === "composite");
  const rowCountDisplay =
    rowCount === null || rowCount === undefined
      ? "-"
      : resource.rowCount === null
        ? t("dataCatalog.resource.estimatedRowCount", {
            count: Number(rowCount),
            formattedCount: rowCount,
          })
        : rowCount;

  useEffect(() => {
    if (
      resource.id !== latestResource.id ||
      (editing === null && latestResource.expectedUpdateTime >= resource.expectedUpdateTime)
    ) {
      setResource(latestResource);
    }
  }, [editing, resource.id, resource.expectedUpdateTime, latestResource]);

  useEffect(() => {
    onEditingChange?.(editing !== null);
  }, [editing, onEditingChange]);

  useEffect(() => {
    if (!active || readOnly) {
      setEditing(null);
      setNameDraft(resource.name);
      setTagsDraft(resource.tags ?? []);
      setDescriptionDraft(resource.description);
      setSchemaDraft(resource.schema);
    }
  }, [active, readOnly, resource]);

  useEffect(() => {
    setSchemaPage(1);
  }, [resource.id]);

  useEffect(() => {
    let cancelled = false;
    setFilterSource(null);
    if (resource.category === "logical_view" && legacySourceId) {
      void getCatalogResource(legacySourceId)
        .then((source) => {
          if (!cancelled) setFilterSource(source);
        })
        .catch(() => {
          // The raw source field name remains visible when source detail is unavailable.
        });
    }
    return () => {
      cancelled = true;
    };
  }, [resource.category, legacySourceId]);

  useEffect(() => {
    setEditing(null);
    setSaving(false);
    setNameDraft(resource.name);
    setTagsDraft(resource.tags ?? []);
    setDescriptionDraft(resource.description);
    setSchemaDraft(resource.schema);
  }, [resource]);

  const pagedSchema = useMemo(
    () => schemaDraft.slice(schemaOffset, schemaOffset + schemaPageSize),
    [schemaDraft, schemaOffset, schemaPageSize],
  );

  const modifiedFieldCount = useMemo(
    () =>
      schemaDraft.reduce((count, field, index) => {
        const origin = resource.schema[index];
        if (!origin) {
          return count;
        }

        const displayNameChanged = (field.displayName ?? "") !== (origin.displayName ?? "");
        const descriptionChanged = (field.description ?? "") !== (origin.description ?? "");
        const filterableChanged = field.filterable !== origin.filterable;
        return (
          count +
          Number(displayNameChanged) +
          Number(descriptionChanged) +
          Number(filterableChanged)
        );
      }, 0),
    [resource.schema, schemaDraft],
  );

  const descriptionDirty = descriptionDraft.trim() !== resource.description.trim();
  const duplicateNames = duplicateFieldNames(schemaDraft.map(({ name }) => name));
  const fieldNameErrors = editingFields
    ? schemaDraft.map((field, index) => {
        const savedField = resource.schema[index];
        if (duplicateNames.has(field.name)) {
          return t("dataCatalog.resource.duplicateFieldName", { name: field.name });
        }
        if (hasDiscoveredFields) {
          if (!savedField?.originalName) {
            return t("dataCatalog.resource.fieldBindingMissing", {
              name: savedField?.name ?? field.name,
            });
          }
          return isReservedResourceFieldName(field.name)
            ? t("dataCatalog.resource.fieldNameReserved", { name: field.name })
            : undefined;
        }
        if (resource.category === "dataset") {
          if (savedField?.originalName && savedField.originalName !== field.name) {
            return t("dataCatalog.resource.datasetFieldBindingMismatch", { name: field.name });
          }
          const valid =
            (resource.builtIn === true && field.name === "_vector") ||
            isDatasetFieldName(field.name) ||
            (field.name.includes(".") && field.name === savedField?.name);
          return valid
            ? undefined
            : t("dataCatalog.resource.invalidDatasetFieldName", { name: field.name });
        }
        return undefined;
      })
    : [];
  const nameDirty = nameDraft.trim() !== resource.name.trim();
  const tags = resource.tags ?? [];
  const tagsDirty = tagsDraft.length !== tags.length || tagsDraft.some((tag, i) => tag !== tags[i]);
  const modifiedCount =
    (editingDescription ? Number(descriptionDirty) : 0) +
    (editing === "basic" ? Number(nameDirty) + Number(tagsDirty) : 0) +
    (editingFields ? modifiedFieldCount : 0);
  const nameError = !nameDraft.trim()
    ? t("common.required")
    : Array.from(nameDraft.trim()).length > 255
      ? t("dataCatalog.resource.nameLengthLimit")
      : undefined;
  const descriptionError =
    Array.from(descriptionDraft.trim()).length > 1000
      ? t("dataCatalog.viewEditor.descriptionLengthLimit")
      : undefined;
  const saveDisabled =
    updatedWhileEditing ||
    !modifiedCount ||
    (editing === "basic" && !!(nameError || descriptionError));

  const copyValue = async (label: string, value: string) => {
    try {
      await writeTextToClipboard(value);
      message.success(t("dataCatalog.resource.copyValueSuccess", { label }));
    } catch {
      message.error(t("dataCatalog.resource.copyValueFailed", { label }));
    }
  };

  const renderCopyableValue = (label: string, value?: string, content?: ReactNode) => {
    if (!value) {
      return "-";
    }
    return (
      <span className={styles.copyableValue}>
        {content ?? <code title={value}>{value}</code>}
        <AppButton
          aria-label={t("dataCatalog.resource.copyValue", { label })}
          icon={<CopyOutlined />}
          onClick={() => void copyValue(label, value)}
          size="small"
          title={t("dataCatalog.resource.copyValue", { label })}
          type="link"
        />
      </span>
    );
  };

  const renderViewSource = ({ id, name }: ViewSourceResource) => {
    const sourceLink =
      name || !resource.sourceResources ? (
        <Link className={styles.textLink} to={`/data-catalog/resource/${encodeURIComponent(id)}`}>
          {name || <code>{id}</code>}
        </Link>
      ) : null;
    return (
      <>
        {name && sourceLink}
        {sourceLink ? (
          renderCopyableValue(
            t("dataCatalog.resource.resourceId"),
            id,
            name ? undefined : sourceLink,
          )
        ) : (
          <code>{id}</code>
        )}
      </>
    );
  };

  const handleFieldChange = (
    fieldIndex: number,
    patch: Partial<Pick<ResourceSchemaField, "description" | "displayName" | "filterable">>,
  ) => {
    setSchemaDraft((current) =>
      current.map((field, index) =>
        index === fieldIndex
          ? {
              ...field,
              ...patch,
            }
          : field,
      ),
    );
  };

  const handleRestoreAll = () => {
    setNameDraft(resource.name);
    setTagsDraft(resource.tags ?? []);
    setDescriptionDraft(resource.description);
    setSchemaDraft(resource.schema);
  };

  const handleCancel = () => {
    handleRestoreAll();
    setEditing(null);
  };

  const isFieldDirty = (fieldIndex: number, key: "description" | "displayName") => {
    const origin = resource.schema[fieldIndex];
    const current = schemaDraft[fieldIndex];
    return (current?.[key] ?? "") !== (origin?.[key] ?? "");
  };

  const handleSave = async () => {
    if (saving || saveDisabled) return;
    const schemaChanged = editingFields && modifiedFieldCount > 0;
    const fieldNameError = schemaChanged ? fieldNameErrors.find(Boolean) : undefined;
    if (fieldNameError) {
      void message.error(fieldNameError);
      return;
    }
    const unsupported = schemaChanged ? findUnsupportedFilterableField(schemaDraft) : undefined;
    if (unsupported) {
      void message.error(
        t("dataCatalog.resource.unsupportedFilterableField", {
          name: unsupported.name,
          type: unsupported.type,
        }),
      );
      return;
    }
    const submittedResourceId = resource.id;
    const submittedResourceIdentity = resourceIdentityRef.current;
    setSaving(true);

    try {
      await updateCatalogResource(resource.id, {
        catalogId: resource.catalogId,
        category: resource.category,
        description: editingDescription ? descriptionDraft.trim() : resource.description,
        enabled: resource.enabled ?? true,
        expectedUpdateTime: resource.expectedUpdateTime,
        name: editing === "basic" ? nameDraft.trim() : resource.name,
        tags: editing === "basic" ? tagsDraft : tags,
        ...(schemaChanged
          ? {
              schema: schemaDraft.map((field) => ({
                ...field,
                description: field.description?.trim() || undefined,
                displayName: field.displayName?.trim() || undefined,
              })),
            }
          : {}),
        sourceIdentifier: resource.sourceIdentifier,
      });
      void message.success(t("common.success"));
      setEditing(null);
      await onUpdated?.();
    } catch (error) {
      void message.error(extractRequestErrorMessage(error));

      if (isRequestConflict(error) && !updatedWhileEditingRef.current) {
        try {
          const refreshedResource = await getCatalogResource(submittedResourceId);
          if (
            refreshedResource &&
            resourceIdentityRef.current === submittedResourceIdentity &&
            !updatedWhileEditingRef.current
          ) {
            setResourceAfterConflict(refreshedResource);
            onResourceRefreshed?.(refreshedResource);
          }
        } catch (refreshError) {
          if (resourceIdentityRef.current === submittedResourceIdentity) {
            void message.error(extractRequestErrorMessage(refreshError));
          }
        }
      }
    } finally {
      if (resourceIdentityRef.current === submittedResourceIdentity) {
        setSaving(false);
      }
    }
  };

  const editingActions = (
    <>
      <span className={styles.editingMeta}>
        {t("dataCatalog.resource.modifiedCount", { count: modifiedCount })}
      </span>
      <AppButton disabled={!modifiedCount || saving} onClick={handleRestoreAll}>
        {t("dataCatalog.resource.restoreAll")}
      </AppButton>
      <AppButton disabled={saving} onClick={handleCancel}>
        {t("common.cancel")}
      </AppButton>
      <AppButton
        disabled={saveDisabled}
        loading={saving}
        onClick={() => void handleSave()}
        type="primary"
      >
        {t("common.save")}
      </AppButton>
    </>
  );

  const schemaColumns: ColumnsType<ResourceSchemaField> = [
    {
      dataIndex: "name",
      title: t("dataCatalog.resource.fieldName"),
      width: "14%",
    },
    {
      dataIndex: "displayName",
      title: t("dataCatalog.resource.fieldDisplayName"),
      width: "14%",
      render: (value: string | undefined, record, index) => {
        if (!editingFields || index === undefined) {
          return value || "-";
        }

        const absoluteIndex = schemaOffset + index;
        return (
          <Input
            allowClear
            aria-label={t("dataCatalog.resource.fieldDisplayNameLabel", { name: record.name })}
            className={`${styles.inlineInput} ${
              isFieldDirty(absoluteIndex, "displayName") ? styles.inlineInputDirty : ""
            }`}
            disabled={saving}
            maxLength={255}
            onChange={(event) => {
              handleFieldChange(absoluteIndex, {
                displayName: event.target.value || undefined,
              });
            }}
            value={value}
          />
        );
      },
    },
    {
      dataIndex: "type",
      title: t("dataCatalog.resource.fieldType"),
      width: "10%",
    },
    {
      dataIndex: "filterable",
      title: t("dataCatalog.resource.fieldFilterable"),
      width: 100,
      render: (value: boolean | undefined, record, index) =>
        editingFields ? (
          <Tooltip
            title={
              !canEnableFieldFiltering(record.type)
                ? t("dataCatalog.resource.filterableTypeUnsupported", { type: record.type })
                : undefined
            }
          >
            <span>
              <Switch
                aria-label={t("dataCatalog.resource.fieldFilterableLabel", { name: record.name })}
                checked={value === true}
                disabled={saving || (!canEnableFieldFiltering(record.type) && value !== true)}
                onChange={(filterable) => handleFieldChange(schemaOffset + index, { filterable })}
                size="small"
              />
            </span>
          </Tooltip>
        ) : value === undefined ? (
          <span className={styles.fieldStatusUnknown}>—</span>
        ) : (
          <Tag
            className={value ? styles.statusTagSuccess : styles.statusTagNeutral}
            icon={value ? <CheckCircleOutlined aria-hidden /> : <MinusCircleOutlined aria-hidden />}
          >
            {t(`dataCatalog.resource.${value ? "filterableEnabled" : "filterableDisabled"}`)}
          </Tag>
        ),
    },
    {
      dataIndex: "description",
      title: t("dataCatalog.resource.fieldDescription"),
      width: "16%",
      render: (value: string | undefined, record, index) => {
        if (!editingFields || index === undefined) {
          return (
            <span className={styles.fieldDescription} title={value}>
              {value || "-"}
            </span>
          );
        }

        const absoluteIndex = schemaOffset + index;
        return (
          <Input
            allowClear
            aria-label={t("dataCatalog.resource.fieldDescriptionLabel", { name: record.name })}
            className={`${styles.inlineInput} ${
              isFieldDirty(absoluteIndex, "description") ? styles.inlineInputDirty : ""
            }`}
            disabled={saving}
            maxLength={255}
            onChange={(event) => {
              handleFieldChange(absoluteIndex, {
                description: event.target.value || undefined,
              });
            }}
            value={value}
          />
        );
      },
    },
    {
      dataIndex: "originalName",
      render: (value: string | undefined) => value?.trim() || "-",
      title: t("dataCatalog.resource.fieldOriginalName"),
      width: "14%",
    },
    {
      dataIndex: "originalType",
      ellipsis: true,
      render: (value: string | undefined) => value || "-",
      title: t("dataCatalog.resource.fieldOriginalType"),
      width: "17%",
    },
    {
      dataIndex: "originalDescription",
      render: (value: string | undefined) => (
        <span className={styles.fieldDescription} title={value}>
          {value?.trim() || "-"}
        </span>
      ),
      title: t("dataCatalog.resource.fieldOriginalDescription"),
      width: "15%",
    },
  ];

  return (
    <div className={styles.contentSurface}>
      {!gate.ok && catalog ? (
        <div className={styles.calloutWarn}>
          <ExclamationCircleOutlined />
          <span>
            {t("dataCatalog.gate.catalogDisabled", { name: catalog.name })}{" "}
            <button
              className={styles.textLink}
              onClick={() => {
                void navigate("/data-connect");
              }}
              type="button"
            >
              {t("dataCatalog.gate.goEnable")}
            </button>
          </span>
        </div>
      ) : null}

      {resource.category === "logical_view" && !isEditableView ? (
        <Alert message={t("dataCatalog.resource.logicalViewReadOnly")} showIcon type="info" />
      ) : null}

      {updatedWhileEditing ? (
        <Alert message={t("dataCatalog.resource.updatedWhileEditing")} showIcon type="warning" />
      ) : null}

      <div className={styles.sectionCard}>
        <div className={styles.sectionTitleRow}>
          <h3 className={styles.sectionTitle}>{t("common.basicInfo")}</h3>
          <div className={styles.sectionTools}>
            {editingDescription ? (
              editingActions
            ) : onEdit && !readOnly ? (
              <AppButton onClick={onEdit}>{t("common.edit")}</AppButton>
            ) : isEditableView &&
              !catalog?.builtin &&
              (resource.logicalType === "query" || resource.logicalType === "composite"
                ? hasCatalogResourceOperation(resource, "modify")
                : canEdit) &&
              canManageDerivedViews(snapshot) &&
              resource.logicalViewDefinition ? (
              <AppButton
                onClick={() => {
                  void navigate(`/data-catalog/resource/${resource.id}/edit`);
                }}
              >
                {t("dataCatalog.viewEditor.edit")}
              </AppButton>
            ) : !readOnly ? (
              <AppButton
                disabled={editingFields || saving}
                onClick={() => setEditing(splitEditing ? "basic" : "combined")}
              >
                {t(
                  splitEditing
                    ? "dataCatalog.resource.editBasicInfo"
                    : "dataCatalog.resource.editFields",
                )}
              </AppButton>
            ) : null}
          </div>
        </div>
        {editing === "combined" ? (
          <p className={styles.editHint}>{t("dataCatalog.resource.editHint")}</p>
        ) : null}
        <div className={styles.basicInfo}>
          <div className={`${styles.basicInfoItem} ${styles.basicInfoHalf}`}>
            <span className={styles.basicInfoLabel}>ID</span>
            <span className={styles.basicInfoValue}>{renderCopyableValue("ID", resource.id)}</span>
          </div>
          <div className={`${styles.basicInfoItem} ${styles.basicInfoHalf}`}>
            {editing === "basic" ? (
              <>
                <label className={styles.basicInfoLabel} htmlFor={`${basicInfoId}-name`}>
                  {t("dataCatalog.resource.basicName")}
                  <span aria-hidden="true" className={styles.requiredMark}>
                    {" "}
                    *
                  </span>
                </label>
                <Input
                  aria-describedby={nameError ? `${basicInfoId}-name-error` : undefined}
                  aria-invalid={!!nameError}
                  disabled={saving}
                  id={`${basicInfoId}-name`}
                  onChange={(event) => setNameDraft(event.target.value)}
                  required
                  status={nameError ? "error" : undefined}
                  value={nameDraft}
                />
                {nameError ? (
                  <span className={styles.fieldError} id={`${basicInfoId}-name-error`}>
                    {nameError}
                  </span>
                ) : null}
              </>
            ) : (
              <>
                <span className={styles.basicInfoLabel}>{t("dataCatalog.resource.basicName")}</span>
                <span className={styles.basicInfoValue}>
                  {renderCopyableValue(t("dataCatalog.resource.basicName"), resource.name)}
                </span>
              </>
            )}
          </div>
          <div className={styles.basicInfoItem}>
            <span className={styles.basicInfoLabel} id={`${basicInfoId}-tags`}>
              {t("dataCatalog.resource.tags")}
            </span>
            <div className={styles.basicInfoValue}>
              {editing === "basic" ? (
                <>
                  <LimitedTagsSelect
                    aria-describedby={`${basicInfoId}-tags-hint`}
                    aria-labelledby={`${basicInfoId}-tags`}
                    disabled={saving}
                    limit={VEGA_TAGS_MAX_NUMBER}
                    limitMessage={t("dataCatalog.viewEditor.tagErrors.count")}
                    normalizeTag={normalizeVegaTag}
                    onChange={setTagsDraft}
                    open={false}
                    tokenSeparators={[","]}
                    validateTag={(tag) => {
                      const error = validateVegaTag(tag);
                      return error ? t(`dataCatalog.viewEditor.tagErrors.${error}`) : null;
                    }}
                    value={tagsDraft}
                  />
                  <small id={`${basicInfoId}-tags-hint`}>
                    {t("dataCatalog.resource.tagInputHint")}
                  </small>
                </>
              ) : tags.length ? (
                <Space size={[12, 8]} wrap>
                  {tags.map((tag) => (
                    <Tag className={styles.resourceTag} key={tag}>
                      {tag}
                    </Tag>
                  ))}
                </Space>
              ) : (
                "-"
              )}
            </div>
          </div>

          <div className={`${styles.basicInfoItem} ${styles.basicInfoSpanTwo}`}>
            <span className={styles.basicInfoLabel} id={`${basicInfoId}-description`}>
              {t("dataCatalog.resource.description")}
            </span>
            <div className={styles.basicInfoValue}>
              {editingDescription ? (
                <>
                  <Input.TextArea
                    aria-describedby={
                      editing === "basic" && descriptionError
                        ? `${basicInfoId}-description-error`
                        : undefined
                    }
                    aria-invalid={editing === "basic" && !!descriptionError}
                    aria-labelledby={`${basicInfoId}-description`}
                    autoSize={{ minRows: 2, maxRows: 4 }}
                    className={`${styles.descriptionInput} ${descriptionDirty ? styles.descriptionInputDirty : ""}`}
                    disabled={saving}
                    maxLength={editing === "combined" ? 500 : undefined}
                    onChange={(event) => setDescriptionDraft(event.target.value)}
                    status={editing === "basic" && descriptionError ? "error" : undefined}
                    value={descriptionDraft}
                  />
                  {editing === "basic" && descriptionError ? (
                    <div className={styles.fieldError} id={`${basicInfoId}-description-error`}>
                      {descriptionError}
                    </div>
                  ) : null}
                </>
              ) : (
                <span
                  className={styles.basicInfoDescription}
                  title={resource.description || undefined}
                >
                  {resource.description || "-"}
                </span>
              )}
            </div>
          </div>

          <div
            className={`${styles.basicInfoItem} ${resource.category === "logical_view" || resource.category === "dataset" ? styles.basicInfoHalf : resource.category === "table" || resource.category === "index" ? styles.basicInfoQuarter : ""}`}
          >
            <span className={styles.basicInfoLabel}>{t("dataCatalog.resource.category")}</span>
            <span className={styles.basicInfoValue}>
              {t(`dataCatalog.categories.${resource.category}`)}
            </span>
          </div>
          <div
            className={`${styles.basicInfoItem} ${resource.category === "logical_view" || resource.category === "dataset" ? styles.basicInfoHalf : resource.category === "table" || resource.category === "index" ? styles.basicInfoQuarter : ""}`}
          >
            <span className={styles.basicInfoLabel}>{t("dataCatalog.resource.enabledStatus")}</span>
            <span className={styles.basicInfoValue}>
              <Tag
                className={
                  resource.enabled === false ? styles.statusTagNeutral : styles.statusTagSuccess
                }
              >
                {t(resource.enabled === false ? "common.disabled" : "common.enabled")}
              </Tag>
            </span>
          </div>
          {resource.category !== "api" &&
          resource.category !== "logical_view" &&
          resource.category !== "dataset" ? (
            <div
              className={`${styles.basicInfoItem} ${resource.category === "table" || resource.category === "index" ? styles.basicInfoQuarter : ""}`}
            >
              <span className={styles.basicInfoLabel}>
                {t("dataCatalog.resource.discoverStatus")}
              </span>
              <span className={styles.basicInfoValue}>
                {resource.lastDiscoverStatus ? (
                  <Tag
                    className={
                      resource.lastDiscoverStatus === "error" ||
                      resource.lastDiscoverStatus === "missing"
                        ? styles.statusTagError
                        : resource.lastDiscoverStatus === "new" ||
                            resource.lastDiscoverStatus === "updated"
                          ? styles.statusTagProcessing
                          : styles.statusTagSuccess
                    }
                  >
                    {t(`dataCatalog.discoverStatuses.${resource.lastDiscoverStatus}`)}
                  </Tag>
                ) : (
                  "-"
                )}
              </span>
            </div>
          ) : null}
          {resource.category === "table" || resource.category === "index" ? (
            <div className={`${styles.basicInfoItem} ${styles.basicInfoQuarter}`}>
              <span className={styles.basicInfoLabel}>
                {t("dataCatalog.resource.lastDiscoverTime")}
              </span>
              <span className={styles.basicInfoValue}>
                {resource.lastDiscoverTime
                  ? formatDateTime(resource.lastDiscoverTime)
                  : t("dataCatalog.resource.unknownTime")}
              </span>
            </div>
          ) : null}

          {resource.category !== "logical_view" && resource.category !== "dataset" ? (
            <>
              <div className={styles.basicInfoItem}>
                <span className={styles.basicInfoLabel}>
                  {t("dataCatalog.resource.resourceStatus")}
                </span>
                <span className={styles.basicInfoValue}>
                  {resource.status ? (
                    <Tag
                      className={
                        resource.status === "active"
                          ? styles.statusTagSuccess
                          : resource.status === "stale"
                            ? styles.statusTagWarning
                            : styles.statusTagNeutral
                      }
                    >
                      {t(`dataCatalog.resourceStatuses.${resource.status}`)}
                    </Tag>
                  ) : (
                    "-"
                  )}
                </span>
              </div>
              {resource.category !== "api" || resource.statusMessage ? (
                <div
                  className={`${styles.basicInfoItem} ${resource.category === "api" ? styles.basicInfoFull : styles.basicInfoSpanTwo}`}
                >
                  <span className={styles.basicInfoLabel}>
                    {t("dataCatalog.resource.statusMessage")}
                  </span>
                  <div className={styles.basicInfoValue}>
                    {resource.statusMessage ? (
                      <ResourceStatusMessage
                        key={resource.id}
                        statusMessage={resource.statusMessage}
                      />
                    ) : (
                      "-"
                    )}
                  </div>
                </div>
              ) : null}
            </>
          ) : null}

          <div
            className={`${styles.basicInfoItem} ${resource.category === "logical_view" || resource.category === "table" || resource.category === "index" || resource.category === "dataset" ? styles.basicInfoQuarter : styles.basicInfoHalf}`}
          >
            <span className={styles.basicInfoLabel}>
              {t("dataCatalog.resource.sourceIdentifier")}
            </span>
            <span className={styles.basicInfoValue}>
              {renderCopyableValue(
                t("dataCatalog.resource.sourceIdentifier"),
                resource.sourceIdentifier,
              )}
            </span>
          </div>
          <div
            className={`${styles.basicInfoItem} ${resource.category === "api" ? styles.basicInfoHalf : styles.basicInfoQuarter}`}
          >
            <span className={styles.basicInfoLabel}>{t("dataCatalog.resource.fieldCount")}</span>
            <span className={styles.basicInfoValue}>{resource.columnCount ?? "-"}</span>
          </div>
          {resource.category !== "api" ? (
            <div className={`${styles.basicInfoItem} ${styles.basicInfoQuarter}`}>
              <span className={styles.basicInfoLabel}>{t("dataCatalog.resource.rowCount")}</span>
              <span className={styles.basicInfoValue}>{rowCountDisplay}</span>
            </div>
          ) : null}
          {resource.category === "table" ||
          resource.category === "index" ||
          resource.category === "logical_view" ||
          resource.category === "dataset" ? (
            <div className={`${styles.basicInfoItem} ${styles.basicInfoQuarter}`}>
              <span className={styles.basicInfoLabel}>
                {t("dataCatalog.resource.rowCountTime")}
              </span>
              <span className={styles.basicInfoValue}>
                {resource.rowCountTime
                  ? formatDateTime(resource.rowCountTime)
                  : t("dataCatalog.resource.unknownTime")}
              </span>
            </div>
          ) : null}

          {resource.category !== "api" && resource.category !== "logical_view" ? (
            <>
              <div className={styles.basicInfoItem}>
                <span className={styles.basicInfoLabel}>
                  {t("dataCatalog.resource.indexState")}
                </span>
                <span className={styles.basicInfoValue}>
                  <Tag
                    className={
                      resource.localIndexStatus === "available"
                        ? styles.statusTagSuccess
                        : resource.localIndexStatus === "readonly" ||
                            resource.localIndexStatus === "stale"
                          ? styles.statusTagWarning
                          : styles.statusTagNeutral
                    }
                  >
                    {t(`dataCatalog.resource.localIndexStatuses.${resource.localIndexStatus}`)}
                  </Tag>
                </span>
              </div>
              <div className={`${styles.basicInfoItem} ${styles.basicInfoSpanTwo}`}>
                <span className={styles.basicInfoLabel}>{t("dataCatalog.resource.indexName")}</span>
                <span className={styles.basicInfoValue}>
                  {renderCopyableValue(
                    t("dataCatalog.resource.indexName"),
                    resource.localIndexName,
                  )}
                </span>
              </div>
            </>
          ) : null}

          <div className={`${styles.basicInfoItem} ${styles.basicInfoQuarter}`}>
            <span className={styles.basicInfoLabel}>{t("dataCatalog.resource.creator")}</span>
            <span className={styles.basicInfoValue}>{resource.creatorName || "-"}</span>
          </div>
          <div className={`${styles.basicInfoItem} ${styles.basicInfoQuarter}`}>
            <span className={styles.basicInfoLabel}>{t("dataCatalog.resource.createTime")}</span>
            <span className={styles.basicInfoValue}>{formatDateTime(resource.createTime)}</span>
          </div>
          <div className={`${styles.basicInfoItem} ${styles.basicInfoQuarter}`}>
            <span className={styles.basicInfoLabel}>{t("dataCatalog.resource.updater")}</span>
            <span className={styles.basicInfoValue}>{resource.updaterName || "-"}</span>
          </div>
          <div className={`${styles.basicInfoItem} ${styles.basicInfoQuarter}`}>
            <span className={styles.basicInfoLabel}>{t("common.updateTime")}</span>
            <span className={styles.basicInfoValue}>{formatDateTime(resource.updateTime)}</span>
          </div>
        </div>
      </div>

      {resource.category !== "dataset" && (!composite || sourceMetadataContent !== undefined) ? (
        <div
          className={
            resource.category === "logical_view"
              ? `${styles.sectionCard} ${styles.viewSourcesCard}`
              : styles.sectionCard
          }
        >
          <h3 className={styles.sectionTitle}>
            {resource.category === "logical_view"
              ? t("dataCatalog.resource.viewDataSources")
              : t("dataCatalog.resource.sourceMetadata")}
          </h3>
          {sourceMetadataContent !== undefined ? (
            sourceMetadataContent
          ) : resource.category === "logical_view" ? (
            sourceResources.length ? (
              <ul className={styles.viewSources} role="list">
                {sourceResources.map((source) => (
                  <li className={styles.viewSource} key={source.id}>
                    {renderViewSource(source)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.emptyHint}>{t("dataCatalog.resource.viewSourcesEmpty")}</p>
            )
          ) : (
            <div className={styles.basicInfo}>
              <div className={styles.basicInfoItem}>
                <span className={styles.basicInfoLabel}>
                  {t("dataCatalog.resource.originalName")}
                </span>
                <span className={styles.basicInfoValue}>
                  {resource.sourceMetadata?.originalName || "-"}
                </span>
              </div>
              <div className={`${styles.basicInfoItem} ${styles.basicInfoSpanTwo}`}>
                <span className={styles.basicInfoLabel}>
                  {t("dataCatalog.resource.originalDescription")}
                </span>
                <span className={styles.basicInfoValue}>
                  <span
                    className={styles.basicInfoDescription}
                    title={resource.sourceMetadata?.originalDescription || undefined}
                  >
                    {resource.sourceMetadata?.originalDescription || "-"}
                  </span>
                </span>
              </div>
              <div className={`${styles.basicInfoItem} ${styles.basicInfoQuarter}`}>
                <span className={styles.basicInfoLabel}>
                  {t("dataCatalog.resource.sourceObjectType")}
                </span>
                <span className={styles.basicInfoValue}>
                  {resource.sourceMetadata?.objectType
                    ? t(
                        `dataCatalog.resource.sourceObjectTypes.${resource.sourceMetadata.objectType}`,
                        { defaultValue: resource.sourceMetadata.objectType },
                      )
                    : "-"}
                </span>
              </div>
              <div className={`${styles.basicInfoItem} ${styles.basicInfoQuarter}`}>
                <span className={styles.basicInfoLabel}>
                  {t("dataCatalog.resource.schemaName")}
                </span>
                <span className={styles.basicInfoValue}>{resource.schemaName || "-"}</span>
              </div>
              <div className={`${styles.basicInfoItem} ${styles.basicInfoHalf}`}>
                <span className={styles.basicInfoLabel}>
                  {t("dataCatalog.resource.sourcePrimaryKeys")}
                </span>
                <span className={styles.basicInfoValue}>
                  {resource.sourceMetadata?.primaryKeys?.length ? (
                    <Space size={[8, 8]} wrap>
                      {resource.sourceMetadata.primaryKeys.map((key) => (
                        <Tag className={styles.resourceTag} key={key}>
                          {key}
                        </Tag>
                      ))}
                    </Space>
                  ) : (
                    "-"
                  )}
                </span>
              </div>
              <div className={styles.basicInfoItem}>
                <span className={styles.basicInfoLabel}>
                  {t("dataCatalog.resource.fieldCount")}
                </span>
                <span className={styles.basicInfoValue}>{resource.columnCount ?? "-"}</span>
              </div>
              <div className={styles.basicInfoItem}>
                <span className={styles.basicInfoLabel}>
                  {t("dataCatalog.resource.sourceIndexCount")}
                </span>
                <span className={styles.basicInfoValue}>
                  {resource.sourceMetadata?.indexCount ?? "-"}
                </span>
              </div>
              <div className={styles.basicInfoItem}>
                <span className={styles.basicInfoLabel}>
                  {t("dataCatalog.resource.sourceForeignKeyCount")}
                </span>
                <span className={styles.basicInfoValue}>
                  {resource.sourceMetadata?.foreignKeyCount ?? "-"}
                </span>
              </div>
              <div className={styles.basicInfoItem}>
                <span className={styles.basicInfoLabel}>
                  {t("dataCatalog.resource.estimatedRowCountLabel")}
                </span>
                <span className={styles.basicInfoValue}>{resource.estimatedRowCount ?? "-"}</span>
              </div>
              <div className={styles.basicInfoItem}>
                <span className={styles.basicInfoLabel}>{t("dataCatalog.resource.rowCount")}</span>
                <span className={styles.basicInfoValue}>{rowCountDisplay}</span>
              </div>
              <div className={styles.basicInfoItem}>
                <span className={styles.basicInfoLabel}>
                  {t("dataCatalog.resource.rowCountTime")}
                </span>
                <span className={styles.basicInfoValue}>
                  {resource.rowCountTime
                    ? formatDateTime(resource.rowCountTime)
                    : t("dataCatalog.resource.unknownTime")}
                </span>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {composite && (
        <CompositeViewDetail
          definition={composite}
          sourceResources={sourceResources}
          schema={resource.schema}
          renderSource={renderViewSource}
        />
      )}

      {queryDefinition?.query && (
        <section className={styles.sectionCard}>
          <div className={styles.sectionTitleRow}>
            <h3 className={styles.sectionTitle}>{t("dataCatalog.viewEditor.sqlMode")}</h3>
            <span className={styles.sectionCaption}>
              {t("dataCatalog.viewEditor.queryFormat")} {queryDefinition.queryFormat.toUpperCase()}
            </span>
          </div>
          <ReadOnlyCode
            code={queryDefinition.query}
            language={queryDefinition.queryFormat}
            label={t("dataCatalog.viewEditor.sqlMode")}
            wrap
          />
        </section>
      )}

      <div className={styles.sectionCard}>
        <div className={styles.sectionTitleRow}>
          <h3 className={styles.sectionTitle}>{t("dataCatalog.resource.schemaSection")}</h3>
          {splitEditing && !readOnly && !onEdit && resource.schema.length > 0 ? (
            <div className={styles.sectionTools}>
              {editingFields ? (
                editingActions
              ) : (
                <AppButton
                  disabled={editing !== null || saving}
                  onClick={() => setEditing("fields")}
                >
                  {t("dataCatalog.resource.editSchemaFields")}
                </AppButton>
              )}
            </div>
          ) : editingFields ? (
            <span className={styles.sectionCaption}>
              {t("dataCatalog.resource.fieldEditableHint")}
            </span>
          ) : null}
        </div>
        {splitEditing && editingFields ? (
          <p className={styles.editHint}>{t("dataCatalog.resource.fieldEditableHint")}</p>
        ) : null}
        <TableSurface className={styles.tableSurface}>
          <AppTable<ResourceSchemaField>
            columns={schemaColumns}
            dataSource={pagedSchema}
            locale={{ emptyText: t("dataCatalog.resource.schemaEmpty") }}
            pagination={false}
            rowKey="name"
            scroll={{ x: 960 }}
            tableLayout="fixed"
          />
        </TableSurface>
        {resource.schema.length > 0 ? (
          <TablePaginationBar
            current={schemaPage}
            onChange={(nextPage, nextPageSize) => {
              setSchemaPage(nextPage);
              setSchemaPageSize(nextPageSize);
            }}
            pageSize={schemaPageSize}
            showSizeChanger
            showTotal={(count) => t("common.total", { total: count })}
            total={schemaDraft.length}
          />
        ) : null}
      </div>

      {resource.category === "logical_view" && resource.logicalType === "derived" ? (
        <div className={styles.sectionCard}>
          <h3 className={styles.sectionTitle}>{t("dataCatalog.resource.viewFixedFilter")}</h3>
          {fixedFilter?.children.length ? (
            <FilterTreeEditor
              fields={filterSourceFields}
              queryPath={filterQueryPath}
              readOnly
              value={fixedFilter}
            />
          ) : (
            <span className={styles.basicInfoValue}>-</span>
          )}
        </div>
      ) : null}
    </div>
  );
}
