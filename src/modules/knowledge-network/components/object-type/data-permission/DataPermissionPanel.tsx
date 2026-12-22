/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { DeleteOutlined, PlusOutlined, QuestionCircleOutlined } from "@ant-design/icons";
import {
  Alert,
  Card,
  Checkbox,
  Collapse,
  Form,
  Input,
  Modal,
  Radio,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { randomUUID } from "@/framework/compat/random-uuid";
import { useAppServices } from "@/framework/context/use-app-services";
import { AppButton } from "@/framework/ui/common/AppButton";
import { BusinessFormSectionTitle } from "@/framework/ui/common/BusinessFormSectionTitle";
import businessStyles from "@/framework/ui/common/BusinessFormModal.module.css";
import styles from "./DataPermissionPanel.module.css";
import {
  GrantableUserPicker,
  GrantableRolePicker,
  PermissionDirectoryPicker,
  PermissionPositionLimit,
  PermissionExternalIdentityFields,
  PermissionRecipientLabel,
} from "@/modules/system-admin";
import {
  loadNetworkSchema,
  type NetworkSchema,
} from "@/modules/knowledge-network/services/network-schema.service";
import { PermissionRuleList, type PermissionListRow } from "./PermissionRuleList";
import type { RowFilterSubject } from "../../../types/row-filter-authorization";
import { PermissionRowPreview } from "./PermissionRowPreview";
import type { AdminUser } from "@/modules/system-admin/types/admin";
import type { GrantableRole } from "@/modules/system-admin/services/authz.service";
import {
  getDataPermissionDraft,
  hasPendingPermissionDraft,
  getDataPermissionModel,
  getPublishedDataPermissions,
  previewDataPermission,
  publishDataPermission,
  saveDataPermissionDraft,
  validateDataPermissionRelation,
  validateDataPermissionDraft,
  dataPermissionValidationMessage,
  basePermissionOperations,
  type BasePermissionOperation,
  type DataPermissionRelationPath,
  type DataPermissionConfiguration,
  type DataPermissionDraft,
  type DataPermissionLevel,
  type DimensionIdentity,
  type ObjectMapping,
  type PermissionPreview,
  type PermissionScope,
  type PermissionTemplate,
  type TemplateBinding,
  type PublishedDataPermissions,
  type PublishedPermissionModel,
  type Selector,
} from "@/modules/knowledge-network/services/data-permission.service";

import {
  buildRowRule,
  directRowRule,
  identityMatchesScope,
  replaceObjectBinding,
  parseConfig,
  releasesFor,
  unmatchedRowDimensions,
} from "./data-permission-config";

const serialize = (config: DataPermissionConfiguration) => JSON.stringify(config, null, 2);

function makeMapping(
  model: PublishedPermissionModel,
  section: "base" | "row" | "column",
): ObjectMapping {
  const dimensions: ObjectMapping["dimensions"] = {};
  const candidates: Array<[string, DimensionIdentity, string[]]> = [
    ["owner", "user_id", ["owner_id", "user_id", "creator_id"]],
    ["department", "department_id", ["department_id", "dept_id"]],
    ["department", "department_code", ["department_code", "dept_code"]],
    ["organization", "organization_id", ["organization_id", "org_id", "company_id"]],
  ];
  for (const [dimension, identity, aliases] of candidates) {
    if (dimensions[dimension]) continue;
    const name = aliases.find(
      (alias) =>
        model.properties[alias]?.exact_filterable && model.properties[alias].type !== "boolean",
    );
    if (!name) continue;
    const type = model.properties[name].type;
    if (type === "string" || type === "integer")
      dimensions[dimension] = { property: name, identity, type };
  }
  // Organization roots must be confirmed by the administrator before use.
  delete dimensions.organization;
  return {
    object_type_ref: model.object_type_ref,
    model_version: model.model_version ?? "",
    row_managed: section === "row",
    column_managed: section === "column",
    namespace: { source: "local" },
    dimensions,
    property_categories: {},
  };
}

export function DataPermissionPanel({
  section = "row",
  objectTypeRef,
  canWrite,
  users,
  roles,
  onDirtyChange,
  discardNonce,
  manualRows,
  manualRevision,
  canWriteManualUser,
  canWriteManualRole,
  onEditManual,
  onAddManual,
}: {
  section?: "base" | "row" | "column";
  objectTypeRef: string;
  canWrite: boolean;
  users: AdminUser[];
  roles: GrantableRole[];
  onDirtyChange: (dirty: boolean) => void;
  discardNonce: number;
  manualRows: PermissionListRow[];
  manualRevision: number;
  canWriteManualUser: boolean;
  canWriteManualRole: boolean;
  onEditManual: (subject: RowFilterSubject) => void;
  onAddManual: () => void;
}) {
  const { t } = useTranslation();
  const { message, modal } = useAppServices();
  const [methodPickerOpen, setMethodPickerOpen] = useState(false);
  const [pendingGrantMethod, setPendingGrantMethod] = useState<"manual" | "automatic">();
  const [grantMethod, setGrantMethod] = useState<"manual" | "automatic">("manual");
  const [draft, setDraft] = useState<DataPermissionDraft>();
  const [published, setPublished] = useState<PublishedDataPermissions>();
  const [model, setModel] = useState<PublishedPermissionModel>();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [preview, setPreview] = useState<PermissionPreview>();
  const [previewUser, setPreviewUser] = useState<string>();
  const [dimensionMode, setDimensionMode] = useState<"direct" | "relation_path">("direct");
  const [relationPath, setRelationPath] = useState<DataPermissionRelationPath>({
    start_object_type_id: "",
    start_property: "",
    start_type: "string",
    edges: [{ relation_type_id: "", direction: "forward" }],
  });
  const [dimensionName, setDimensionName] = useState("");
  const [customDimension, setCustomDimension] = useState(false);
  const [editorError, setEditorError] = useState<string>();
  const [operationError, setOperationError] = useState<string>();
  const [rebind, setRebind] = useState<Record<string, { subject?: string; limit?: string }>>({});
  const [networkSchema, setNetworkSchema] = useState<NetworkSchema>();
  const [sourceModel, setSourceModel] = useState<PublishedPermissionModel>();
  const [relationLoadFailed, setRelationLoadFailed] = useState(false);
  const [relationRetry, setRelationRetry] = useState(0);
  const [networkId, targetId] = objectTypeRef.split("/");
  const objectName = (id: string) =>
    networkSchema?.objectTypes.find((object) => object.id === id)?.name || id;
  const relationName = (id: string) =>
    networkSchema?.relationTypes.find((relation) => relation.id === id)?.name || id;
  const propertyName = (name: string) =>
    model?.properties[name]?.display_name || model?.all_properties?.[name]?.display_name || name;
  const dimensionLabel = (name: string) =>
    t(`knowledgeNetwork.dataPermissionDimensions.${name}`, { defaultValue: name });
  const pathNodes = [relationPath.start_object_type_id];
  for (const edge of relationPath.edges) {
    const relation = networkSchema?.relationTypes.find((item) => item.id === edge.relation_type_id);
    const current = pathNodes.at(-1);
    const next =
      edge.direction === "forward" && relation?.sourceId === current
        ? relation?.targetId
        : edge.direction === "reverse" && relation?.targetId === current
          ? relation?.sourceId
          : undefined;
    pathNodes.push(next ?? "");
  }
  const relationComplete =
    pathNodes.at(-1) === targetId &&
    sourceModel?.object_type_ref === `${networkId}/${relationPath.start_object_type_id}` &&
    !!sourceModel.published &&
    !!sourceModel.properties[relationPath.start_property]?.exact_filterable;

  const [rootId, setRootId] = useState("");
  const [namespaceProperty, setNamespaceProperty] = useState<string>();
  const [namespaceValue, setNamespaceValue] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [rowDescendants, setRowDescendants] = useState(false);
  const [categoryGrants, setCategoryGrants] = useState<Record<string, DataPermissionLevel>>({});
  const [dimensionProperty, setDimensionProperty] = useState<string>();
  const [dimensionIdentity, setDimensionIdentity] = useState<DimensionIdentity>("department_id");
  const [baseOperations, setBaseOperations] = useState<BasePermissionOperation[]>([]);
  const [templateName, setTemplateName] = useState("");
  const [rowDimensions, setRowDimensions] = useState<string[]>([]);
  const [allData, setAllData] = useState(false);
  const [columnGrants, setColumnGrants] = useState<Record<string, DataPermissionLevel>>({});
  const [bindingTemplate, setBindingTemplate] = useState<string>();
  const [subjectType, setSubjectType] = useState<Selector["type"]>("role");
  const [subjectId, setSubjectId] = useState("");
  const [positionLimit, setPositionLimit] = useState<Selector>();
  const [descendants, setDescendants] = useState(false);
  const [editorText, setEditorText] = useState<string>();
  const config = useMemo(() => parseConfig(editorText ?? text), [editorText, text]);
  const storedMapping = config?.objects.find((object) => object.object_type_ref === objectTypeRef);
  const mapping =
    storedMapping ??
    (config && model?.published && model.model_version ? makeMapping(model, "base") : undefined);
  const [editorKind, setEditorKind] = useState<"authorization" | "settings">();
  const [originalBinding, setOriginalBinding] = useState<TemplateBinding>();
  const [ruleMode, setRuleMode] = useState<"template" | "custom">("template");
  const [simpleScope, setSimpleScope] = useState<PermissionScope | "all">("direct_departments");
  const [simpleProperty, setSimpleProperty] = useState<string>();
  const [simpleIdentity, setSimpleIdentity] = useState<DimensionIdentity>("department_id");
  const [simpleMatchMode, setSimpleMatchMode] = useState<"direct" | "relation_path">("direct");
  const [simplePathDimension, setSimplePathDimension] = useState<string>();
  const [multipleConditions, setMultipleConditions] = useState(false);
  const [matchingOpen, setMatchingOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [dimensionEditorOpen, setDimensionEditorOpen] = useState(false);
  const [advancedMappingOpen, setAdvancedMappingOpen] = useState(false);
  const [organizationMappingOpen, setOrganizationMappingOpen] = useState(false);
  const sectionTemplates =
    config?.templates.filter((template) =>
      section === "base"
        ? !!template.base_operations?.length
        : section === "row"
          ? !!template.rows
          : !!template.columns,
    ) ?? [];
  const selectedTemplate = sectionTemplates.find((template) => template.id === bindingTemplate);
  const staleNamespaceBindings = (config?.bindings ?? []).filter(
    (binding) =>
      binding.object_type_refs.includes(objectTypeRef) &&
      binding.namespace &&
      mapping &&
      (binding.namespace.source !== mapping.namespace.source ||
        binding.namespace.provider_id !== mapping.namespace.provider_id ||
        binding.namespace.system_key !== mapping.namespace.system_key ||
        binding.namespace.organization !== mapping.namespace.organization),
  );
  const effectiveMapping = mapping && {
    ...mapping,
    row_managed: mapping.row_managed || (editorKind === "authorization" && section === "row"),
    column_managed:
      mapping.column_managed || (editorKind === "authorization" && section === "column"),
  };
  const unmatchedDimensions =
    effectiveMapping?.row_managed && ruleMode === "template"
      ? unmatchedRowDimensions(effectiveMapping, selectedTemplate?.rows)
      : [];
  const simpleIdentities = (
    [
      "user_id",
      "department_id",
      "department_code",
      "organization_id",
      "external_user_id",
      "external_department_id",
    ] as DimensionIdentity[]
  ).filter(
    (identity) =>
      simpleScope !== "all" &&
      identityMatchesScope(identity, simpleScope) &&
      (mapping?.namespace.source === "local"
        ? !identity.startsWith("external_")
        : identity !== "department_code"),
  );
  const needsOrganizationMapping =
    !!mapping &&
    (subjectType === "organization" ||
      unmatchedDimensions.some((dimension) => dimension.scope === "member_organizations") ||
      (ruleMode === "custom" &&
        section === "row" &&
        !multipleConditions &&
        simpleScope === "member_organizations") ||
      Object.values(mapping.dimensions).some(
        (dimension) => dimension.identity === "organization_id",
      )) &&
    !Object.keys(mapping.namespace.organization_roots ?? {}).length;
  const directType = simpleProperty && model?.properties[simpleProperty]?.type;
  const simpleRow =
    effectiveMapping &&
    simpleScope !== "all" &&
    simpleProperty &&
    model?.properties[simpleProperty]?.exact_filterable &&
    (directType === "string" || directType === "integer") &&
    simpleIdentities.includes(simpleIdentity)
      ? directRowRule(effectiveMapping, simpleScope, simpleProperty, simpleIdentity, directType)
      : undefined;
  const relationDimension =
    simplePathDimension && effectiveMapping?.dimensions[simplePathDimension];
  const customRows =
    section === "row" && effectiveMapping
      ? multipleConditions
        ? buildRowRule(effectiveMapping, rowDimensions, allData, rowDescendants)
        : simpleScope === "all"
          ? { all_data: true }
          : simpleMatchMode === "direct"
            ? simpleRow?.rows
            : relationDimension &&
                relationDimension.relation_path &&
                simplePathDimension &&
                identityMatchesScope(relationDimension.identity, simpleScope)
              ? { groups: [[{ dimension: simplePathDimension, scope: simpleScope }]] }
              : undefined
      : undefined;
  const customColumns =
    section === "column" && (Object.keys(columnGrants).length || Object.keys(categoryGrants).length)
      ? { properties: columnGrants, categories: categoryGrants }
      : undefined;
  const customValid =
    section === "base"
      ? baseOperations.length > 0
      : section === "row"
        ? !!customRows
        : !!customColumns;
  const dirty = Boolean(draft && text !== serialize(draft.configuration));
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  useEffect(() => {
    if (draft) setText(serialize(draft.configuration));
    setEditorText(undefined);
    setEditorKind(undefined);
  }, [discardNonce, draft]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    void Promise.all([
      getDataPermissionDraft(controller.signal),
      getPublishedDataPermissions(controller.signal),
      getDataPermissionModel(objectTypeRef, controller.signal),
    ])
      .then(([next, active, schema]) => {
        if (controller.signal.aborted) return;
        setDraft(next);
        setPublished(active);
        setModel(schema);
        setText(serialize(next.configuration));
        setPreview(undefined);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [objectTypeRef]);
  useEffect(() => {
    if (section !== "row" && !unmatchedDimensions.length) return;
    let active = true;
    setRelationLoadFailed(false);
    void loadNetworkSchema(networkId).then(
      (schema) => {
        if (active) setNetworkSchema(schema);
      },
      () => {
        if (active) setRelationLoadFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [networkId, relationRetry, section, unmatchedDimensions.length]);
  useEffect(() => {
    if (dimensionMode !== "relation_path" || !relationPath.start_object_type_id) return;
    const controller = new AbortController();
    setSourceModel(undefined);
    void getDataPermissionModel(
      `${networkId}/${relationPath.start_object_type_id}`,
      controller.signal,
    ).then(
      (next) => {
        if (!controller.signal.aborted) setSourceModel(next);
      },
      () => {
        if (!controller.signal.aborted) setRelationLoadFailed(true);
      },
    );
    return () => controller.abort();
  }, [networkId, dimensionMode, relationPath.start_object_type_id, relationRetry]);
  const edit = (next: DataPermissionConfiguration) => {
    if (editorKind) setEditorText(serialize(next));
    else {
      setText(serialize(next));
      setPreview(undefined);
    }
  };
  const replaceMapping = (next: ObjectMapping) => {
    if (!config) return;
    if (rowDimensions.some((dimension) => !next.dimensions[dimension])) setRowDimensions([]);
    if (simplePathDimension && !next.dimensions[simplePathDimension])
      setSimplePathDimension(undefined);
    edit({
      ...config,
      objects: [
        ...config.objects.filter((object) => object.object_type_ref !== objectTypeRef),
        next,
      ],
    });
  };
  const updatePropertyCategory = (property: string, category: string) => {
    if (!mapping) return;
    const categories = { ...mapping.property_categories };
    if (category) categories[property] = category;
    else delete categories[property];
    replaceMapping({ ...mapping, property_categories: categories });
  };
  const addDimension = async () => {
    if (!mapping || !model || !dimensionProperty) return;
    const type = model.properties[dimensionProperty]?.type;
    if (type !== "string" && type !== "integer") return;
    const dimension: ObjectMapping["dimensions"][string] = {
      property: dimensionProperty,
      identity: dimensionIdentity,
      type,
    };
    if (dimensionMode === "relation_path") {
      setBusy(true);
      try {
        const { version } = await validateDataPermissionRelation({
          object_type_ref: objectTypeRef,
          property: dimensionProperty,
          type,
          path: relationPath,
        });
        dimension.execution_mode = "relation_path";
        dimension.relation_path = { ...relationPath, version };
      } finally {
        setBusy(false);
      }
    }
    replaceMapping({
      ...mapping,
      dimensions: { ...mapping.dimensions, [dimensionName]: dimension },
    });
    if (
      editorKind === "authorization" &&
      ruleMode === "custom" &&
      dimensionMode === "relation_path"
    ) {
      setSimplePathDimension(dimensionName);
      setMatchingOpen(false);
      setDimensionEditorOpen(false);
    }
    setDimensionName("");
  };
  const saveDraft = async () => {
    if (!draft || !config) return;
    setBusy(true);
    setOperationError(undefined);
    try {
      const next = await saveDataPermissionDraft(draft.draft_revision, config);
      setDraft(next);
      setText(serialize(next.configuration));
      setPreview(undefined);
      message.success(t("knowledgeNetwork.dataPermissionSaved"));
    } catch (error) {
      setOperationError(dataPermissionValidationMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const publish = () => {
    if (!draft || !published || !config) return;
    const releases = releasesFor(published, config);
    void modal.confirm({
      title: t("knowledgeNetwork.dataPermissionPublish"),
      content: (
        <Space direction="vertical">
          {t("knowledgeNetwork.dataPermissionPublishSummary")}
          {!!releases.length && (
            <Alert
              type="warning"
              message={t("knowledgeNetwork.dataPermissionReleaseWarning", {
                count: releases.length,
              })}
            />
          )}
        </Space>
      ),
      onOk: async () => {
        setBusy(true);
        try {
          await publishDataPermission(draft, releases);
          const [next, active] = await Promise.all([
            getDataPermissionDraft(),
            getPublishedDataPermissions(),
          ]);
          setDraft(next);
          setPublished(active);
          setText(serialize(next.configuration));
          message.success(t("knowledgeNetwork.dataPermissionPublished"));
        } finally {
          setBusy(false);
        }
      },
    });
  };
  const runPreview = async () => {
    if (!draft || !previewUser) return;
    setBusy(true);
    setPreview(undefined);
    setOperationError(undefined);
    try {
      setPreview(await previewDataPermission(draft.draft_revision, previewUser, objectTypeRef));
    } catch (error) {
      setOperationError(dataPermissionValidationMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const closeEditor = () => {
    setEditorKind(undefined);
    setEditorText(undefined);
  };
  const openEditor = (kind: "authorization" | "settings", original?: TemplateBinding) => {
    setEditorText(text);
    setEditorError(undefined);
    setRebind({});
    setCustomDimension(false);
    setEditorKind(kind);
    setOriginalBinding(original);
    setRuleMode(original || sectionTemplates.length ? "template" : "custom");
    setBindingTemplate(original?.template_id);
    setSubjectType(original?.subject.type ?? "role");
    setSubjectId(original?.subject.id ?? "");
    setPositionLimit(original?.subject.type === "position" ? original.limit : undefined);
    setDescendants(original?.subject.descendants ?? false);
    setTemplateName("");
    setBaseOperations([]);
    setColumnGrants({});
    setCategoryGrants({});
    setRowDimensions([]);
    setAllData(false);
    setRowDescendants(false);
    setMultipleConditions(false);
    setMatchingOpen(false);
    setCategoriesOpen(false);
    setAdvancedMappingOpen(false);
    setOrganizationMappingOpen(false);
    setDimensionEditorOpen(false);
    setDimensionName("");
    setDimensionMode("direct");
    setRelationPath({
      start_object_type_id: "",
      start_property: "",
      start_type: "string",
      edges: [{ relation_type_id: "", direction: "forward" }],
    });
    setDimensionProperty(undefined);
    setSimpleMatchMode("direct");
    setSimpleScope("direct_departments");
    const department = Object.values(mapping?.dimensions ?? {}).find(
      (item) => identityMatchesScope(item.identity, "direct_departments") && !item.relation_path,
    );
    setSimpleProperty(department?.property);
    setSimpleIdentity(department?.identity ?? "department_id");
    setSimplePathDimension(undefined);
    const previousTemplate = config?.templates.find((item) => item.id === original?.template_id);
    if (!previousTemplate) return;
    setBaseOperations(previousTemplate.base_operations ?? []);
    setColumnGrants(previousTemplate.columns?.properties ?? {});
    setCategoryGrants(previousTemplate.columns?.categories ?? {});
    if (previousTemplate.rows?.all_data) {
      setSimpleScope("all");
      setAllData(true);
    } else if (previousTemplate.rows?.groups?.length === 1) {
      const group = previousTemplate.rows.groups[0];
      if (group.length === 1) {
        const condition = group[0];
        const dimension = mapping?.dimensions[condition.dimension];
        setSimpleScope(condition.scope);
        if (dimension) {
          setSimpleProperty(dimension.property);
          setSimpleIdentity(dimension.identity);
          if (dimension.relation_path) {
            setSimpleMatchMode("relation_path");
            setSimplePathDimension(condition.dimension);
          }
        }
      } else if (!(
        group.some((condition) => condition.scope === "direct_departments") &&
        group.some((condition) => condition.scope === "department_descendants")
      )) {
        setMultipleConditions(true);
        setRowDimensions(group.map((condition) => condition.dimension));
        setRowDescendants(group.some((condition) => condition.scope === "department_descendants"));
      }
    }
  };
  const selectScope = (scope: PermissionScope | "all") => {
    setSimpleScope(scope);
    const found =
      scope === "all"
        ? undefined
        : Object.values(mapping?.dimensions ?? {}).find(
            (item) => identityMatchesScope(item.identity, scope) && !item.relation_path,
          );
    setSimpleProperty(found?.property);
    setSimpleIdentity(
      found?.identity ??
        (scope === "current_user"
          ? "user_id"
          : scope === "member_organizations"
            ? "organization_id"
            : "department_id"),
    );
    setSimplePathDimension(undefined);
  };
  const describeRule = (template?: PermissionTemplate) => {
    if (!template) return "";
    if (section === "base")
      return (template.base_operations ?? [])
        .map((operation) => t(`knowledgeNetwork.dataPermissionBaseOperations.${operation}`))
        .join("、");
    if (section === "column")
      return [
        ...Object.entries(template.columns?.properties ?? {}).map(
          ([name, level]) =>
            `${propertyName(name)} · ${t(`knowledgeNetwork.dataPermissionLevels.${level}`)}`,
        ),
        ...Object.entries(template.columns?.categories ?? {}).map(
          ([name, level]) => `${name} · ${t(`knowledgeNetwork.dataPermissionLevels.${level}`)}`,
        ),
      ].join("、");
    if (template.rows?.all_data) return t("knowledgeNetwork.dataPermissionAllRows");
    return (template.rows?.groups ?? [])
      .map((group) =>
        group.map(({ scope }) => t(`knowledgeNetwork.dataPermissionScopes.${scope}`)).join(" + "),
      )
      .join(" / ");
  };
  const describeMatching = (template?: PermissionTemplate) => {
    if (section !== "row" || !template?.rows || template.rows.all_data) return "—";
    const names = [
      ...new Set((template.rows.groups ?? []).flat().map((condition) => condition.dimension)),
    ];
    return names
      .map((name) => {
        const item = mapping?.dimensions[name];
        if (!item)
          return `${dimensionLabel(name)} · ${t("knowledgeNetwork.dataPermissionUnmapped")}`;
        return item.relation_path
          ? `${objectName(item.relation_path.start_object_type_id)} · ${item.relation_path.start_property} → ${item.relation_path.edges.map((edge) => relationName(edge.relation_type_id)).join(" → ")} → ${propertyName(item.property)}`
          : propertyName(item.property);
      })
      .join("、");
  };
  const validateEditor = async (next: DataPermissionConfiguration) => {
    if (!draft) return;
    setBusy(true);
    setEditorError(undefined);
    try {
      await validateDataPermissionDraft(draft.draft_revision, next);
      setText(serialize(next));
      setPreview(undefined);
      closeEditor();
    } catch (error) {
      setEditorError(dataPermissionValidationMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const confirmAuthorization = async () => {
    if (!config || !effectiveMapping || !subjectId.trim() || needsOrganizationMapping) return;
    const custom = ruleMode === "custom";
    if (custom ? !customValid : !selectedTemplate || unmatchedDimensions.length > 0) return;
    const nextMapping =
      custom &&
      section === "row" &&
      !multipleConditions &&
      simpleScope !== "all" &&
      simpleMatchMode === "direct" &&
      simpleRow
        ? simpleRow.mapping
        : effectiveMapping;
    const originalTemplate = config.templates.find(
      (item) => item.id === originalBinding?.template_id,
    );
    const newTemplate: PermissionTemplate | undefined = custom
      ? {
          id: randomUUID(),
          stopped: originalTemplate?.stopped,
          name:
            templateName.trim() ||
            [
              describeRule({
                id: "",
                name: "",
                rows: customRows || undefined,
                columns: customColumns || undefined,
                base_operations: section === "base" ? baseOperations : undefined,
              }),
              section === "row" &&
              !multipleConditions &&
              simpleScope !== "all" &&
              simpleMatchMode === "direct" &&
              simpleProperty
                ? propertyName(simpleProperty)
                : "",
            ]
              .filter(Boolean)
              .join(" · ")
              .slice(0, 100),
          rows: customRows || undefined,
          columns: customColumns || undefined,
          base_operations: section === "base" ? baseOperations : undefined,
        }
      : undefined;
    let template = newTemplate ?? selectedTemplate;
    if (!template) return;
    if (originalTemplate && originalTemplate.id !== template.id) {
      const otherRules = {
        base_operations:
          section !== "base" ? originalTemplate.base_operations : template.base_operations,
        rows: section !== "row" ? originalTemplate.rows : template.rows,
        columns: section !== "column" ? originalTemplate.columns : template.columns,
      };
      if (
        (section !== "base" && originalTemplate.base_operations?.length) ||
        (section !== "row" && originalTemplate.rows) ||
        (section !== "column" && originalTemplate.columns)
      ) {
        template = { ...template, ...otherRules, id: randomUUID() };
      }
    }
    const member =
      subjectType === "department" || subjectType === "organization" || subjectType === "position";
    const limit =
      subjectType === "position"
        ? positionLimit
        : originalBinding?.subject.type === "position"
          ? undefined
          : originalBinding?.limit;
    const { source, provider_id, system_key, organization } = nextMapping.namespace;
    const nextBinding: TemplateBinding = {
      id: originalBinding?.object_type_refs.length === 1 ? originalBinding.id : randomUUID(),
      template_id: template.id,
      object_type_refs: [objectTypeRef],
      subject: {
        type: subjectType,
        id: subjectId,
        descendants: member && subjectType !== "position" && descendants,
      },
      namespace: member || limit ? { source, provider_id, system_key, organization } : undefined,
      limit,
    };
    await validateEditor({
      ...config,
      objects: storedMapping
        ? config.objects.map((item) =>
            item.object_type_ref === objectTypeRef ? nextMapping : item,
          )
        : [...config.objects, nextMapping],
      templates: config.templates.some((item) => item.id === template.id)
        ? config.templates
        : [...config.templates, template],
      bindings: replaceObjectBinding(
        config.bindings,
        objectTypeRef,
        originalBinding?.id,
        nextBinding,
      ),
    });
  };
  if (loading) return <Spin />;
  if (failed || !draft || !published || !model)
    return (
      <Space direction="vertical" style={{ width: "100%" }}>
        <Alert type="warning" message={t("knowledgeNetwork.dataPermissionLoadFailed")} />
        <AppButton
          type="primary"
          disabled={!canWriteManualUser && !canWriteManualRole}
          onClick={onAddManual}
        >
          {t("knowledgeNetwork.dataPermissionAddAuthorization")}
        </AppButton>
        <PermissionRuleList
          section={section}
          objectTypeRef={objectTypeRef}
          automaticRows={[]}
          baseRows={manualRows}
          manualRevision={manualRevision}
          onEditManual={onEditManual}
          canWriteUser={canWriteManualUser}
          canWriteRole={canWriteManualRole}
          propertyName={propertyName}
        />
      </Space>
    );
  const editable = canWrite && !busy && Boolean(config);
  const exactFields = Object.entries(model.properties)
    .filter(
      ([, property]) =>
        property.exact_filterable && (property.type === "string" || property.type === "integer"),
    )
    .map(([name, property]) => ({ value: name, label: property.display_name || name }));
  const matchingSettings = (
    <Card size="small" className={styles.card} title={t("knowledgeNetwork.dataPermissionMapping")}>
      {!mapping ? (
        <AppButton
          disabled={!editable || !model.published || !model.model_version}
          onClick={() => replaceMapping(makeMapping(model, section))}
        >
          {t("knowledgeNetwork.dataPermissionSuggest")}
        </AppButton>
      ) : (
        <Space direction="vertical" style={{ width: "100%" }}>
          <div id="object-permission-matching">
            <Typography.Text type="secondary">
              {t("knowledgeNetwork.dataPermissionIdentitySource")} ·{" "}
              {t(
                mapping.namespace.source === "local"
                  ? "knowledgeNetwork.dataPermissionLocal"
                  : "knowledgeNetwork.dataPermissionSso",
              )}
            </Typography.Text>
          </div>

          {!storedMapping && editorKind === "settings" && (
            <AppButton disabled={!editable} onClick={() => replaceMapping(mapping)}>
              {t("knowledgeNetwork.dataPermissionRevalidate")}
            </AppButton>
          )}
          {mapping.model_version !== model.model_version && (
            <Alert
              type="warning"
              message={t("knowledgeNetwork.dataPermissionModelChanged")}
              action={
                <AppButton
                  disabled={!editable || !model.model_version}
                  onClick={() =>
                    replaceMapping({ ...mapping, model_version: model.model_version ?? "" })
                  }
                >
                  {t("knowledgeNetwork.dataPermissionRevalidate")}
                </AppButton>
              }
            />
          )}
          {(section === "row" || unmatchedDimensions.length > 0) && (
            <section className={styles.section}>
              <BusinessFormSectionTitle
                title={t("knowledgeNetwork.dataPermissionDimension")}
                hint={t("knowledgeNetwork.dataPermissionDimensionHint")}
              />
              <Table
                className={styles.table}
                size="small"
                pagination={false}
                rowKey="dimension"
                dataSource={Object.entries(mapping.dimensions).map(([dimension, value]) => ({
                  dimension,
                  ...value,
                }))}
                columns={[
                  {
                    title: t("knowledgeNetwork.dataPermissionDimension"),
                    render: (_, row) => dimensionLabel(row.dimension),
                  },
                  {
                    title: t("knowledgeNetwork.dataPermissionProperty"),
                    render: (_, row) => propertyName(row.property),
                  },
                  {
                    title: t("knowledgeNetwork.dataPermissionIdentity"),
                    render: (_, row) =>
                      t(`knowledgeNetwork.dataPermissionIdentities.${row.identity}`),
                  },
                  {
                    title: t("knowledgeNetwork.dataPermissionExecutionMode"),
                    render: (_, row) =>
                      row.relation_path ? (
                        <Space direction="vertical" size={0}>
                          {t("knowledgeNetwork.dataPermissionRelationPath")}
                          <span>
                            {t(
                              row.relation_path.strategy === "same_source"
                                ? "knowledgeNetwork.dataPermissionSameSourceStrategy"
                                : "knowledgeNetwork.dataPermissionAutoStrategy",
                            )}
                          </span>
                          <span>
                            {objectName(row.relation_path.start_object_type_id)} ·{" "}
                            {row.relation_path.start_property}
                          </span>
                          <span>
                            {row.relation_path.edges
                              .map(
                                (edge) =>
                                  `${edge.direction === "forward" ? "→" : "←"} ${relationName(edge.relation_type_id)}`,
                              )
                              .join(" ")}
                          </span>
                        </Space>
                      ) : (
                        t("knowledgeNetwork.dataPermissionDirect")
                      ),
                  },
                  {
                    title: t("common.actions"),
                    width: 80,
                    render: (_, row) => (
                      <AppButton
                        type="text"
                        icon={<DeleteOutlined />}
                        aria-label={t("common.delete")}
                        disabled={!editable}
                        onClick={() => {
                          const dimensions = { ...mapping.dimensions };
                          delete dimensions[row.dimension];
                          replaceMapping({ ...mapping, dimensions });
                        }}
                      />
                    ),
                  },
                ]}
              />
              <Collapse
                size="small"
                activeKey={dimensionEditorOpen ? ["dimension"] : []}
                onChange={(keys) => setDimensionEditorOpen(keys.includes("dimension"))}
                items={[
                  {
                    key: "dimension",
                    label: t("knowledgeNetwork.dataPermissionConfigureDimension"),
                    children: (
                      <div className={styles.ruleGroup}>
                        <div className={styles.fields}>
                          <Form.Item
                            label={t("knowledgeNetwork.dataPermissionDimension")}
                            required
                            htmlFor="permission-dimension-name"
                          >
                            <Select
                              id="permission-dimension-name"
                              disabled={!editable}
                              value={customDimension ? "__custom__" : dimensionName || undefined}
                              onChange={(value) => {
                                setCustomDimension(value === "__custom__");
                                setDimensionName(value === "__custom__" ? "" : value);
                              }}
                              options={[
                                ...[
                                  ...new Set([
                                    "department",
                                    "organization",
                                    "owner",
                                    ...Object.keys(mapping.dimensions),
                                    ...sectionTemplates.flatMap((template) =>
                                      (template.rows?.groups ?? [])
                                        .flat()
                                        .map((condition) => condition.dimension),
                                    ),
                                    ...(dimensionName ? [dimensionName] : []),
                                  ]),
                                ].map((value) => ({ value, label: dimensionLabel(value) })),
                                {
                                  value: "__custom__",
                                  label: t("knowledgeNetwork.dataPermissionNewDimension"),
                                },
                              ]}
                              placeholder={t("knowledgeNetwork.dataPermissionChooseDimension")}
                            />
                            {customDimension && (
                              <Input
                                disabled={!editable}
                                value={dimensionName}
                                onChange={(event) => setDimensionName(event.target.value)}
                                placeholder={t("knowledgeNetwork.dataPermissionDimension")}
                              />
                            )}
                          </Form.Item>
                          <Form.Item
                            label={t("knowledgeNetwork.dataPermissionProperty")}
                            required
                            htmlFor="permission-dimension-property"
                          >
                            <Select
                              id="permission-dimension-property"
                              disabled={!editable}
                              value={dimensionProperty}
                              onChange={setDimensionProperty}
                              options={exactFields}
                              placeholder={t("knowledgeNetwork.dataPermissionProperty")}
                            />
                          </Form.Item>
                          <Form.Item
                            label={t("knowledgeNetwork.dataPermissionIdentity")}
                            required
                            htmlFor="permission-dimension-identity"
                          >
                            <Select
                              id="permission-dimension-identity"
                              disabled={!editable}
                              value={dimensionIdentity}
                              onChange={setDimensionIdentity}
                              options={(
                                [
                                  "user_id",
                                  "department_id",
                                  "department_code",
                                  "organization_id",
                                  "external_user_id",
                                  "external_department_id",
                                ] as DimensionIdentity[]
                              )
                                .filter((value) =>
                                  mapping.namespace.source === "local"
                                    ? !value.startsWith("external_")
                                    : value !== "department_code",
                                )
                                .map((value) => ({
                                  value,
                                  label: t(`knowledgeNetwork.dataPermissionIdentities.${value}`),
                                }))}
                              aria-label={t("knowledgeNetwork.dataPermissionIdentity")}
                            />
                          </Form.Item>
                          <Form.Item
                            label={t("knowledgeNetwork.dataPermissionExecutionMode")}
                            required
                            htmlFor="permission-dimension-mode"
                          >
                            <Select
                              id="permission-dimension-mode"
                              disabled={!editable}
                              value={dimensionMode}
                              onChange={setDimensionMode}
                              options={[
                                {
                                  value: "direct",
                                  label: t("knowledgeNetwork.dataPermissionDirect"),
                                },
                                {
                                  value: "relation_path",
                                  label: t("knowledgeNetwork.dataPermissionRelationPath"),
                                },
                              ]}
                            />
                          </Form.Item>
                        </div>
                        {dimensionMode === "relation_path" && (
                          <Space direction="vertical" style={{ width: "100%" }}>
                            {relationLoadFailed && (
                              <Alert
                                type="warning"
                                message={t("knowledgeNetwork.dataPermissionLoadModelFailed")}
                                action={
                                  <AppButton onClick={() => setRelationRetry((n) => n + 1)}>
                                    {t("knowledgeNetwork.dataPermissionRetry")}
                                  </AppButton>
                                }
                              />
                            )}
                            <div className={`${styles.fields} ${styles.compactFields}`}>
                              <Form.Item
                                label={t("knowledgeNetwork.dataPermissionStartObject")}
                                required
                                htmlFor="permission-path-source"
                              >
                                <Select
                                  id="permission-path-source"
                                  showSearch
                                  optionFilterProp="label"
                                  disabled={!editable}
                                  value={relationPath.start_object_type_id || undefined}
                                  placeholder={t("knowledgeNetwork.dataPermissionStartObject")}
                                  options={
                                    networkSchema?.objectTypes.map((object) => ({
                                      value: object.id,
                                      label: object.name,
                                    })) ?? []
                                  }
                                  onChange={(start_object_type_id) =>
                                    setRelationPath({
                                      ...relationPath,
                                      start_object_type_id,
                                      start_property: "",
                                      edges: [{ relation_type_id: "", direction: "forward" }],
                                    })
                                  }
                                />
                              </Form.Item>
                              <Form.Item
                                label={t("knowledgeNetwork.dataPermissionStartProperty")}
                                required
                                htmlFor="permission-path-source-property"
                              >
                                <Select
                                  id="permission-path-source-property"
                                  showSearch
                                  optionFilterProp="label"
                                  disabled={!editable || !sourceModel?.published}
                                  value={relationPath.start_property || undefined}
                                  placeholder={t("knowledgeNetwork.dataPermissionStartProperty")}
                                  options={Object.entries(sourceModel?.properties ?? {})
                                    .filter(
                                      ([, prop]) =>
                                        prop.exact_filterable && prop.type !== "boolean",
                                    )
                                    .map(([value, prop]) => ({
                                      value,
                                      label: prop.display_name || value,
                                    }))}
                                  onChange={(start_property) => {
                                    const start_type =
                                      sourceModel?.properties[start_property]?.type;
                                    if (start_type === "string" || start_type === "integer")
                                      setRelationPath({
                                        ...relationPath,
                                        start_property,
                                        start_type,
                                      });
                                  }}
                                />
                              </Form.Item>
                            </div>
                            {relationPath.edges.map((edge, index) => {
                              const current = pathNodes[index];
                              const options = (networkSchema?.relationTypes ?? []).flatMap(
                                (relation) => [
                                  ...(relation.sourceId === current
                                    ? [
                                        {
                                          value: `forward:${relation.id}`,
                                          label: `${objectName(current)} — ${relation.name} → ${objectName(relation.targetId)}`,
                                        },
                                      ]
                                    : []),
                                  ...(relation.targetId === current
                                    ? [
                                        {
                                          value: `reverse:${relation.id}`,
                                          label: `${objectName(current)} ← ${relation.name} — ${objectName(relation.sourceId)}`,
                                        },
                                      ]
                                    : []),
                                ],
                              );
                              return (
                                <div key={index} className={styles.edgeRow}>
                                  <Form.Item
                                    label={t("knowledgeNetwork.dataPermissionRelationId")}
                                    required
                                  >
                                    <Select
                                      showSearch
                                      optionFilterProp="label"
                                      aria-label={t("knowledgeNetwork.dataPermissionRelationId")}
                                      disabled={!editable || !current}
                                      placeholder={t("knowledgeNetwork.dataPermissionRelationId")}
                                      value={
                                        edge.relation_type_id
                                          ? `${edge.direction}:${edge.relation_type_id}`
                                          : undefined
                                      }
                                      options={options}
                                      onChange={(value) => {
                                        const [direction, ...id] = value.split(":");
                                        setRelationPath({
                                          ...relationPath,
                                          edges: [
                                            ...relationPath.edges.slice(0, index),
                                            {
                                              direction:
                                                direction === "reverse" ? "reverse" : "forward",
                                              relation_type_id: id.join(":"),
                                            },
                                          ],
                                        });
                                      }}
                                    />
                                  </Form.Item>
                                  <AppButton
                                    type="text"
                                    icon={<DeleteOutlined />}
                                    aria-label={t("common.delete")}
                                    disabled={!editable || relationPath.edges.length === 1}
                                    onClick={() =>
                                      setRelationPath({
                                        ...relationPath,
                                        edges: relationPath.edges.slice(0, index).length
                                          ? relationPath.edges.slice(0, index)
                                          : [{ relation_type_id: "", direction: "forward" }],
                                      })
                                    }
                                  />
                                </div>
                              );
                            })}
                            <AppButton
                              icon={<PlusOutlined />}
                              disabled={
                                !editable ||
                                relationPath.edges.length >= 3 ||
                                relationPath.edges.some((edge) => !edge.relation_type_id)
                              }
                              onClick={() =>
                                setRelationPath({
                                  ...relationPath,
                                  edges: [
                                    ...relationPath.edges,
                                    { relation_type_id: "", direction: "forward" },
                                  ],
                                })
                              }
                            >
                              {t("knowledgeNetwork.dataPermissionAddHop")}
                            </AppButton>
                            <Typography.Text type="secondary">
                              {t("knowledgeNetwork.dataPermissionRelationPathPreview")} ·{" "}
                              {pathNodes[0]
                                ? objectName(pathNodes[0])
                                : t("knowledgeNetwork.dataPermissionStartObject")}
                              {relationPath.edges
                                .map((edge, index) =>
                                  pathNodes[index + 1]
                                    ? ` ${edge.direction === "forward" ? "→" : "←"} ${relationName(edge.relation_type_id)} · ${objectName(pathNodes[index + 1])}`
                                    : "",
                                )
                                .join("")}
                              {!relationComplete &&
                                ` · ${t("knowledgeNetwork.dataPermissionRelationTarget", { name: objectName(targetId) })}`}
                            </Typography.Text>
                            <Collapse
                              size="small"
                              items={[
                                {
                                  key: "strategy",
                                  label: t("knowledgeNetwork.dataPermissionRelationAdvanced"),
                                  children: (
                                    <Form.Item
                                      label={t("knowledgeNetwork.dataPermissionRelationStrategy")}
                                    >
                                      <Select
                                        disabled={!editable}
                                        value={relationPath.strategy ?? "auto"}
                                        onChange={(strategy) =>
                                          setRelationPath({ ...relationPath, strategy })
                                        }
                                        aria-label={t(
                                          "knowledgeNetwork.dataPermissionRelationStrategy",
                                        )}
                                        options={[
                                          {
                                            value: "auto",
                                            label: t("knowledgeNetwork.dataPermissionAutoStrategy"),
                                          },
                                          {
                                            value: "same_source",
                                            label: t(
                                              "knowledgeNetwork.dataPermissionSameSourceStrategy",
                                            ),
                                          },
                                        ]}
                                      />
                                    </Form.Item>
                                  ),
                                },
                              ]}
                            />
                          </Space>
                        )}
                        <AppButton
                          disabled={
                            !editable ||
                            !dimensionName ||
                            !dimensionProperty ||
                            (dimensionMode === "relation_path" && !relationComplete)
                          }
                          icon={<PlusOutlined />}
                          className={styles.addAction}
                          onClick={() => void addDimension()}
                        >
                          {t(
                            editorKind === "authorization" &&
                              ruleMode === "custom" &&
                              dimensionMode === "relation_path"
                              ? "knowledgeNetwork.dataPermissionApplyRelation"
                              : "knowledgeNetwork.dataPermissionAddDimension",
                          )}
                        </AppButton>
                      </div>
                    ),
                  },
                ]}
              />
            </section>
          )}
          {section === "column" && (
            <Collapse
              size="small"
              activeKey={categoriesOpen ? ["categories"] : []}
              onChange={(keys) => setCategoriesOpen(keys.includes("categories"))}
              items={[
                {
                  key: "categories",
                  label: t("knowledgeNetwork.dataPermissionCategory"),
                  children: (
                    <Table
                      className={styles.table}
                      size="small"
                      pagination={{ pageSize: 8 }}
                      rowKey="name"
                      dataSource={Object.keys(model.all_properties ?? {}).map((name) => ({
                        name,
                      }))}
                      columns={[
                        {
                          title: t("knowledgeNetwork.dataPermissionProperty"),
                          render: (_, row) => propertyName(row.name),
                        },
                        {
                          title: t("knowledgeNetwork.dataPermissionCategory"),
                          render: (_, row) => (
                            <Input
                              aria-label={t("knowledgeNetwork.dataPermissionCategory")}
                              placeholder={t("knowledgeNetwork.dataPermissionCategory")}
                              disabled={!editable}
                              value={mapping.property_categories[row.name] ?? ""}
                              onChange={(event) =>
                                updatePropertyCategory(row.name, event.target.value)
                              }
                            />
                          ),
                        },
                      ]}
                    />
                  ),
                },
              ]}
            />
          )}
          <Collapse
            size="small"
            activeKey={advancedMappingOpen ? ["identity"] : []}
            onChange={(keys) => setAdvancedMappingOpen(keys.includes("identity"))}
            items={[
              {
                key: "identity",
                label: t("knowledgeNetwork.dataPermissionAdvancedMatching"),
                children: (
                  <Space direction="vertical" style={{ width: "100%" }}>
                    <div className={`${styles.fields} ${styles.singleField}`}>
                      <Form.Item
                        label={t("knowledgeNetwork.dataPermissionIdentitySource")}
                        htmlFor="permission-identity-source"
                        required
                        tooltip={{
                          title: t("knowledgeNetwork.dataPermissionSourceHelp"),
                          icon: <QuestionCircleOutlined />,
                        }}
                      >
                        <Select<"local" | "sso">
                          id="permission-identity-source"
                          aria-label={t("knowledgeNetwork.dataPermissionIdentitySource")}
                          disabled={!editable}
                          value={mapping.namespace.source}
                          options={[
                            { value: "local", label: t("knowledgeNetwork.dataPermissionLocal") },
                            { value: "sso", label: t("knowledgeNetwork.dataPermissionSso") },
                          ]}
                          onChange={(source) => {
                            setRebind({});
                            setRootId("");
                            setOrganizationId("");
                            setSubjectId("");
                            setPositionLimit(undefined);
                            setDimensionIdentity("department_id");
                            replaceMapping({ ...mapping, namespace: { source } });
                          }}
                        />
                      </Form.Item>
                    </div>
                    {mapping.namespace.source === "sso" && (
                      <PermissionExternalIdentityFields
                        namespace={mapping.namespace}
                        disabled={!editable}
                        onChange={(namespace) => {
                          setRebind({});
                          setRootId("");
                          setSubjectId("");
                          setPositionLimit(undefined);
                          replaceMapping({ ...mapping, namespace });
                        }}
                      />
                    )}
                    <Collapse
                      size="small"
                      activeKey={organizationMappingOpen ? ["organization"] : []}
                      onChange={(keys) => setOrganizationMappingOpen(keys.includes("organization"))}
                      items={[
                        {
                          key: "organization",
                          label: t("knowledgeNetwork.dataPermissionOrganizationMapping"),
                          children: (
                            <Space direction="vertical" style={{ width: "100%" }} size={8}>
                              <div className={`${styles.fields} ${styles.compactFields}`}>
                                <Form.Item
                                  label={t("knowledgeNetwork.dataPermissionRootId")}
                                  required
                                  tooltip={{
                                    title: t("knowledgeNetwork.dataPermissionOrgHelp"),
                                    icon: <QuestionCircleOutlined />,
                                  }}
                                >
                                  <PermissionDirectoryPicker
                                    namespace={mapping.namespace}
                                    kind="department"
                                    root
                                    disabled={!editable}
                                    value={rootId}
                                    onChange={setRootId}
                                  />
                                </Form.Item>
                                <Form.Item
                                  label={t("knowledgeNetwork.dataPermissionOrganizationId")}
                                  required
                                  htmlFor="permission-business-organization"
                                >
                                  <Input
                                    id="permission-business-organization"
                                    disabled={!editable}
                                    value={organizationId}
                                    placeholder={t("knowledgeNetwork.dataPermissionOrganizationId")}
                                    onChange={(event) => setOrganizationId(event.target.value)}
                                  />
                                </Form.Item>
                              </div>
                              <AppButton
                                icon={<PlusOutlined />}
                                disabled={!editable || !rootId.trim() || !organizationId.trim()}
                                onClick={() => {
                                  replaceMapping({
                                    ...mapping,
                                    namespace: {
                                      ...mapping.namespace,
                                      organization_roots: {
                                        ...mapping.namespace.organization_roots,
                                        [rootId]: organizationId,
                                      },
                                    },
                                  });
                                  setRootId("");
                                  setOrganizationId("");
                                }}
                              >
                                {t("knowledgeNetwork.dataPermissionAdd")}
                              </AppButton>
                              {!!Object.keys(mapping.namespace.organization_roots ?? {}).length && (
                                <Table
                                  size="small"
                                  pagination={false}
                                  className={styles.table}
                                  rowKey="root"
                                  dataSource={Object.entries(
                                    mapping.namespace.organization_roots ?? {},
                                  ).map(([root, organization]) => ({ root, organization }))}
                                  columns={[
                                    {
                                      title: t("knowledgeNetwork.dataPermissionRootId"),
                                      render: (_, row) => (
                                        <PermissionRecipientLabel
                                          subject={{ type: "department", id: row.root }}
                                          source={mapping.namespace.source}
                                          namespace={mapping.namespace}
                                          showType={false}
                                        />
                                      ),
                                    },
                                    {
                                      title: t("knowledgeNetwork.dataPermissionOrganizationId"),
                                      dataIndex: "organization",
                                    },
                                    {
                                      title: t("common.actions"),
                                      width: 80,
                                      render: (_, row) => (
                                        <Tooltip title={t("common.delete")}>
                                          <AppButton
                                            type="text"
                                            icon={<DeleteOutlined />}
                                            aria-label={t("common.delete")}
                                            disabled={!editable}
                                            onClick={() => {
                                              const roots = {
                                                ...mapping.namespace.organization_roots,
                                              };
                                              delete roots[row.root];
                                              replaceMapping({
                                                ...mapping,
                                                namespace: {
                                                  ...mapping.namespace,
                                                  organization_roots: roots,
                                                },
                                              });
                                            }}
                                          />
                                        </Tooltip>
                                      ),
                                    },
                                  ]}
                                />
                              )}
                            </Space>
                          ),
                        },
                      ]}
                    />
                    {!!staleNamespaceBindings.length && (
                      <Space direction="vertical" style={{ width: "100%" }}>
                        <Alert
                          type="warning"
                          message={t("knowledgeNetwork.dataPermissionRebind")}
                        />
                        {staleNamespaceBindings.map((binding) => {
                          const memberSubject =
                            binding.subject.type === "department" ||
                            binding.subject.type === "organization" ||
                            binding.subject.type === "position";
                          const selected = rebind[binding.id] ?? {};
                          return (
                            <Card
                              key={binding.id}
                              size="small"
                              title={
                                config?.templates.find(
                                  (template) => template.id === binding.template_id,
                                )?.name ?? binding.template_id
                              }
                            >
                              <Space direction="vertical" style={{ width: "100%" }}>
                                <PermissionRecipientLabel
                                  subject={binding.subject}
                                  source={binding.namespace?.source}
                                  namespace={binding.namespace}
                                />
                                {memberSubject && (
                                  <PermissionDirectoryPicker
                                    namespace={mapping.namespace}
                                    kind={
                                      binding.subject.type as
                                        "department" | "organization" | "position"
                                    }
                                    value={selected.subject ?? ""}
                                    onChange={(subject) =>
                                      setRebind((current) => ({
                                        ...current,
                                        [binding.id]: { ...current[binding.id], subject },
                                      }))
                                    }
                                    disabled={!editable}
                                  />
                                )}
                                {binding.limit && (
                                  <PermissionDirectoryPicker
                                    namespace={mapping.namespace}
                                    kind={binding.limit.type as "department" | "organization"}
                                    value={selected.limit ?? ""}
                                    onChange={(limit) =>
                                      setRebind((current) => ({
                                        ...current,
                                        [binding.id]: { ...current[binding.id], limit },
                                      }))
                                    }
                                    disabled={!editable}
                                  />
                                )}
                                <AppButton
                                  disabled={
                                    !editable ||
                                    (memberSubject && !selected.subject) ||
                                    (!!binding.limit && !selected.limit)
                                  }
                                  onClick={() => {
                                    if (!config) return;
                                    const { source, provider_id, system_key, organization } =
                                      mapping.namespace;
                                    edit({
                                      ...config,
                                      bindings: replaceObjectBinding(
                                        config.bindings,
                                        objectTypeRef,
                                        binding.id,
                                        {
                                          ...binding,
                                          id:
                                            binding.object_type_refs.length === 1
                                              ? binding.id
                                              : randomUUID(),
                                          object_type_refs: [objectTypeRef],
                                          namespace: {
                                            source,
                                            provider_id,
                                            system_key,
                                            organization,
                                          },
                                          subject: memberSubject
                                            ? { ...binding.subject, id: selected.subject! }
                                            : binding.subject,
                                          limit: binding.limit
                                            ? { ...binding.limit, id: selected.limit! }
                                            : undefined,
                                        },
                                      ),
                                    });
                                  }}
                                >
                                  {t("knowledgeNetwork.dataPermissionRebindApply")}
                                </AppButton>
                              </Space>
                            </Card>
                          );
                        })}
                      </Space>
                    )}
                    {section === "row" && (
                      <Collapse
                        size="small"
                        defaultActiveKey={
                          mapping.mixed_source || mapping.namespace_filters?.length
                            ? ["data-source"]
                            : []
                        }
                        items={[
                          {
                            key: "data-source",
                            label: t("knowledgeNetwork.dataPermissionDataSource"),
                            children: (
                              <Space direction="vertical" style={{ width: "100%" }}>
                                <Form.Item>
                                  <Checkbox
                                    disabled={!editable}
                                    checked={mapping.mixed_source ?? false}
                                    onChange={(event) =>
                                      replaceMapping({
                                        ...mapping,
                                        mixed_source: event.target.checked,
                                      })
                                    }
                                  >
                                    {t("knowledgeNetwork.dataPermissionMixedSource")}
                                  </Checkbox>
                                </Form.Item>
                                <div className={`${styles.fields} ${styles.compactFields}`}>
                                  <Form.Item
                                    label={t("knowledgeNetwork.dataPermissionSourceField")}
                                    htmlFor="permission-source-field"
                                  >
                                    <Select
                                      id="permission-source-field"
                                      disabled={!editable}
                                      value={namespaceProperty}
                                      onChange={setNamespaceProperty}
                                      options={exactFields}
                                      placeholder={t("knowledgeNetwork.dataPermissionSourceField")}
                                    />
                                  </Form.Item>
                                  <Form.Item
                                    label={t("knowledgeNetwork.dataPermissionSourceValue")}
                                    htmlFor="permission-source-value"
                                  >
                                    <Input
                                      id="permission-source-value"
                                      disabled={!editable}
                                      value={namespaceValue}
                                      onChange={(event) => setNamespaceValue(event.target.value)}
                                      placeholder={t("knowledgeNetwork.dataPermissionSourceValue")}
                                    />
                                  </Form.Item>
                                </div>
                                <Space wrap>
                                  <AppButton
                                    icon={<PlusOutlined />}
                                    disabled={!editable || !namespaceProperty || !namespaceValue}
                                    onClick={() => {
                                      if (!namespaceProperty) return;
                                      const type = model.properties[namespaceProperty]?.type;
                                      if (type !== "string" && type !== "integer") return;
                                      replaceMapping({
                                        ...mapping,
                                        namespace_filters: [
                                          ...(mapping.namespace_filters ?? []).filter(
                                            (filter) => filter.property !== namespaceProperty,
                                          ),
                                          {
                                            property: namespaceProperty,
                                            type,
                                            value: namespaceValue,
                                          },
                                        ],
                                      });
                                      setNamespaceValue("");
                                    }}
                                  >
                                    {t("knowledgeNetwork.dataPermissionAdd")}
                                  </AppButton>
                                  {mapping.namespace_filters?.map((filter) => (
                                    <Tag
                                      key={filter.property}
                                      closable={editable}
                                      onClose={() =>
                                        replaceMapping({
                                          ...mapping,
                                          namespace_filters: mapping.namespace_filters?.filter(
                                            (item) => item.property !== filter.property,
                                          ),
                                        })
                                      }
                                    >
                                      {propertyName(filter.property)} = {filter.value}
                                    </Tag>
                                  ))}
                                </Space>
                              </Space>
                            ),
                          },
                        ]}
                      />
                    )}
                    {storedMapping && editorKind === "settings" && (
                      <AppButton
                        type="link"
                        danger
                        disabled={!editable}
                        icon={<DeleteOutlined />}
                        onClick={() => {
                          if (!config) return;
                          edit({
                            ...config,
                            objects: config.objects.filter(
                              (object) => object.object_type_ref !== objectTypeRef,
                            ),
                            bindings: config.bindings
                              .map((binding) => ({
                                ...binding,
                                object_type_refs: binding.object_type_refs.filter(
                                  (ref) => ref !== objectTypeRef,
                                ),
                              }))
                              .filter((binding) => binding.object_type_refs.length > 0),
                          });
                        }}
                      >
                        {t("knowledgeNetwork.dataPermissionRemoveMapping")}
                      </AppButton>
                    )}
                  </Space>
                ),
              },
            ]}
          />
        </Space>
      )}
    </Card>
  );
  const activeBindings =
    config?.bindings.filter(
      (binding) =>
        binding.object_type_refs.includes(objectTypeRef) &&
        sectionTemplates.some((template) => template.id === binding.template_id),
    ) ?? [];
  const automaticRows: PermissionListRow[] = activeBindings.map((row) => {
    const template = sectionTemplates.find((item) => item.id === row.template_id);
    const activeBinding = published.configuration.bindings.find(
      (binding) => binding.id === row.id && binding.object_type_refs.includes(objectTypeRef),
    );
    const pending =
      JSON.stringify(activeBinding) !== JSON.stringify(row) ||
      JSON.stringify(
        published.configuration.templates.find((item) => item.id === row.template_id),
      ) !== JSON.stringify(template) ||
      JSON.stringify(
        published.configuration.objects.find((item) => item.object_type_ref === objectTypeRef),
      ) !== JSON.stringify(storedMapping);
    return {
      id: `automatic:${row.id}`,
      subjectType: row.subject.type,
      subjectId: row.subject.id,
      mode: "automatic",
      status: (
        <Space direction="vertical" size={2}>
          {pending && (
            <Tag color="orange">{t("knowledgeNetwork.dataPermissionPendingPublish")}</Tag>
          )}
          {template?.stopped ? (
            <Tag>{t("knowledgeNetwork.dataPermissionStopped")}</Tag>
          ) : section !== "base" &&
            !(section === "row" ? storedMapping?.row_managed : storedMapping?.column_managed) ? (
            <Tag>{t("knowledgeNetwork.dataPermissionNotEnabled")}</Tag>
          ) : !pending ? (
            <Tag color="green">{t("knowledgeNetwork.dataPermissionActivePublished")}</Tag>
          ) : null}
        </Space>
      ),
      subject: (
        <Space direction="vertical" size={2}>
          <PermissionRecipientLabel
            subject={row.subject}
            source={row.namespace?.source}
            namespace={row.namespace}
          />
          {row.subject.descendants && (
            <Typography.Text type="secondary">
              {t("knowledgeNetwork.dataPermissionDescendants")}
            </Typography.Text>
          )}
          {row.limit && (
            <Typography.Text type="secondary">
              <PermissionRecipientLabel
                subject={row.limit}
                source={row.namespace?.source}
                namespace={row.namespace}
              />
            </Typography.Text>
          )}
        </Space>
      ),
      rule: (
        <Space direction="vertical" size={2}>
          <Typography.Text>{describeRule(template) || row.template_id}</Typography.Text>
          <Typography.Text type="secondary">
            {template?.name === describeRule(template) ? "" : template?.name}{" "}
          </Typography.Text>
        </Space>
      ),
      matching: section === "row" ? describeMatching(template) : undefined,
      actions: (
        <Space>
          <AppButton
            type="link"
            disabled={!editable}
            onClick={() => openEditor("authorization", row)}
          >
            {t("common.edit")}
          </AppButton>
          <AppButton
            type="link"
            danger
            disabled={!editable}
            onClick={() => {
              if (!config) return;
              void modal.confirm({
                title: t("knowledgeNetwork.dataPermissionDeleteAuthorization"),
                content: t("knowledgeNetwork.dataPermissionDeleteAuthorizationHint"),
                onOk: () =>
                  edit({
                    ...config,
                    bindings: replaceObjectBinding(config.bindings, objectTypeRef, row.id),
                  }),
              });
            }}
          >
            {t("common.delete")}
          </AppButton>
        </Space>
      ),
    };
  });
  // Published rules removed from the editable draft still apply until publication.
  for (const binding of published.configuration.bindings) {
    if (
      !binding.object_type_refs.includes(objectTypeRef) ||
      activeBindings.some((row) => row.id === binding.id)
    )
      continue;
    const template = published.configuration.templates.find(
      (item) => item.id === binding.template_id,
    );
    if (
      !template ||
      !(section === "base"
        ? template.base_operations?.length
        : section === "row"
          ? template.rows
          : template.columns)
    )
      continue;
    automaticRows.push({
      id: `removed:${binding.id}`,
      mode: "automatic",
      subjectType: binding.subject.type,
      subjectId: binding.subject.id,
      subject: (
        <PermissionRecipientLabel
          subject={binding.subject}
          source={binding.namespace?.source}
          namespace={binding.namespace}
        />
      ),
      rule: describeRule(template) || template.name,
      status: <Tag color="orange">{t("knowledgeNetwork.dataPermissionPendingRemoval")}</Tag>,
      actions: null,
    });
  }
  const selectedSectionEnabled =
    section === "base" || (section === "row" ? mapping?.row_managed : mapping?.column_managed);
  return (
    <Form layout="vertical" colon={false} className={`${businessStyles.form} ${styles.panel}`}>
      <div className={styles.grantToolbar}>
        <Space wrap>
          <AppButton
            type="primary"
            icon={<PlusOutlined />}
            disabled={(!editable || !mapping) && !canWriteManualUser && !canWriteManualRole}
            onClick={() => {
              setGrantMethod(canWriteManualUser || canWriteManualRole ? "manual" : "automatic");
              setMethodPickerOpen(true);
            }}
          >
            {t("knowledgeNetwork.dataPermissionAddAuthorization")}
          </AppButton>
          <AppButton disabled={!canWrite || busy} onClick={() => openEditor("settings")}>
            {t("knowledgeNetwork.dataPermissionMapping")}
          </AppButton>
          <AppButton
            type="link"
            onClick={() =>
              window.open(
                `${import.meta.env.BASE_URL}system/authorizations?tab=templates`,
                "_blank",
                "noopener",
              )
            }
          >
            {t("knowledgeNetwork.dataPermissionGlobalTemplates")}
          </AppButton>
          {section !== "base" && mapping && (
            <Checkbox
              checked={selectedSectionEnabled}
              disabled={!editable}
              onChange={(event) =>
                replaceMapping({
                  ...mapping,
                  ...(section === "row"
                    ? { row_managed: event.target.checked }
                    : { column_managed: event.target.checked }),
                })
              }
            >
              {t(
                section === "row"
                  ? "knowledgeNetwork.dataPermissionManageRows"
                  : "knowledgeNetwork.dataPermissionManageColumns",
              )}
            </Checkbox>
          )}
        </Space>
        <div className={styles.grantSecondaryActions}>
          <Space wrap>
            <AppButton
              disabled={!editable || !dirty}
              loading={busy}
              onClick={() => void saveDraft()}
            >
              {t("knowledgeNetwork.dataPermissionSaveDraft")}
            </AppButton>
            <AppButton
              disabled={!editable || dirty || !hasPendingPermissionDraft(draft, published)}
              onClick={publish}
            >
              {t("knowledgeNetwork.dataPermissionPublish")}
            </AppButton>
          </Space>
          <div className={styles.previewControls}>
            <Form.Item className={styles.previewField}>
              <GrantableUserPicker
                ariaLabel={t("knowledgeNetwork.dataPermissionPreviewUser")}
                placeholder={t("knowledgeNetwork.dataPermissionPreviewUser")}
                resourceType="object_type"
                resourceId={objectTypeRef}
                initialUsers={users}
                disabled={busy}
                value={previewUser}
                onChange={setPreviewUser}
              />
            </Form.Item>
            <AppButton
              disabled={busy || dirty || !previewUser || !model.published}
              onClick={() => void runPreview()}
            >
              {t("knowledgeNetwork.dataPermissionPreview")}
            </AppButton>
          </div>
        </div>
      </div>
      {!mapping && config && (
        <Alert type="info" message={t("knowledgeNetwork.dataPermissionPublishModelFirst")} />
      )}
      <PermissionRuleList
        section={section}
        objectTypeRef={objectTypeRef}
        automaticRows={automaticRows}
        baseRows={manualRows}
        manualRevision={manualRevision}
        onEditManual={onEditManual}
        canWriteUser={canWriteManualUser}
        canWriteRole={canWriteManualRole}
        propertyName={propertyName}
      />
      <Modal
        open={methodPickerOpen}
        title={t("knowledgeNetwork.dataPermissionAddAuthorization")}
        centered
        width={500}
        onCancel={() => {
          setPendingGrantMethod(undefined);
          setMethodPickerOpen(false);
        }}
        onOk={() => {
          setPendingGrantMethod(grantMethod);
          setMethodPickerOpen(false);
        }}
        afterOpenChange={(open) => {
          if (open || !pendingGrantMethod) return;
          setPendingGrantMethod(undefined);
          if (pendingGrantMethod === "manual") onAddManual();
          else openEditor("authorization");
        }}
        okText={t("common.next")}
        cancelText={t("common.cancel")}
      >
        <Form layout="vertical" colon={false}>
          <Form.Item label={t("knowledgeNetwork.dataPermissionGrantMethod")} required>
            <Radio.Group
              value={grantMethod}
              onChange={(event) =>
                setGrantMethod(event.target.value === "automatic" ? "automatic" : "manual")
              }
            >
              <Space direction="vertical">
                <Radio value="manual" disabled={!canWriteManualUser && !canWriteManualRole}>
                  {t("knowledgeNetwork.dataPermissionManualRule")}
                </Radio>
                <Radio value="automatic" disabled={!editable || !mapping}>
                  {t("knowledgeNetwork.dataPermissionAutomaticRule")}
                </Radio>
              </Space>
            </Radio.Group>
          </Form.Item>
        </Form>
      </Modal>
      <Modal
        open={editorKind === "authorization"}
        centered
        width={900}
        rootClassName={`${businessStyles.businessModal} ${styles.grantModal}`}
        title={t(
          originalBinding
            ? "knowledgeNetwork.dataPermissionEditAuthorization"
            : "knowledgeNetwork.dataPermissionAddAuthorization",
        )}
        maskClosable={false}
        destroyOnHidden
        cancelText={t("common.cancel")}
        okText={t("knowledgeNetwork.dataPermissionConfirmAuthorization")}
        onCancel={() => {
          if (!busy) closeEditor();
        }}
        closable={!busy}
        keyboard={!busy}
        onOk={() => {
          void confirmAuthorization();
        }}
        okButtonProps={{
          disabled:
            !editable ||
            !subjectId ||
            (subjectType === "position" &&
              (mapping?.namespace.source !== "sso" || (!!positionLimit && !positionLimit.id))) ||
            needsOrganizationMapping ||
            (ruleMode === "template"
              ? !selectedTemplate || unmatchedDimensions.length > 0
              : !customValid),
          loading: busy,
        }}
      >
        {editorError && editorKind === "authorization" && (
          <Alert type="error" message={editorError} />
        )}
        {mapping && editorKind === "authorization" && (
          <Form layout="vertical" colon={false} className={businessStyles.form}>
            <div className={styles.fields}>
              <Form.Item
                label={t("knowledgeNetwork.dataPermissionSubjectType")}
                required
                htmlFor="object-binding-subject-type"
              >
                <Select
                  id="object-binding-subject-type"
                  disabled={!editable}
                  value={subjectType}
                  onChange={(type) => {
                    setSubjectType(type);
                    setSubjectId("");
                    setPositionLimit(undefined);
                    setDescendants(false);
                  }}
                  options={(
                    ["user", "role", "department", "organization", "position"] as const
                  ).map((value) => ({
                    value,
                    disabled: value === "position" && mapping.namespace.source !== "sso",
                    label: t(`knowledgeNetwork.dataPermissionSubjects.${value}`),
                  }))}
                />
              </Form.Item>
              <Form.Item label={t("knowledgeNetwork.dataPermissionSubjectId")} required>
                {subjectType === "user" ? (
                  <GrantableUserPicker
                    ariaLabel={t("knowledgeNetwork.dataPermissionSubjectId")}
                    placeholder={t("knowledgeNetwork.dataPermissionSubjectId")}
                    resourceType="object_type"
                    resourceId={objectTypeRef}
                    initialUsers={users}
                    disabled={!editable}
                    value={subjectId || undefined}
                    onChange={(value) => setSubjectId(value ?? "")}
                  />
                ) : subjectType === "role" ? (
                  <GrantableRolePicker
                    ariaLabel={t("knowledgeNetwork.dataPermissionSubjectId")}
                    placeholder={t("knowledgeNetwork.dataPermissionSubjectId")}
                    resourceType="object_type"
                    resourceId={objectTypeRef}
                    initialRoles={roles}
                    disabled={!editable}
                    value={subjectId || undefined}
                    onChange={(value) => setSubjectId(value ?? "")}
                  />
                ) : (
                  <PermissionDirectoryPicker
                    namespace={mapping.namespace}
                    kind={subjectType}
                    disabled={!editable}
                    value={subjectId}
                    onChange={setSubjectId}
                  />
                )}
              </Form.Item>
            </div>
            {(subjectType === "department" || subjectType === "organization") && (
              <Form.Item>
                <Checkbox
                  checked={descendants}
                  disabled={!editable}
                  onChange={(event) => setDescendants(event.target.checked)}
                >
                  {t("knowledgeNetwork.dataPermissionDescendants")}
                </Checkbox>
              </Form.Item>
            )}

            {subjectType === "position" && (
              <PermissionPositionLimit
                namespace={mapping.namespace}
                value={positionLimit}
                onChange={setPositionLimit}
                disabled={!editable}
              />
            )}
            {subjectType !== "position" &&
              originalBinding?.subject.type !== "position" &&
              originalBinding?.limit && (
                <Form.Item label={t("knowledgeNetwork.dataPermissionMembershipLimit")}>
                  <PermissionRecipientLabel
                    subject={originalBinding.limit}
                    source={originalBinding.namespace?.source}
                    namespace={originalBinding.namespace}
                  />
                </Form.Item>
              )}
            {originalBinding &&
              (() => {
                const originalTemplate = config?.templates.find(
                  (item) => item.id === originalBinding.template_id,
                );
                return originalTemplate &&
                  [
                    !!originalTemplate.base_operations?.length,
                    !!originalTemplate.rows,
                    !!originalTemplate.columns,
                  ].filter(Boolean).length > 1 ? (
                  <Alert
                    type="warning"
                    message={t("knowledgeNetwork.dataPermissionCombinedBinding")}
                  />
                ) : null;
              })()}
            {section === "row" &&
              ruleMode === "custom" &&
              originalBinding &&
              (config?.templates.find((item) => item.id === originalBinding.template_id)?.rows
                ?.groups?.length ?? 0) > 1 && (
                <Alert type="info" message={t("knowledgeNetwork.dataPermissionComplexRuleHint")} />
              )}
            <Form.Item label={t("knowledgeNetwork.dataPermissionRule")}>
              <Radio.Group
                value={ruleMode}
                onChange={(event) =>
                  setRuleMode(event.target.value === "custom" ? "custom" : "template")
                }
              >
                <Radio value="template">{t("knowledgeNetwork.dataPermissionUseTemplate")}</Radio>
                <Radio value="custom">{t("knowledgeNetwork.dataPermissionCustomRule")}</Radio>
              </Radio.Group>
            </Form.Item>
            {ruleMode === "template" ? (
              <>
                <Form.Item
                  label={t("knowledgeNetwork.dataPermissionTemplate")}
                  required
                  htmlFor="object-binding-template"
                  tooltip={{
                    title: t("knowledgeNetwork.dataPermissionGrantScopeHint"),
                    icon: <QuestionCircleOutlined />,
                  }}
                >
                  <Select
                    id="object-binding-template"
                    disabled={!editable}
                    value={bindingTemplate}
                    onChange={setBindingTemplate}
                    showSearch
                    optionFilterProp="label"
                    placeholder={t("knowledgeNetwork.dataPermissionTemplateSelect")}
                    options={sectionTemplates.map((template) => ({
                      value: template.id,
                      label: template.stopped
                        ? `${template.name} (${t("knowledgeNetwork.dataPermissionStopped")})`
                        : template.name,
                    }))}
                  />
                </Form.Item>

                {selectedTemplate && (
                  <div className={styles.ruleSummary}>
                    <Typography.Text strong>{describeRule(selectedTemplate)}</Typography.Text>
                    {section === "row" && (
                      <Typography.Text type="secondary">
                        {describeMatching(selectedTemplate)}
                      </Typography.Text>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
                {section === "base" && (
                  <section className={styles.section}>
                    <BusinessFormSectionTitle
                      title={t("knowledgeNetwork.propertyAuthorizationTabBase")}
                      hint={t("knowledgeNetwork.dataPermissionBaseHint")}
                    />
                    <Checkbox.Group
                      disabled={!editable}
                      value={baseOperations}
                      options={basePermissionOperations.map((operation) => ({
                        value: operation,
                        label: t(`knowledgeNetwork.dataPermissionBaseOperations.${operation}`),
                      }))}
                      onChange={(operations) => {
                        const selected = operations;
                        setBaseOperations(
                          (selected.includes("modify") || selected.includes("delete")) &&
                            !selected.includes("view_detail")
                            ? ["view_detail", ...selected]
                            : selected,
                        );
                      }}
                    />
                  </section>
                )}
                {section === "row" && (
                  <>
                    <Form.Item label={t("knowledgeNetwork.dataPermissionConditionScope")}>
                      <Select
                        id="auto-grant-row-scope"
                        value={simpleScope}
                        disabled={!editable || multipleConditions}
                        onChange={selectScope}
                        options={[
                          ...(
                            [
                              "current_user",
                              "direct_departments",
                              "department_descendants",
                              "member_organizations",
                            ] as const
                          ).map((value) => ({
                            value,
                            label: t(`knowledgeNetwork.dataPermissionScopes.${value}`),
                          })),
                          { value: "all", label: t("knowledgeNetwork.dataPermissionAllRows") },
                        ]}
                      />
                    </Form.Item>
                    {!multipleConditions && simpleScope !== "all" && (
                      <>
                        <Form.Item label={t("knowledgeNetwork.dataPermissionExecutionMode")}>
                          <Radio.Group
                            value={simpleMatchMode}
                            onChange={(event) =>
                              setSimpleMatchMode(
                                event.target.value === "relation_path" ? "relation_path" : "direct",
                              )
                            }
                          >
                            <Radio value="direct">
                              {t("knowledgeNetwork.dataPermissionDirect")}
                            </Radio>
                            <Radio value="relation_path">
                              {t("knowledgeNetwork.dataPermissionRelationPath")}
                            </Radio>
                          </Radio.Group>
                        </Form.Item>
                        {simpleMatchMode === "direct" ? (
                          <div className={styles.fields}>
                            <Form.Item
                              label={t("knowledgeNetwork.dataPermissionProperty")}
                              required
                              htmlFor="auto-grant-match-property"
                            >
                              <Select
                                id="auto-grant-match-property"
                                showSearch
                                optionFilterProp="label"
                                value={simpleProperty}
                                options={exactFields}
                                placeholder={t("knowledgeNetwork.dataPermissionProperty")}
                                onChange={(value) => {
                                  setSimpleProperty(value);
                                  if (simpleIdentities.includes("department_code")) {
                                    setSimpleIdentity(
                                      /code/i.test(value) ? "department_code" : "department_id",
                                    );
                                  }
                                }}
                              />
                            </Form.Item>
                            <Form.Item
                              label={t("knowledgeNetwork.dataPermissionIdentity")}
                              required
                              htmlFor="auto-grant-match-identity"
                            >
                              <Select
                                id="auto-grant-match-identity"
                                value={simpleIdentity}
                                onChange={setSimpleIdentity}
                                options={simpleIdentities.map((value) => ({
                                  value,
                                  label: t(`knowledgeNetwork.dataPermissionIdentities.${value}`),
                                }))}
                              />
                            </Form.Item>
                          </div>
                        ) : (
                          <Form.Item
                            label={t("knowledgeNetwork.dataPermissionRelationPath")}
                            required
                          >
                            <Space.Compact style={{ width: "100%" }}>
                              <Select
                                showSearch
                                optionFilterProp="label"
                                value={simplePathDimension}
                                onChange={setSimplePathDimension}
                                placeholder={t("knowledgeNetwork.dataPermissionConfigureDimension")}
                                options={Object.entries(mapping.dimensions)
                                  .filter(
                                    ([, item]) =>
                                      item.relation_path &&
                                      identityMatchesScope(item.identity, simpleScope),
                                  )
                                  .map(([value, item]) => ({
                                    value,
                                    label: `${dimensionLabel(value)} · ${propertyName(item.property)}`,
                                  }))}
                              />
                              <AppButton
                                onClick={() => {
                                  const prefix =
                                    simpleScope === "current_user"
                                      ? "owner"
                                      : simpleScope === "member_organizations"
                                        ? "organization"
                                        : "department";
                                  setDimensionName(
                                    mapping.dimensions[prefix]
                                      ? `${prefix}_relation_${randomUUID().slice(0, 8)}`
                                      : prefix,
                                  );
                                  const existing = simplePathDimension
                                    ? mapping.dimensions[simplePathDimension]
                                    : undefined;
                                  setDimensionIdentity(existing?.identity ?? simpleIdentity);
                                  setDimensionProperty(existing?.property);
                                  setRelationPath(
                                    existing?.relation_path ?? {
                                      start_object_type_id: "",
                                      start_property: "",
                                      start_type: "string",
                                      edges: [{ relation_type_id: "", direction: "forward" }],
                                    },
                                  );
                                  setDimensionMode("relation_path");
                                  setMatchingOpen(true);
                                  setDimensionEditorOpen(true);
                                }}
                              >
                                {t("knowledgeNetwork.dataPermissionConfigureRelation")}
                              </AppButton>
                            </Space.Compact>
                          </Form.Item>
                        )}
                      </>
                    )}
                    <Checkbox
                      checked={multipleConditions}
                      onChange={(event) => setMultipleConditions(event.target.checked)}
                    >
                      {t("knowledgeNetwork.dataPermissionMultipleConditions")}
                    </Checkbox>
                  </>
                )}
                {section === "row" && multipleConditions && (
                  <section className={styles.section}>
                    <BusinessFormSectionTitle
                      title={t("knowledgeNetwork.rowFilterTab")}
                      hint={t("knowledgeNetwork.dataPermissionRowHint")}
                    />
                    <div className={styles.ruleGroup}>
                      <Form.Item>
                        <Checkbox
                          disabled={!editable}
                          checked={allData}
                          onChange={(event) => setAllData(event.target.checked)}
                        >
                          {t("knowledgeNetwork.dataPermissionAllRows")}
                        </Checkbox>
                      </Form.Item>
                      <Form.Item>
                        {" "}
                        <Checkbox
                          checked={rowDescendants}
                          disabled={!editable || allData}
                          onChange={(event) => setRowDescendants(event.target.checked)}
                        >
                          {t("knowledgeNetwork.dataPermissionDescendantData")}
                        </Checkbox>
                      </Form.Item>
                      <Form.Item
                        label={t("knowledgeNetwork.dataPermissionRowDimensions")}
                        required={!allData}
                        htmlFor="object-permission-row-dimensions"
                      >
                        <Select
                          id="object-permission-row-dimensions"
                          mode="multiple"
                          disabled={!editable || allData}
                          value={rowDimensions}
                          onChange={setRowDimensions}
                          options={Object.keys(mapping.dimensions).map((value) => ({
                            value,
                            label: dimensionLabel(value),
                          }))}
                          placeholder={t("knowledgeNetwork.dataPermissionRowDimensions")}
                          style={{ width: "100%" }}
                        />
                      </Form.Item>
                    </div>
                  </section>
                )}
                {section === "column" && (
                  <section className={styles.section}>
                    <BusinessFormSectionTitle
                      title={t("knowledgeNetwork.propertyAuthorizationTabProperty")}
                      hint={t("knowledgeNetwork.dataPermissionColumnHint")}
                    />
                    <Table
                      className={styles.table}
                      size="small"
                      pagination={{ pageSize: 8 }}
                      rowKey="name"
                      dataSource={Object.keys(model.all_properties ?? {}).map((name) => ({
                        name,
                      }))}
                      columns={[
                        {
                          title: t("knowledgeNetwork.dataPermissionProperty"),
                          render: (_, row) => propertyName(row.name),
                        },
                        {
                          title: t("knowledgeNetwork.dataPermissionLevel"),
                          render: (_, row) => (
                            <Select<DataPermissionLevel | "no_grant">
                              disabled={!editable}
                              value={columnGrants[row.name] ?? "no_grant"}
                              aria-label={t("knowledgeNetwork.dataPermissionLevel")}
                              options={["no_grant", "none", "schema", "masked", "full"].map(
                                (value) => ({
                                  value,
                                  label: t(`knowledgeNetwork.dataPermissionLevels.${value}`),
                                  disabled:
                                    value === "masked" &&
                                    !model.all_properties?.[row.name]?.maskable,
                                }),
                              )}
                              onChange={(value) => {
                                const next = { ...columnGrants };
                                if (value === "no_grant") delete next[row.name];
                                else next[row.name] = value;
                                setColumnGrants(next);
                              }}
                            />
                          ),
                        },
                      ]}
                    />
                    <AppButton
                      type="link"
                      onClick={() => {
                        setMatchingOpen(true);
                        setCategoriesOpen(true);
                      }}
                    >
                      {t("knowledgeNetwork.dataPermissionConfigureCategories")}
                    </AppButton>
                    {!!Object.values(mapping.property_categories).length && (
                      <section className={styles.section}>
                        <BusinessFormSectionTitle
                          title={t("knowledgeNetwork.dataPermissionCategory")}
                        />
                        <Table
                          size="small"
                          className={styles.table}
                          pagination={false}
                          rowKey="category"
                          dataSource={[...new Set(Object.values(mapping.property_categories))].map(
                            (category) => ({ category }),
                          )}
                          columns={[
                            {
                              title: t("knowledgeNetwork.dataPermissionCategory"),
                              dataIndex: "category",
                            },
                            {
                              title: t("knowledgeNetwork.dataPermissionLevel"),
                              render: (_, row) => (
                                <Select<DataPermissionLevel | "no_grant">
                                  aria-label={t("knowledgeNetwork.dataPermissionLevel")}
                                  disabled={!editable}
                                  value={categoryGrants[row.category] ?? "no_grant"}
                                  options={["no_grant", "none", "schema", "masked", "full"].map(
                                    (value) => ({
                                      value,
                                      label: t(`knowledgeNetwork.dataPermissionLevels.${value}`),
                                    }),
                                  )}
                                  onChange={(value) => {
                                    const next = { ...categoryGrants };
                                    if (value === "no_grant") delete next[row.category];
                                    else next[row.category] = value;
                                    setCategoryGrants(next);
                                  }}
                                />
                              ),
                            },
                          ]}
                        />
                      </section>
                    )}
                  </section>
                )}

                <Form.Item label={t("knowledgeNetwork.dataPermissionReusableTemplateName")}>
                  <Input
                    value={templateName}
                    maxLength={100}
                    onChange={(event) => setTemplateName(event.target.value)}
                    placeholder={t("knowledgeNetwork.dataPermissionGeneratedTemplateName")}
                  />
                </Form.Item>
              </>
            )}
            {!selectedSectionEnabled && (
              <Alert
                type="info"
                message={t(
                  section === "row"
                    ? "knowledgeNetwork.dataPermissionEnableRowsOnConfirm"
                    : "knowledgeNetwork.dataPermissionEnableColumnsOnConfirm",
                )}
              />
            )}
            {unmatchedDimensions.length > 0 && (
              <Alert
                type="warning"
                message={t("knowledgeNetwork.dataPermissionMissingDimensions", {
                  dimensions: [
                    ...new Set(unmatchedDimensions.map((item) => dimensionLabel(item.dimension))),
                  ].join("、"),
                })}
                action={
                  <AppButton
                    type="link"
                    onClick={() => {
                      const first = unmatchedDimensions[0];
                      setDimensionName(first.dimension);
                      setDimensionProperty(undefined);
                      setDimensionMode("direct");
                      setDimensionIdentity(
                        first.scope === "current_user"
                          ? "user_id"
                          : first.scope === "member_organizations"
                            ? "organization_id"
                            : "department_id",
                      );
                      setMatchingOpen(true);
                      setDimensionEditorOpen(true);
                      document
                        .getElementById("object-permission-matching")
                        ?.scrollIntoView({ block: "start" });
                    }}
                  >
                    {t("knowledgeNetwork.dataPermissionConfigureDimension")}
                  </AppButton>
                }
              />
            )}
            {section === "column" &&
              ruleMode === "template" &&
              Object.keys(selectedTemplate?.columns?.categories ?? {}).some(
                (category) => !Object.values(mapping.property_categories).includes(category),
              ) && (
                <Alert
                  type="warning"
                  message={t("knowledgeNetwork.dataPermissionMissingCategories")}
                  action={
                    <AppButton
                      type="link"
                      onClick={() => {
                        setMatchingOpen(true);
                        setCategoriesOpen(true);
                      }}
                    >
                      {t("knowledgeNetwork.dataPermissionConfigureCategories")}
                    </AppButton>
                  }
                />
              )}
            {needsOrganizationMapping && (
              <Alert
                type="warning"
                message={t("knowledgeNetwork.dataPermissionOrganizationRequired")}
                action={
                  <AppButton
                    type="link"
                    onClick={() => {
                      setMatchingOpen(true);
                      setAdvancedMappingOpen(true);
                      setOrganizationMappingOpen(true);
                      document
                        .getElementById("object-permission-matching")
                        ?.scrollIntoView({ block: "start" });
                    }}
                  >
                    {t("knowledgeNetwork.dataPermissionOrganizationMapping")}
                  </AppButton>
                }
              />
            )}

            <Collapse
              className={styles.secondaryCollapse}
              size="small"
              activeKey={matchingOpen ? ["matching"] : []}
              onChange={(keys) => setMatchingOpen(keys.includes("matching"))}
              items={[
                {
                  key: "matching",
                  label: t("knowledgeNetwork.dataPermissionAdvancedMatching"),
                  children: matchingSettings,
                },
              ]}
            />
          </Form>
        )}
      </Modal>
      <Modal
        open={editorKind === "settings"}
        centered
        width={920}
        rootClassName={`${businessStyles.businessModal} ${styles.grantModal}`}
        title={t("knowledgeNetwork.dataPermissionMapping")}
        maskClosable={false}
        destroyOnHidden
        cancelText={t("common.cancel")}
        okText={t("knowledgeNetwork.dataPermissionConfirmAuthorization")}
        onCancel={() => {
          if (!busy) closeEditor();
        }}
        closable={!busy}
        keyboard={!busy}
        okButtonProps={{ disabled: !editable || staleNamespaceBindings.length > 0, loading: busy }}
        onOk={() => {
          if (config) void validateEditor(config);
        }}
      >
        {editorError && editorKind === "settings" && <Alert type="error" message={editorError} />}
        {editorKind === "settings" && (
          <Form layout="vertical" colon={false} className={businessStyles.form}>
            {matchingSettings}
            <Collapse
              items={[
                {
                  key: "advanced",
                  label: t("knowledgeNetwork.dataPermissionAdvanced"),
                  children: (
                    <Input.TextArea
                      rows={18}
                      value={editorText ?? text}
                      disabled={!canWrite || busy}
                      onChange={(event) => {
                        setEditorText(event.target.value);
                      }}
                    />
                  ),
                },
              ]}
            />
          </Form>
        )}
      </Modal>
      {operationError && (
        <Alert
          type="error"
          closable
          onClose={() => setOperationError(undefined)}
          message={operationError}
        />
      )}
      {!config && <Alert type="error" message={t("knowledgeNetwork.dataPermissionInvalidJson")} />}
      {preview && (
        <Card
          className={styles.card}
          size="small"
          title={t("knowledgeNetwork.dataPermissionPreview")}
        >
          <Space direction="vertical" style={{ width: "100%" }}>
            <Typography.Text strong>
              {t("knowledgeNetwork.dataPermissionSourcesMatched")}
            </Typography.Text>
            <Space wrap>
              {!preview.sources?.matches?.length && (
                <Typography.Text type="secondary">
                  {t("knowledgeNetwork.dataPermissionNoMatches")}
                </Typography.Text>
              )}
              {preview.sources?.matches?.map((match) => (
                <Tag key={match.binding_id}>
                  {match.template_name}
                  {match.department_ids?.length || match.organization_ids?.length
                    ? ` · ${match.department_ids?.join(", ") || match.organization_ids?.join(", ")}`
                    : ""}
                </Tag>
              ))}
            </Space>

            {!!preview.sources?.positions?.length && (
              <Typography.Text type="secondary">
                {t("knowledgeNetwork.dataPermissionPreviewPositions")}{" "}
                {preview.sources.positions.join("、")}
              </Typography.Text>
            )}
            {!!preview.sources?.diagnostics?.length && (
              <Space direction="vertical">
                {preview.sources.diagnostics.map((item, index) => (
                  <Typography.Text type="secondary" key={item.binding_id ?? index}>
                    {item.template_name && `${item.template_name} · `}
                    {t(`knowledgeNetwork.dataPermissionDiagnostics.${item.code}`, {
                      defaultValue: item.code,
                    })}
                  </Typography.Text>
                ))}
              </Space>
            )}
            {section === "base" && (
              <Space wrap>
                {!preview.base_operations?.length && (
                  <Typography.Text type="secondary">
                    {t("knowledgeNetwork.dataPermissionNoBase")}
                  </Typography.Text>
                )}
                {(preview.base_operations ?? []).map((operation) => (
                  <Tag key={operation}>
                    {t(`knowledgeNetwork.dataPermissionBaseOperations.${operation}`)}
                  </Tag>
                ))}
              </Space>
            )}
            {section === "row" && (
              <PermissionRowPreview
                rows={preview.rows ?? []}
                propertyName={propertyName}
                objectName={objectName}
              />
            )}
            {section === "column" && (
              <Table
                rowKey="name"
                size="small"
                pagination={false}
                dataSource={preview.columns?.[0]?.properties ?? []}
                columns={[
                  {
                    title: t("knowledgeNetwork.dataPermissionProperty"),
                    render: (_, row) => propertyName(row.name),
                  },
                  {
                    title: t("knowledgeNetwork.dataPermissionLevel"),
                    render: (_, row) => t(`knowledgeNetwork.dataPermissionLevels.${row.level}`),
                  },
                ]}
              />
            )}
          </Space>
        </Card>
      )}
    </Form>
  );
}
