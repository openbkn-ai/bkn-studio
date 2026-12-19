/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  Alert,
  Card,
  Checkbox,
  Collapse,
  Descriptions,
  Input,
  Select,
  Space,
  Spin,
  Table,
  Tag,
} from "antd";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { randomUUID } from "@/framework/compat/random-uuid";
import { useAppServices } from "@/framework/context/use-app-services";
import { AppButton } from "@/framework/ui/common/AppButton";
import { GrantableUserPicker, GrantableRolePicker } from "@/modules/system-admin";
import type { AdminUser } from "@/modules/system-admin/types/admin";
import type { GrantableRole } from "@/modules/system-admin/services/authz.service";
import {
  getDataPermissionDraft,
  getDataPermissionModel,
  getPublishedDataPermissions,
  previewDataPermission,
  publishDataPermission,
  saveDataPermissionDraft,
  validateDataPermissionRelation,
  type DataPermissionRelationPath,
  type DataPermissionConfiguration,
  type DataPermissionDraft,
  type DataPermissionLevel,
  type DimensionIdentity,
  type ObjectMapping,
  type PermissionPreview,
  type PublishedDataPermissions,
  type PublishedPermissionModel,
  type Selector,
} from "@/modules/knowledge-network/services/data-permission.service";

import { buildRowRule, parseConfig, releasesFor } from "./data-permission-config";

const serialize = (config: DataPermissionConfiguration) => JSON.stringify(config, null, 2);

function makeMapping(model: PublishedPermissionModel): ObjectMapping {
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
    row_managed: true,
    column_managed: false,
    namespace: { source: "local" },
    dimensions,
    property_categories: {},
  };
}

export function DataPermissionPanel({
  objectTypeRef,
  canWrite,
  users,
  roles,
  onDirtyChange,
  discardNonce,
}: {
  objectTypeRef: string;
  canWrite: boolean;
  users: AdminUser[];
  roles: GrantableRole[];
  onDirtyChange: (dirty: boolean) => void;
  discardNonce: number;
}) {
  const { t } = useTranslation();
  const { message, modal } = useAppServices();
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
  const [rootId, setRootId] = useState("");
  const [namespaceProperty, setNamespaceProperty] = useState<string>();
  const [namespaceValue, setNamespaceValue] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [rowDescendants, setRowDescendants] = useState(false);
  const [categoryGrants, setCategoryGrants] = useState<Record<string, DataPermissionLevel>>({});
  const [dimensionProperty, setDimensionProperty] = useState<string>();
  const [dimensionIdentity, setDimensionIdentity] = useState<DimensionIdentity>("department_id");
  const [templateId, setTemplateId] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [rowDimensions, setRowDimensions] = useState<string[]>([]);
  const [allData, setAllData] = useState(false);
  const [columnGrants, setColumnGrants] = useState<Record<string, DataPermissionLevel>>({});
  const [bindingTemplate, setBindingTemplate] = useState<string>();
  const [subjectType, setSubjectType] = useState<Selector["type"]>("role");
  const [subjectId, setSubjectId] = useState("");
  const [descendants, setDescendants] = useState(false);
  const config = useMemo(() => parseConfig(text), [text]);
  const mapping = config?.objects.find((object) => object.object_type_ref === objectTypeRef);
  const dirty = Boolean(draft && text !== serialize(draft.configuration));
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  useEffect(() => {
    if (draft) setText(serialize(draft.configuration));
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
  const edit = (next: DataPermissionConfiguration) => {
    setText(serialize(next));
    setPreview(undefined);
  };
  const replaceMapping = (next: ObjectMapping) => {
    if (!config) return;
    if (rowDimensions.some((dimension) => !next.dimensions[dimension])) setRowDimensions([]);
    edit({
      ...config,
      objects: [
        ...config.objects.filter((object) => object.object_type_ref !== objectTypeRef),
        next,
      ],
    });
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
    setDimensionName("");
  };
  const saveDraft = async () => {
    if (!draft || !config) return;
    setBusy(true);
    try {
      const next = await saveDataPermissionDraft(draft.draft_revision, config);
      setDraft(next);
      setText(serialize(next.configuration));
      setPreview(undefined);
      message.success(t("knowledgeNetwork.dataPermissionSaved"));
    } finally {
      setBusy(false);
    }
  };
  const publish = () => {
    if (!draft || !published || !config) return;
    const releases = releasesFor(published, config);
    void modal.confirm({
      title: t("knowledgeNetwork.dataPermissionPublish"),
      content: t("knowledgeNetwork.dataPermissionPublishConfirm", { count: releases.length }),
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
    try {
      setPreview(await previewDataPermission(draft.draft_revision, previewUser, objectTypeRef));
    } finally {
      setBusy(false);
    }
  };
  const addTemplate = () => {
    if (
      !config ||
      !mapping ||
      !templateId.trim() ||
      !templateName.trim() ||
      config.templates.some((template) => template.id === templateId)
    )
      return;
    const rows = buildRowRule(mapping, rowDimensions, allData, rowDescendants);
    if (!allData && rowDimensions.length && !rows) return;
    const columns =
      Object.keys(columnGrants).length || Object.keys(categoryGrants).length
        ? { properties: columnGrants, categories: categoryGrants }
        : undefined;
    if (!rows && !columns) return;
    edit({
      ...config,
      templates: [...config.templates, { id: templateId, name: templateName, rows, columns }],
    });
    setBindingTemplate(templateId);
    setTemplateId("");
    setTemplateName("");
  };
  const addBinding = () => {
    if (!config || !mapping || !bindingTemplate || !subjectId.trim()) return;
    const member = subjectType === "department" || subjectType === "organization";
    const { source, provider_id, system_key, organization } = mapping.namespace;
    edit({
      ...config,
      bindings: [
        ...config.bindings,
        {
          id: randomUUID(),
          template_id: bindingTemplate,
          object_type_refs: [objectTypeRef],
          subject: { type: subjectType, id: subjectId, descendants: member && descendants },
          namespace: member ? { source, provider_id, system_key, organization } : undefined,
        },
      ],
    });
  };

  if (loading) return <Spin />;
  if (failed || !draft || !published || !model)
    return <Alert type="error" message={t("knowledgeNetwork.dataPermissionLoadFailed")} />;
  const editable = canWrite && !busy && Boolean(config);
  const exactFields = Object.entries(model.properties)
    .filter(([, property]) => property.exact_filterable && property.type !== "boolean")
    .map(([name, property]) => ({ value: name, label: property.display_name || name }));
  return (
    <Space direction="vertical" size="middle" style={{ width: "100%" }}>
      <Alert type="info" message={t("knowledgeNetwork.dataPermissionBoundary")} />
      <Descriptions
        size="small"
        column={2}
        items={[
          {
            key: "draft",
            label: t("knowledgeNetwork.dataPermissionDraftVersion"),
            children: draft.draft_revision,
          },
          {
            key: "published",
            label: t("knowledgeNetwork.dataPermissionPublishedVersion"),
            children: published.published_revision,
          },
        ]}
      />
      <Card size="small" title={t("knowledgeNetwork.dataPermissionMapping")}>
        {!mapping ? (
          <AppButton
            disabled={!editable || !model.published || !model.model_version}
            onClick={() => replaceMapping(makeMapping(model))}
          >
            {t("knowledgeNetwork.dataPermissionSuggest")}
          </AppButton>
        ) : (
          <Space direction="vertical" style={{ width: "100%" }}>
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
            <Space wrap>
              <Checkbox
                disabled={!editable}
                checked={mapping.row_managed}
                onChange={(event) =>
                  replaceMapping({ ...mapping, row_managed: event.target.checked })
                }
              >
                {t("knowledgeNetwork.dataPermissionManageRows")}
              </Checkbox>
              <Checkbox
                disabled={!editable}
                checked={mapping.column_managed}
                onChange={(event) =>
                  replaceMapping({ ...mapping, column_managed: event.target.checked })
                }
              >
                {t("knowledgeNetwork.dataPermissionManageColumns")}
              </Checkbox>
              <Select<"local" | "sso">
                disabled={!editable}
                value={mapping.namespace.source}
                options={[
                  { value: "local", label: t("knowledgeNetwork.dataPermissionLocal") },
                  { value: "sso", label: "SSO" },
                ]}
                onChange={(source) => replaceMapping({ ...mapping, namespace: { source } })}
              />
              <AppButton
                danger
                disabled={!editable}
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
            </Space>
            {mapping.namespace.source === "sso" && (
              <Space wrap>
                {(["provider_id", "system_key", "organization"] as const).map((key) => (
                  <Input
                    key={key}
                    disabled={!editable}
                    value={mapping.namespace[key]}
                    placeholder={key}
                    onChange={(event) =>
                      replaceMapping({
                        ...mapping,
                        namespace: { ...mapping.namespace, [key]: event.target.value },
                      })
                    }
                  />
                ))}
              </Space>
            )}
            <Space wrap>
              <Input
                disabled={!editable}
                value={rootId}
                placeholder={t("knowledgeNetwork.dataPermissionRootId")}
                onChange={(event) => setRootId(event.target.value)}
              />
              <Input
                disabled={!editable}
                value={organizationId}
                placeholder={t("knowledgeNetwork.dataPermissionOrganizationId")}
                onChange={(event) => setOrganizationId(event.target.value)}
              />
              <AppButton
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
              {Object.entries(mapping.namespace.organization_roots ?? {}).map(
                ([root, organization]) => (
                  <Tag
                    key={root}
                    closable={editable}
                    onClose={() => {
                      const roots = { ...mapping.namespace.organization_roots };
                      delete roots[root];
                      replaceMapping({
                        ...mapping,
                        namespace: { ...mapping.namespace, organization_roots: roots },
                      });
                    }}
                  >
                    {root} → {organization}
                  </Tag>
                ),
              )}
            </Space>
            <Space wrap>
              <Checkbox
                disabled={!editable}
                checked={mapping.mixed_source ?? false}
                onChange={(event) =>
                  replaceMapping({ ...mapping, mixed_source: event.target.checked })
                }
              >
                {t("knowledgeNetwork.dataPermissionMixedSource")}
              </Checkbox>
              <Select
                disabled={!editable}
                value={namespaceProperty}
                onChange={setNamespaceProperty}
                options={exactFields}
                placeholder={t("knowledgeNetwork.dataPermissionSourceField")}
                style={{ minWidth: 180 }}
              />
              <Input
                disabled={!editable}
                value={namespaceValue}
                onChange={(event) => setNamespaceValue(event.target.value)}
                placeholder={t("knowledgeNetwork.dataPermissionSourceValue")}
              />
              <AppButton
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
                      { property: namespaceProperty, type, value: namespaceValue },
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
                  {filter.property} = {filter.value}
                </Tag>
              ))}
            </Space>
            <Table
              size="small"
              pagination={false}
              rowKey="dimension"
              dataSource={Object.entries(mapping.dimensions).map(([dimension, value]) => ({
                dimension,
                ...value,
              }))}
              columns={[
                { title: t("knowledgeNetwork.dataPermissionDimension"), dataIndex: "dimension" },
                { title: t("knowledgeNetwork.dataPermissionProperty"), dataIndex: "property" },
                { title: t("knowledgeNetwork.dataPermissionIdentity"), dataIndex: "identity" },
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
                          {row.relation_path.start_object_type_id}.
                          {row.relation_path.start_property}
                        </span>
                        <span>
                          {row.relation_path.edges
                            .map(
                              (edge) =>
                                `${edge.direction === "forward" ? "→" : "←"} ${edge.relation_type_id}`,
                            )
                            .join(" ")}
                        </span>
                      </Space>
                    ) : (
                      t("knowledgeNetwork.dataPermissionDirect")
                    ),
                },
                {
                  title: t("common.delete"),
                  render: (_, row) => (
                    <AppButton
                      size="small"
                      disabled={!editable}
                      onClick={() => {
                        const dimensions = { ...mapping.dimensions };
                        delete dimensions[row.dimension];
                        replaceMapping({ ...mapping, dimensions });
                      }}
                    >
                      {t("common.delete")}
                    </AppButton>
                  ),
                },
              ]}
            />
            <Space wrap>
              <Input
                disabled={!editable}
                value={dimensionName}
                onChange={(event) => setDimensionName(event.target.value)}
                placeholder={t("knowledgeNetwork.dataPermissionDimension")}
              />
              <Select
                disabled={!editable}
                value={dimensionProperty}
                onChange={setDimensionProperty}
                options={exactFields}
                placeholder={t("knowledgeNetwork.dataPermissionProperty")}
                style={{ minWidth: 160 }}
              />
              <Select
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
                ).map((value) => ({ value, label: value }))}
                style={{ minWidth: 180 }}
              />
              <Select
                disabled={!editable}
                value={dimensionMode}
                onChange={setDimensionMode}
                options={[
                  { value: "direct", label: t("knowledgeNetwork.dataPermissionDirect") },
                  {
                    value: "relation_path",
                    label: t("knowledgeNetwork.dataPermissionRelationPath"),
                  },
                ]}
              />
            </Space>
            {dimensionMode === "relation_path" && (
              <Space direction="vertical" style={{ width: "100%" }}>
                <Space wrap>
                  <Input
                    disabled={!editable}
                    value={relationPath.start_object_type_id}
                    placeholder={t("knowledgeNetwork.dataPermissionStartObject")}
                    onChange={(event) =>
                      setRelationPath({ ...relationPath, start_object_type_id: event.target.value })
                    }
                  />
                  <Input
                    disabled={!editable}
                    value={relationPath.start_property}
                    placeholder={t("knowledgeNetwork.dataPermissionStartProperty")}
                    onChange={(event) =>
                      setRelationPath({ ...relationPath, start_property: event.target.value })
                    }
                  />
                  <Select
                    disabled={!editable}
                    value={relationPath.start_type}
                    options={[
                      { value: "string", label: "string" },
                      { value: "integer", label: "integer" },
                    ]}
                    onChange={(start_type) => setRelationPath({ ...relationPath, start_type })}
                  />
                </Space>
                <Select
                  disabled={!editable}
                  value={relationPath.strategy ?? "auto"}
                  onChange={(strategy) => setRelationPath({ ...relationPath, strategy })}
                  aria-label={t("knowledgeNetwork.dataPermissionRelationStrategy")}
                  options={[
                    { value: "auto", label: t("knowledgeNetwork.dataPermissionAutoStrategy") },
                    {
                      value: "same_source",
                      label: t("knowledgeNetwork.dataPermissionSameSourceStrategy"),
                    },
                  ]}
                  style={{ minWidth: 180 }}
                />
                {relationPath.edges.map((edge, index) => (
                  <Space key={index} wrap>
                    <Input
                      disabled={!editable}
                      value={edge.relation_type_id}
                      placeholder={t("knowledgeNetwork.dataPermissionRelationId")}
                      onChange={(event) =>
                        setRelationPath({
                          ...relationPath,
                          edges: relationPath.edges.map((item, i) =>
                            i === index ? { ...item, relation_type_id: event.target.value } : item,
                          ),
                        })
                      }
                    />
                    <Select
                      disabled={!editable}
                      value={edge.direction}
                      options={[
                        { value: "forward", label: t("knowledgeNetwork.dataPermissionForward") },
                        { value: "reverse", label: t("knowledgeNetwork.dataPermissionReverse") },
                      ]}
                      onChange={(direction) =>
                        setRelationPath({
                          ...relationPath,
                          edges: relationPath.edges.map((item, i) =>
                            i === index ? { ...item, direction } : item,
                          ),
                        })
                      }
                    />
                    <AppButton
                      disabled={!editable || relationPath.edges.length === 1}
                      onClick={() =>
                        setRelationPath({
                          ...relationPath,
                          edges: relationPath.edges.filter((_, i) => index !== i),
                        })
                      }
                    >
                      {t("common.delete")}
                    </AppButton>
                  </Space>
                ))}
                <AppButton
                  disabled={!editable || relationPath.edges.length >= 3}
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
              </Space>
            )}
            <AppButton
              disabled={
                !editable ||
                !dimensionName ||
                !dimensionProperty ||
                (dimensionMode === "relation_path" &&
                  (!relationPath.start_object_type_id ||
                    !relationPath.start_property ||
                    relationPath.edges.some((edge) => !edge.relation_type_id)))
              }
              onClick={() => void addDimension()}
            >
              {t("knowledgeNetwork.dataPermissionAdd")}
            </AppButton>
          </Space>
        )}
      </Card>
      {mapping && (
        <Card size="small" title={t("knowledgeNetwork.dataPermissionTemplate")}>
          <Space direction="vertical" style={{ width: "100%" }}>
            <Space wrap>
              <Input
                disabled={!editable}
                value={templateId}
                onChange={(event) => setTemplateId(event.target.value)}
                placeholder={t("knowledgeNetwork.dataPermissionTemplateId")}
              />
              <Input
                disabled={!editable}
                value={templateName}
                onChange={(event) => setTemplateName(event.target.value)}
                placeholder={t("knowledgeNetwork.dataPermissionTemplateName")}
              />
            </Space>
            <Checkbox
              disabled={!editable}
              checked={allData}
              onChange={(event) => setAllData(event.target.checked)}
            >
              {t("knowledgeNetwork.dataPermissionAllRows")}
            </Checkbox>
            <Checkbox
              checked={rowDescendants}
              disabled={!editable || allData}
              onChange={(event) => setRowDescendants(event.target.checked)}
            >
              {t("knowledgeNetwork.dataPermissionDescendantData")}
            </Checkbox>
            <Select
              mode="multiple"
              disabled={!editable || allData}
              value={rowDimensions}
              onChange={setRowDimensions}
              options={Object.keys(mapping.dimensions).map((value) => ({ value, label: value }))}
              placeholder={t("knowledgeNetwork.dataPermissionRowDimensions")}
              style={{ width: "100%" }}
            />
            <Table
              size="small"
              pagination={{ pageSize: 8 }}
              rowKey="name"
              dataSource={Object.keys(model.all_properties ?? {}).map((name) => ({ name }))}
              columns={[
                { title: t("knowledgeNetwork.dataPermissionProperty"), dataIndex: "name" },
                {
                  title: t("knowledgeNetwork.dataPermissionCategory"),
                  render: (_, row) => (
                    <Input
                      disabled={!editable}
                      value={mapping.property_categories[row.name] ?? ""}
                      onChange={(event) => {
                        const categories = { ...mapping.property_categories };
                        if (event.target.value) {
                          categories[row.name] = event.target.value;
                        } else {
                          delete categories[row.name];
                        }
                        replaceMapping({ ...mapping, property_categories: categories });
                      }}
                    />
                  ),
                },
                {
                  title: t("knowledgeNetwork.dataPermissionLevel"),
                  render: (_, row) => (
                    <Select<DataPermissionLevel | "no_grant">
                      disabled={!editable}
                      value={columnGrants[row.name] ?? "no_grant"}
                      style={{ minWidth: 120 }}
                      options={["no_grant", "none", "schema", "masked", "full"].map((value) => ({
                        value,
                        label: t(`knowledgeNetwork.dataPermissionLevels.${value}`),
                        disabled: value === "masked" && !model.all_properties?.[row.name]?.maskable,
                      }))}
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
            <Space wrap>
              {[...new Set(Object.values(mapping.property_categories))].map((category) => (
                <Space key={category}>
                  {category}
                  <Select<DataPermissionLevel | "no_grant">
                    disabled={!editable}
                    value={categoryGrants[category] ?? "no_grant"}
                    options={["no_grant", "none", "schema", "masked", "full"].map((value) => ({
                      value,
                      label: t(`knowledgeNetwork.dataPermissionLevels.${value}`),
                    }))}
                    onChange={(value) => {
                      const next = { ...categoryGrants };
                      if (value === "no_grant") {
                        delete next[category];
                      } else {
                        next[category] = value;
                      }
                      setCategoryGrants(next);
                    }}
                  />
                </Space>
              ))}
            </Space>
            <AppButton
              disabled={
                !editable ||
                !templateId ||
                !templateName ||
                config?.templates.some((template) => template.id === templateId) ||
                (!allData && rowDimensions.some((dimension) => !mapping.dimensions[dimension])) ||
                (!allData &&
                  !rowDimensions.length &&
                  !Object.keys(columnGrants).length &&
                  !Object.keys(categoryGrants).length)
              }
              onClick={addTemplate}
            >
              {t("knowledgeNetwork.dataPermissionSaveTemplate")}
            </AppButton>
            <Space wrap>
              {config?.templates.map((template) => (
                <Tag key={template.id}>
                  {template.name}
                  {template.stopped ? ` (${t("knowledgeNetwork.dataPermissionStopped")})` : ""}
                  <AppButton
                    size="small"
                    type="link"
                    disabled={!editable}
                    onClick={() => {
                      if (config)
                        edit({
                          ...config,
                          templates: config.templates.map((item) =>
                            item.id === template.id ? { ...item, stopped: !item.stopped } : item,
                          ),
                        });
                    }}
                  >
                    {template.stopped
                      ? t("knowledgeNetwork.dataPermissionResumeTemplate")
                      : t("knowledgeNetwork.dataPermissionStopTemplate")}
                  </AppButton>
                </Tag>
              ))}
            </Space>
          </Space>
        </Card>
      )}
      {mapping && (
        <Card size="small" title={t("knowledgeNetwork.dataPermissionBinding")}>
          <Space direction="vertical" style={{ width: "100%" }}>
            <Space wrap>
              <Select
                disabled={!editable}
                value={bindingTemplate}
                onChange={setBindingTemplate}
                placeholder={t("knowledgeNetwork.dataPermissionTemplate")}
                options={config?.templates.map((template) => ({
                  value: template.id,
                  label: template.name,
                }))}
                style={{ minWidth: 160 }}
              />
              <Select
                disabled={!editable}
                value={subjectType}
                onChange={(type) => {
                  setSubjectType(type);
                  setSubjectId("");
                }}
                options={["user", "role", "department", "organization"].map((value) => ({
                  value,
                  label: t(`knowledgeNetwork.dataPermissionSubjects.${value}`),
                }))}
              />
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
                <Input
                  disabled={!editable}
                  value={subjectId}
                  onChange={(event) => setSubjectId(event.target.value)}
                  placeholder={t("knowledgeNetwork.dataPermissionSubjectId")}
                />
              )}
              {(subjectType === "department" || subjectType === "organization") && (
                <Checkbox
                  checked={descendants}
                  disabled={!editable}
                  onChange={(event) => setDescendants(event.target.checked)}
                >
                  {t("knowledgeNetwork.dataPermissionDescendants")}
                </Checkbox>
              )}
              <AppButton
                disabled={!editable || !bindingTemplate || !subjectId}
                onClick={addBinding}
              >
                {t("knowledgeNetwork.dataPermissionAdd")}
              </AppButton>
            </Space>
            <Table
              size="small"
              pagination={false}
              rowKey="id"
              dataSource={
                config?.bindings.filter((binding) =>
                  binding.object_type_refs.includes(objectTypeRef),
                ) ?? []
              }
              columns={[
                { title: t("knowledgeNetwork.dataPermissionTemplate"), dataIndex: "template_id" },
                {
                  title: t("knowledgeNetwork.dataPermissionSubjectId"),
                  render: (_, row) => `${row.subject.type}: ${row.subject.id}`,
                },
                {
                  title: t("common.delete"),
                  render: (_, row) => (
                    <AppButton
                      size="small"
                      disabled={!editable}
                      onClick={() => {
                        if (config)
                          edit({
                            ...config,
                            bindings: config.bindings
                              .map((binding) =>
                                binding.id === row.id
                                  ? {
                                      ...binding,
                                      object_type_refs: binding.object_type_refs.filter(
                                        (ref) => ref !== objectTypeRef,
                                      ),
                                    }
                                  : binding,
                              )
                              .filter((binding) => binding.object_type_refs.length > 0),
                          });
                      }}
                    >
                      {t("common.delete")}
                    </AppButton>
                  ),
                },
              ]}
            />
          </Space>
        </Card>
      )}
      <Collapse
        items={[
          {
            key: "advanced",
            label: t("knowledgeNetwork.dataPermissionAdvanced"),
            children: (
              <Input.TextArea
                rows={18}
                value={text}
                disabled={!canWrite || busy}
                onChange={(event) => {
                  setText(event.target.value);
                  setPreview(undefined);
                }}
              />
            ),
          },
        ]}
      />
      {!config && <Alert type="error" message={t("knowledgeNetwork.dataPermissionInvalidJson")} />}
      <Space wrap>
        <AppButton
          type="primary"
          disabled={!editable || !dirty}
          loading={busy}
          onClick={() => void saveDraft()}
        >
          {t("knowledgeNetwork.dataPermissionSaveDraft")}
        </AppButton>
        <AppButton disabled={!editable || dirty} onClick={publish}>
          {t("knowledgeNetwork.dataPermissionPublish")}
        </AppButton>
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
        <AppButton
          disabled={busy || dirty || !previewUser || !mapping}
          onClick={() => void runPreview()}
        >
          {t("knowledgeNetwork.dataPermissionPreview")}
        </AppButton>
      </Space>
      {preview && (
        <Card size="small" title={t("knowledgeNetwork.dataPermissionPreview")}>
          <Space wrap>
            {preview.sources?.matches.map((match) => (
              <Tag key={match.binding_id}>
                {match.template_name} ·{" "}
                {match.department_ids?.join(", ") ||
                  match.organization_ids?.join(", ") ||
                  match.binding_id}
              </Tag>
            ))}
          </Space>

          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {JSON.stringify(preview.rows, null, 2)}
          </pre>
          <Table
            rowKey="name"
            size="small"
            pagination={false}
            dataSource={preview.columns[0]?.properties ?? []}
            columns={[
              { title: t("knowledgeNetwork.dataPermissionProperty"), dataIndex: "name" },
              { title: t("knowledgeNetwork.dataPermissionLevel"), dataIndex: "level" },
            ]}
          />
        </Card>
      )}
    </Space>
  );
}
