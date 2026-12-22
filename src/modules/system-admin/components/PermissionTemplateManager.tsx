/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import {
  Alert,
  Checkbox,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import { useEffect, useState } from "react";
import {
  PermissionDirectoryPicker,
  PermissionPositionLimit,
  PermissionRecipientLabel,
} from "./PermissionConfigurationControls";
import { resolveResourceGrantNames, resourceGrantNameKey } from "../services/authz-objects.service";
import { useTranslation } from "react-i18next";

import { randomUUID } from "@/framework/compat/random-uuid";
import { GrantableUserPicker } from "@/modules/system-admin/components/GrantableUserPicker";
import { GrantableRolePicker } from "@/modules/system-admin/components/GrantableRolePicker";
import { useAppServices } from "@/framework/context/use-app-services";
import { AppButton } from "@/framework/ui/common/AppButton";
import {
  basePermissionOperations,
  getDataPermissionDraft,
  hasPendingPermissionDraft,
  getPublishedDataPermissions,
  publishDataPermission,
  releasesFor,
  saveDataPermissionDraft,
  dataPermissionValidationMessage,
  type BasePermissionOperation,
  type DataPermissionDraft,
  type DataPermissionLevel,
  type PermissionScope,
  type PermissionTemplate,
  type PublishedDataPermissions,
  type Selector,
  type TemplateBinding,
} from "@/modules/system-admin/services/data-permission.service";

import businessStyles from "@/framework/ui/common/BusinessFormModal.module.css";
import styles from "./PermissionTemplateManager.module.css";

import { BusinessFormSectionTitle } from "@/framework/ui/common/BusinessFormSectionTitle";

function PermissionDimensionPicker({
  dimensions,
  value,
  onChange,
}: {
  dimensions: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const namedOptions = [...new Set([...dimensions, value].filter(Boolean))].map((code) => ({
    value: code,
    label: t(`knowledgeNetwork.dataPermissionDimensions.${code}`, { defaultValue: code }),
  }));
  const labelCounts = new Map<string, number>();
  for (const { label } of namedOptions) {
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }
  const options = namedOptions.map((option) => ({
    ...option,
    label:
      (labelCounts.get(option.label) ?? 0) > 1 ? `${option.label} (${option.value})` : option.label,
  }));
  const customName = search.trim();
  if (
    customName &&
    !namedOptions.some((item) => item.value === customName || item.label === customName)
  ) {
    options.push({
      value: customName,
      label: t("knowledgeNetwork.dataPermissionCustomDimension", { name: customName }),
    });
  }

  return (
    <Select
      aria-label={t("knowledgeNetwork.dataPermissionDimension")}
      placeholder={t("knowledgeNetwork.dataPermissionDimension")}
      showSearch
      allowClear
      value={value || undefined}
      searchValue={search}
      onSearch={setSearch}
      onOpenChange={(open) => {
        if (!open) setSearch("");
      }}
      options={options}
      filterOption={(input, option) =>
        !!option &&
        [option.label, option.value].some((text) =>
          text.toLocaleLowerCase().includes(input.trim().toLocaleLowerCase()),
        )
      }
      onChange={(next) => {
        setSearch("");
        onChange(next ?? "");
      }}
    />
  );
}

type RowCondition = NonNullable<NonNullable<PermissionTemplate["rows"]>["groups"]>[number][number];
type ColumnEntry = { category: boolean; key: string; level: DataPermissionLevel };
type TemplateEditor = {
  originalId?: string;
  id: string;
  name: string;
  base: BasePermissionOperation[];
  allData: boolean;
  groups: RowCondition[][];
  columns: ColumnEntry[];
  stopped?: boolean;
};
const scopes: PermissionScope[] = [
  "current_user",
  "direct_departments",
  "department_descendants",
  "member_organizations",
];
const levels: DataPermissionLevel[] = ["none", "schema", "masked", "full"];

function editorFor(template?: PermissionTemplate): TemplateEditor {
  return {
    originalId: template?.id,
    id: template?.id ?? "",
    name: template?.name ?? "",
    base: template?.base_operations ?? [],
    allData: !!template?.rows?.all_data,
    groups: template?.rows?.groups ?? [],
    columns: [
      ...Object.entries(template?.columns?.categories ?? {}).map(([key, level]) => ({
        category: true,
        key,
        level,
      })),
      ...Object.entries(template?.columns?.properties ?? {}).map(([key, level]) => ({
        category: false,
        key,
        level,
      })),
    ],
    stopped: template?.stopped,
  };
}

// All templates are shared in Safe's revisioned configuration. Object-level
// mappings and their bindings remain in the same draft when these rules change.
export function PermissionTemplateManager({ canWrite }: { canWrite: boolean }) {
  const { t } = useTranslation();
  const { message, modal } = useAppServices();
  const [draft, setDraft] = useState<DataPermissionDraft>();
  const [published, setPublished] = useState<PublishedDataPermissions>();
  const [objectNames, setObjectNames] = useState<Record<string, string>>({});
  const [removedRefs, setRemovedRefs] = useState<string[]>([]);
  const labelFor = (ref: string) =>
    objectNames[ref] || t("knowledgeNetwork.dataPermissionUnavailableObject", { ref });
  const [templates, setTemplates] = useState<PermissionTemplate[]>([]);
  const [editor, setEditor] = useState<TemplateEditor>();
  const [bindings, setBindings] = useState<TemplateBinding[]>([]);
  const [bindingEditor, setBindingEditor] = useState<{
    templateId: string;
    refs: string[];
    subject: Selector;
    limit?: Selector;
  }>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [operationError, setOperationError] = useState<string>();
  const dirty =
    !!draft &&
    (removedRefs.length > 0 ||
      JSON.stringify(templates) !== JSON.stringify(draft.configuration.templates) ||
      JSON.stringify(bindings) !== JSON.stringify(draft.configuration.bindings));
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      getDataPermissionDraft(controller.signal),
      getPublishedDataPermissions(controller.signal),
    ])
      .then(([result, active]) => {
        if (!controller.signal.aborted) {
          setDraft(result);
          setPublished(active);
          setTemplates(result.configuration.templates);
          setBindings(result.configuration.bindings);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!draft) return;
    let active = true;
    const refs = draft.configuration.objects.map((mapping) => mapping.object_type_ref);
    void resolveResourceGrantNames(
      refs.map((id) => ({ resource: { type: "object_type", id }, operations: [] })),
    )
      .then((names) => {
        if (active)
          setObjectNames(
            Object.fromEntries(
              refs.map((ref) => {
                const info = names.get(resourceGrantNameKey("object_type", ref));
                return [ref, info ? [info.sub, info.name].filter(Boolean).join(" / ") : ""];
              }),
            ),
          );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [draft]);
  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);

  const updateEditor = (patch: Partial<TemplateEditor>) =>
    setEditor((current) => (current ? { ...current, ...patch } : current));
  const updateGroup = (groupIndex: number, group: RowCondition[]) => {
    if (editor)
      updateEditor({ groups: editor.groups.map((item, i) => (i === groupIndex ? group : item)) });
  };
  const updateColumn = (index: number, patch: Partial<ColumnEntry>) => {
    if (editor)
      updateEditor({
        columns: editor.columns.map((item, i) => (i === index ? { ...item, ...patch } : item)),
      });
  };
  const apply = () => {
    if (!editor) return;
    const rows = editor.allData
      ? { all_data: true }
      : editor.groups.length
        ? {
            groups: editor.groups.map((group) =>
              group.map((item) => ({ ...item, dimension: item.dimension.trim() })),
            ),
          }
        : undefined;
    const columns = editor.columns.length
      ? {
          categories: Object.fromEntries(
            editor.columns
              .filter((item) => item.category)
              .map((item) => [item.key.trim(), item.level]),
          ),
          properties: Object.fromEntries(
            editor.columns
              .filter((item) => !item.category)
              .map((item) => [item.key.trim(), item.level]),
          ),
        }
      : undefined;
    const template: PermissionTemplate = {
      id: editor.id.trim(),
      name: editor.name.trim(),
      stopped: editor.stopped,
      base_operations: editor.base.length ? editor.base : undefined,
      rows,
      columns,
    };
    setTemplates((current) =>
      editor.originalId
        ? current.map((item) => (item.id === editor.originalId ? template : item))
        : [...current, template],
    );
    setEditor(undefined);
  };
  const duplicateTemplateCode =
    !!editor?.id.trim() &&
    templates.some((item) => item.id === editor.id.trim() && item.id !== editor.originalId);
  const hasTemplateRule =
    !!editor &&
    (!!editor.base.length || editor.allData || !!editor.groups.length || !!editor.columns.length);
  const valid =
    !!editor &&
    !!editor.id.trim() &&
    !!editor.name.trim() &&
    !duplicateTemplateCode &&
    hasTemplateRule &&
    (editor.allData ||
      editor.groups.every(
        (group) => group.length > 0 && group.every((item) => !!item.dimension.trim()),
      )) &&
    editor.columns.every((item) => !!item.key.trim()) &&
    new Set(editor.columns.map((item) => `${item.category}:${item.key.trim()}`)).size ===
      editor.columns.length;
  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setOperationError(undefined);
    try {
      const next = await saveDataPermissionDraft(draft.draft_revision, {
        ...draft.configuration,
        templates,
        bindings,
        objects: draft.configuration.objects.filter(
          (mapping) => !removedRefs.includes(mapping.object_type_ref),
        ),
      });
      setDraft(next);
      setRemovedRefs([]);
      setTemplates(next.configuration.templates);
      setBindings(next.configuration.bindings);
      message.success(t("knowledgeNetwork.dataPermissionSaved"));
    } catch (error) {
      setOperationError(dataPermissionValidationMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const publish = () => {
    if (!draft || !published) return;
    const releases = releasesFor(published, draft.configuration);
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
          const [result, active] = await Promise.all([
            getDataPermissionDraft(),
            getPublishedDataPermissions(),
          ]);
          setDraft(result);
          setPublished(active);
          setTemplates(result.configuration.templates);
          setBindings(result.configuration.bindings);
          message.success(t("knowledgeNetwork.dataPermissionPublished"));
        } finally {
          setBusy(false);
        }
      },
    });
  };
  const bindingTemplate = templates.find((item) => item.id === bindingEditor?.templateId);
  const selectedMappings =
    draft?.configuration.objects.filter((item) =>
      bindingEditor?.refs.includes(item.object_type_ref),
    ) ?? [];
  const memberBinding =
    bindingEditor?.subject.type === "department" ||
    bindingEditor?.subject.type === "organization" ||
    bindingEditor?.subject.type === "position";
  const namespaces = selectedMappings.map(
    ({ namespace: { source, provider_id, system_key, organization } }) => ({
      source,
      provider_id,
      system_key,
      organization,
    }),
  );
  const compatibleNamespace =
    !memberBinding ||
    (namespaces.every((ns) => JSON.stringify(ns) === JSON.stringify(namespaces[0])) &&
      (bindingEditor?.subject.type !== "position" || namespaces[0]?.source === "sso"));
  const bindingNamespace = selectedMappings[0]?.namespace;
  const bindingValid =
    !!bindingEditor &&
    !!bindingEditor.refs.length &&
    !!bindingEditor.subject.id.trim() &&
    (!bindingEditor.limit || !!bindingEditor.limit.id) &&
    compatibleNamespace;
  const bind = () => {
    if (!bindingEditor || !bindingValid) return;
    setBindings((current) => [
      ...current,
      {
        id: randomUUID(),
        template_id: bindingEditor.templateId,
        object_type_refs: bindingEditor.refs,
        subject: { ...bindingEditor.subject, id: bindingEditor.subject.id.trim() },
        namespace: memberBinding ? namespaces[0] : undefined,
        limit: bindingEditor.limit,
      },
    ]);
    setBindingEditor(undefined);
  };
  if (failed)
    return <Alert type="error" message={t("knowledgeNetwork.dataPermissionLoadFailed")} />;
  if (!draft || !published) return <Table loading dataSource={[]} columns={[]} />;
  const dimensionNames = [
    ...new Set(draft.configuration.objects.flatMap((mapping) => Object.keys(mapping.dimensions))),
  ];
  return (
    <Space direction="vertical" style={{ width: "100%" }} size="middle">
      <Space wrap>
        <AppButton disabled={!canWrite || busy} onClick={() => setEditor(editorFor())}>
          {t("knowledgeNetwork.dataPermissionCreateTemplate")}
        </AppButton>
        <AppButton
          type="primary"
          disabled={!canWrite || busy || !dirty}
          onClick={() => void save()}
        >
          {t("knowledgeNetwork.dataPermissionSaveDraft")}
        </AppButton>
        <AppButton
          disabled={!canWrite || busy || dirty || !hasPendingPermissionDraft(draft, published)}
          onClick={publish}
        >
          {t("knowledgeNetwork.dataPermissionPublish")}
        </AppButton>
      </Space>
      {operationError && (
        <Alert
          type="error"
          closable
          onClose={() => setOperationError(undefined)}
          message={operationError}
        />
      )}
      {draft.configuration.objects
        .filter(
          (mapping) =>
            objectNames[mapping.object_type_ref] === "" &&
            !removedRefs.includes(mapping.object_type_ref),
        )
        .map((mapping) => (
          <Alert
            key={mapping.object_type_ref}
            type="warning"
            message={labelFor(mapping.object_type_ref)}
            action={
              <AppButton
                disabled={!canWrite || busy}
                onClick={() => {
                  const ref = mapping.object_type_ref;
                  void modal.confirm({
                    title: t("knowledgeNetwork.dataPermissionRemoveUnavailableObject"),
                    content: t("knowledgeNetwork.dataPermissionRemoveUnavailableConfirm", { ref }),
                    onOk: () => {
                      setRemovedRefs((current) => [...current, ref]);
                      setBindings((current) =>
                        current.flatMap((binding) => {
                          const refs = binding.object_type_refs.filter((value) => value !== ref);
                          return refs.length ? [{ ...binding, object_type_refs: refs }] : [];
                        }),
                      );
                    },
                  });
                }}
              >
                {t("common.delete")}
              </AppButton>
            }
          />
        ))}
      <Table
        rowKey="id"
        dataSource={templates}
        columns={[
          { title: t("knowledgeNetwork.dataPermissionTemplateName"), dataIndex: "name" },
          { title: t("knowledgeNetwork.dataPermissionTemplateId"), dataIndex: "id" },
          {
            title: t("knowledgeNetwork.dataPermissionRuleTypes"),
            render: (_, item) => (
              <Space wrap>
                {!!item.base_operations?.length && (
                  <Tag>{t("knowledgeNetwork.propertyAuthorizationTabBase")}</Tag>
                )}
                {item.rows && <Tag>{t("knowledgeNetwork.rowFilterTab")}</Tag>}
                {item.columns && (
                  <Tag>{t("knowledgeNetwork.propertyAuthorizationTabProperty")}</Tag>
                )}
              </Space>
            ),
          },
          {
            title: t("knowledgeNetwork.dataPermissionBoundObjects"),
            render: (_, item) =>
              new Set(
                bindings
                  .filter((binding) => binding.template_id === item.id)
                  .flatMap((binding) => binding.object_type_refs),
              ).size,
          },
          {
            title: t("common.status"),
            render: (_, item) =>
              item.stopped
                ? t("knowledgeNetwork.dataPermissionStopped")
                : t("knowledgeNetwork.dataPermissionEnabled"),
          },
          {
            title: t("common.actions"),
            render: (_, item) => (
              <Space>
                <AppButton
                  type="link"
                  disabled={!canWrite || busy || item.stopped}
                  onClick={() =>
                    setBindingEditor({
                      templateId: item.id,
                      refs: [],
                      subject: { type: "role", id: "" },
                    })
                  }
                >
                  {t("knowledgeNetwork.dataPermissionBinding")}
                </AppButton>
                <AppButton
                  type="link"
                  disabled={!canWrite || busy}
                  onClick={() => setEditor(editorFor(item))}
                >
                  {t("common.edit")}
                </AppButton>
                <AppButton
                  type="link"
                  disabled={!canWrite || busy}
                  onClick={() =>
                    setTemplates((current) =>
                      current.map((template) =>
                        template.id === item.id
                          ? { ...template, stopped: !template.stopped }
                          : template,
                      ),
                    )
                  }
                >
                  {t(
                    item.stopped
                      ? "knowledgeNetwork.dataPermissionResumeTemplate"
                      : "knowledgeNetwork.dataPermissionStopTemplate",
                  )}
                </AppButton>
              </Space>
            ),
          },
        ]}
      />
      <Modal
        open={!!bindingEditor}
        title={t("knowledgeNetwork.dataPermissionBinding")}
        width={760}
        centered
        rootClassName={`${businessStyles.businessModal} ${styles.permissionModal}`}
        maskClosable={false}
        cancelText={t("common.cancel")}
        okText={t("knowledgeNetwork.dataPermissionAddBinding")}
        onCancel={() => setBindingEditor(undefined)}
        onOk={bind}
        okButtonProps={{ disabled: !bindingValid }}
        destroyOnHidden
      >
        {bindingEditor && (
          <Form layout="vertical" colon={false} className={businessStyles.form}>
            <Form.Item label={t("knowledgeNetwork.dataPermissionTemplate")}>
              <Typography.Text strong>{bindingTemplate?.name}</Typography.Text>
            </Form.Item>
            <Form.Item
              label={t("knowledgeNetwork.dataPermissionBoundObjects")}
              required
              htmlFor="binding-object-types"
            >
              <Select
                id="binding-object-types"
                mode="multiple"
                showSearch
                optionFilterProp="label"
                value={bindingEditor.refs}
                options={draft.configuration.objects
                  .filter((mapping) => !removedRefs.includes(mapping.object_type_ref))
                  .map((mapping) => ({
                    value: mapping.object_type_ref,
                    label: labelFor(mapping.object_type_ref),
                    disabled:
                      !objectNames[mapping.object_type_ref] ||
                      (!bindingTemplate?.base_operations?.length &&
                        !(mapping.row_managed && bindingTemplate?.rows) &&
                        !(mapping.column_managed && bindingTemplate?.columns)),
                  }))}
                onChange={(refs) =>
                  setBindingEditor({
                    ...bindingEditor,
                    refs,
                    limit: undefined,
                    subject: { ...bindingEditor.subject, id: "" },
                  })
                }
                placeholder={t("knowledgeNetwork.dataPermissionSelectObjects")}
                style={{ width: "100%" }}
              />
            </Form.Item>
            <div className={styles.subjectGrid}>
              <Form.Item
                label={t("knowledgeNetwork.dataPermissionSubjectType")}
                required
                htmlFor="binding-subject-type"
              >
                <Select
                  id="binding-subject-type"
                  value={bindingEditor.subject.type}
                  options={(
                    ["user", "role", "department", "organization", "position"] as const
                  ).map((value) => ({
                    value,
                    disabled: value === "position" && bindingNamespace?.source !== "sso",
                    label: t(`knowledgeNetwork.dataPermissionSubjects.${value}`),
                  }))}
                  onChange={(type) =>
                    setBindingEditor({
                      ...bindingEditor,
                      limit: undefined,
                      subject: { type, id: "" },
                    })
                  }
                />
              </Form.Item>
              <Form.Item label={t("knowledgeNetwork.dataPermissionSubjectId")} required>
                {bindingEditor.subject.type === "user" && bindingEditor.refs.length > 0 ? (
                  <GrantableUserPicker
                    ariaLabel={t("knowledgeNetwork.dataPermissionSubjectId")}
                    placeholder={t("knowledgeNetwork.dataPermissionSubjectId")}
                    resourceType="object_type"
                    resourceId={bindingEditor.refs[0]}
                    value={bindingEditor.subject.id || undefined}
                    onChange={(id) =>
                      setBindingEditor({
                        ...bindingEditor,
                        subject: { ...bindingEditor.subject, id: id ?? "" },
                      })
                    }
                  />
                ) : bindingEditor.subject.type === "role" && bindingEditor.refs.length > 0 ? (
                  <GrantableRolePicker
                    ariaLabel={t("knowledgeNetwork.dataPermissionSubjectId")}
                    placeholder={t("knowledgeNetwork.dataPermissionSubjectId")}
                    resourceType="object_type"
                    resourceId={bindingEditor.refs[0]}
                    value={bindingEditor.subject.id || undefined}
                    onChange={(id) =>
                      setBindingEditor({
                        ...bindingEditor,
                        subject: { ...bindingEditor.subject, id: id ?? "" },
                      })
                    }
                  />
                ) : bindingNamespace && memberBinding ? (
                  <PermissionDirectoryPicker
                    namespace={bindingNamespace}
                    kind={bindingEditor.subject.type as "department" | "organization" | "position"}
                    disabled={!compatibleNamespace}
                    value={bindingEditor.subject.id}
                    onChange={(id) =>
                      setBindingEditor({
                        ...bindingEditor,
                        subject: { ...bindingEditor.subject, id },
                      })
                    }
                  />
                ) : (
                  <Input disabled placeholder={t("knowledgeNetwork.dataPermissionSubjectId")} />
                )}
              </Form.Item>
            </div>
            {bindingEditor.subject.type === "position" && bindingNamespace && (
              <PermissionPositionLimit
                namespace={bindingNamespace}
                value={bindingEditor.limit}
                onChange={(limit) => setBindingEditor({ ...bindingEditor, limit })}
                disabled={!compatibleNamespace}
              />
            )}
            {memberBinding && bindingEditor.subject.type !== "position" && (
              <Form.Item>
                <Checkbox
                  checked={bindingEditor.subject.descendants}
                  onChange={(event) =>
                    setBindingEditor({
                      ...bindingEditor,
                      subject: { ...bindingEditor.subject, descendants: event.target.checked },
                    })
                  }
                >
                  {t("knowledgeNetwork.dataPermissionDescendants")}
                </Checkbox>
              </Form.Item>
            )}
            {!compatibleNamespace && (
              <Alert type="error" message={t("knowledgeNetwork.dataPermissionNamespaceMismatch")} />
            )}
            <section className={styles.section}>
              <h3 className={styles.sectionTitle}>
                {t("knowledgeNetwork.dataPermissionExistingBindings")}
              </h3>
              <Table
                className={styles.permissionTable}
                size="small"
                rowKey="id"
                pagination={false}
                tableLayout="fixed"
                scroll={{ x: 600 }}
                locale={{ emptyText: t("knowledgeNetwork.dataPermissionNoBindings") }}
                dataSource={bindings.filter(
                  (binding) => binding.template_id === bindingEditor.templateId,
                )}
                columns={[
                  {
                    title: t("knowledgeNetwork.dataPermissionBoundObjects"),
                    render: (_, binding) => (
                      <div className={styles.bindingObjectList}>
                        {binding.object_type_refs.map((ref) => (
                          <Typography.Text key={ref} ellipsis={{ tooltip: labelFor(ref) }}>
                            {labelFor(ref)}
                          </Typography.Text>
                        ))}
                      </div>
                    ),
                  },
                  {
                    title: t("knowledgeNetwork.dataPermissionSubjectId"),
                    width: 160,
                    render: (_, binding) => (
                      <Space direction="vertical" size={0}>
                        <PermissionRecipientLabel
                          subject={binding.subject}
                          source={binding.namespace?.source}
                          namespace={binding.namespace}
                        />
                        {binding.limit && (
                          <Typography.Text type="secondary">
                            <PermissionRecipientLabel
                              subject={binding.limit}
                              source={binding.namespace?.source}
                              namespace={binding.namespace}
                            />
                          </Typography.Text>
                        )}
                      </Space>
                    ),
                  },
                  {
                    title: t("common.actions"),
                    width: 76,
                    render: (_, binding) => (
                      <AppButton
                        type="link"
                        onClick={() =>
                          setBindings((current) => current.filter((item) => item.id !== binding.id))
                        }
                      >
                        {t("common.delete")}
                      </AppButton>
                    ),
                  },
                ]}
              />
            </section>
          </Form>
        )}
      </Modal>
      <Modal
        open={!!editor}
        title={t(
          editor?.originalId
            ? "knowledgeNetwork.dataPermissionEditTemplate"
            : "knowledgeNetwork.dataPermissionCreateTemplate",
        )}
        width={800}
        centered
        rootClassName={`${businessStyles.businessModal} ${styles.permissionModal}`}
        maskClosable={false}
        cancelText={t("common.cancel")}
        okText={t(editor?.originalId ? "common.save" : "common.create")}
        onCancel={() => setEditor(undefined)}
        onOk={apply}
        okButtonProps={{ disabled: !valid }}
        destroyOnHidden
      >
        {editor && (
          <Form layout="vertical" colon={false} className={businessStyles.form}>
            <div className={styles.metaGrid}>
              <Form.Item
                label={t("knowledgeNetwork.dataPermissionTemplateName")}
                required
                htmlFor="permission-template-name"
              >
                <Input
                  id="permission-template-name"
                  value={editor.name}
                  onChange={(e) => updateEditor({ name: e.target.value })}
                  placeholder={t("knowledgeNetwork.pleaseInput")}
                />
              </Form.Item>
              <Form.Item
                label={t("knowledgeNetwork.dataPermissionTemplateId")}
                required
                htmlFor="permission-template-code"
                validateStatus={duplicateTemplateCode ? "error" : undefined}
                help={
                  duplicateTemplateCode
                    ? t("knowledgeNetwork.dataPermissionTemplateCodeDuplicate")
                    : undefined
                }
              >
                <Input
                  id="permission-template-code"
                  disabled={!!editor.originalId}
                  value={editor.id}
                  onChange={(e) => updateEditor({ id: e.target.value })}
                  placeholder={t("knowledgeNetwork.pleaseInput")}
                />
              </Form.Item>
            </div>

            <section className={styles.section}>
              <BusinessFormSectionTitle
                title={t("knowledgeNetwork.propertyAuthorizationTabBase")}
                hint={t("knowledgeNetwork.dataPermissionBaseHint")}
              />
              <Checkbox.Group
                value={editor.base}
                options={basePermissionOperations.map((operation) => ({
                  value: operation,
                  label: t(`knowledgeNetwork.dataPermissionBaseOperations.${operation}`),
                }))}
                onChange={(base) =>
                  updateEditor({
                    base:
                      (base.includes("modify") || base.includes("delete")) &&
                      !base.includes("view_detail")
                        ? ["view_detail", ...base]
                        : base,
                  })
                }
              />
            </section>

            <section className={styles.section}>
              <BusinessFormSectionTitle
                title={t("knowledgeNetwork.rowFilterTab")}
                hint={t("knowledgeNetwork.dataPermissionRowHint")}
              />
              <Checkbox
                checked={editor.allData}
                onChange={(e) => updateEditor({ allData: e.target.checked })}
              >
                {t("knowledgeNetwork.dataPermissionAllRows")}
              </Checkbox>
              {!editor.allData && (
                <div className={styles.ruleGroups}>
                  {editor.groups.map((group, groupIndex) => (
                    <div key={groupIndex} className={styles.ruleGroup}>
                      <div className={styles.ruleGroupHeader}>
                        <Space wrap>
                          <Typography.Text strong>
                            {t("knowledgeNetwork.dataPermissionRuleGroup", {
                              index: groupIndex + 1,
                            })}
                          </Typography.Text>
                          <Typography.Text type="secondary">
                            {t("knowledgeNetwork.dataPermissionMatchAll")}
                          </Typography.Text>
                        </Space>
                        <Tooltip title={t("knowledgeNetwork.dataPermissionRemoveGroup")}>
                          <AppButton
                            type="text"
                            icon={<DeleteOutlined />}
                            aria-label={t("knowledgeNetwork.dataPermissionRemoveGroup")}
                            onClick={() =>
                              updateEditor({
                                groups: editor.groups.filter((_, i) => i !== groupIndex),
                              })
                            }
                          />
                        </Tooltip>
                      </div>
                      {!!group.length && (
                        <div className={`${styles.conditionRow} ${styles.conditionLabels}`}>
                          <span>{t("knowledgeNetwork.dataPermissionDimension")}</span>
                          <span>{t("knowledgeNetwork.dataPermissionConditionScope")}</span>
                          <span />
                        </div>
                      )}
                      {group.map((condition, index) => (
                        <div key={index} className={styles.conditionRow}>
                          <PermissionDimensionPicker
                            dimensions={dimensionNames}
                            value={condition.dimension}
                            onChange={(dimension) =>
                              updateGroup(
                                groupIndex,
                                group.map((item, i) =>
                                  i === index ? { ...item, dimension } : item,
                                ),
                              )
                            }
                          />
                          <Select
                            aria-label={t("knowledgeNetwork.dataPermissionConditionScope")}
                            value={condition.scope}
                            options={scopes.map((value) => ({
                              value,
                              label: t(`knowledgeNetwork.dataPermissionScopes.${value}`),
                            }))}
                            onChange={(scope) =>
                              updateGroup(
                                groupIndex,
                                group.map((item, i) => (i === index ? { ...item, scope } : item)),
                              )
                            }
                          />
                          <Tooltip title={t("knowledgeNetwork.dataPermissionRemoveCondition")}>
                            <AppButton
                              type="text"
                              icon={<DeleteOutlined />}
                              aria-label={t("knowledgeNetwork.dataPermissionRemoveCondition")}
                              onClick={() =>
                                updateGroup(
                                  groupIndex,
                                  group.filter((_, i) => i !== index),
                                )
                              }
                            />
                          </Tooltip>
                        </div>
                      ))}
                      <AppButton
                        type="link"
                        icon={<PlusOutlined />}
                        onClick={() =>
                          updateGroup(groupIndex, [
                            ...group,
                            { dimension: "", scope: "direct_departments" },
                          ])
                        }
                      >
                        {t("knowledgeNetwork.dataPermissionAddCondition")}
                      </AppButton>
                    </div>
                  ))}
                  <div>
                    <AppButton
                      icon={<PlusOutlined />}
                      onClick={() =>
                        updateEditor({
                          groups: [
                            ...editor.groups,
                            [{ dimension: "", scope: "direct_departments" }],
                          ],
                        })
                      }
                    >
                      {t("knowledgeNetwork.dataPermissionAddGroup")}
                    </AppButton>
                  </div>
                </div>
              )}
            </section>

            <section className={styles.section}>
              <BusinessFormSectionTitle
                title={t("knowledgeNetwork.propertyAuthorizationTabProperty")}
                hint={t("knowledgeNetwork.dataPermissionColumnHint")}
              />
              <Table
                className={styles.permissionTable}
                size="small"
                pagination={false}
                rowKey="index"
                dataSource={editor.columns.map((item, index) => ({ ...item, index }))}
                locale={{ emptyText: t("knowledgeNetwork.dataPermissionNoColumnRules") }}
                columns={[
                  {
                    title: t("knowledgeNetwork.dataPermissionColumnTargetType"),
                    width: 150,
                    render: (_, item) => (
                      <Select
                        aria-label={t("knowledgeNetwork.dataPermissionColumnTargetType")}
                        value={item.category ? "category" : "property"}
                        options={[
                          {
                            value: "category",
                            label: t("knowledgeNetwork.dataPermissionCategory"),
                          },
                          {
                            value: "property",
                            label: t("knowledgeNetwork.dataPermissionProperty"),
                          },
                        ]}
                        onChange={(kind) =>
                          updateColumn(item.index, { category: kind === "category" })
                        }
                      />
                    ),
                  },
                  {
                    title: t("knowledgeNetwork.dataPermissionColumnTarget"),
                    render: (_, item) => (
                      <Input
                        aria-label={t(
                          item.category
                            ? "knowledgeNetwork.dataPermissionCategory"
                            : "knowledgeNetwork.dataPermissionProperty",
                        )}
                        value={item.key}
                        placeholder={t(
                          item.category
                            ? "knowledgeNetwork.dataPermissionCategory"
                            : "knowledgeNetwork.dataPermissionProperty",
                        )}
                        onChange={(e) => updateColumn(item.index, { key: e.target.value })}
                      />
                    ),
                  },
                  {
                    title: t("knowledgeNetwork.dataPermissionLevel"),
                    width: 176,
                    render: (_, item) => (
                      <Select
                        aria-label={t("knowledgeNetwork.dataPermissionLevel")}
                        value={item.level}
                        options={levels.map((value) => ({
                          value,
                          label: t(`knowledgeNetwork.dataPermissionLevels.${value}`),
                        }))}
                        onChange={(level) => updateColumn(item.index, { level })}
                      />
                    ),
                  },
                  {
                    title: t("common.actions"),
                    width: 72,
                    render: (_, item) => (
                      <Tooltip title={t("knowledgeNetwork.dataPermissionRemoveColumnRule")}>
                        <AppButton
                          type="text"
                          icon={<DeleteOutlined />}
                          aria-label={t("knowledgeNetwork.dataPermissionRemoveColumnRule")}
                          onClick={() =>
                            updateEditor({
                              columns: editor.columns.filter((_, i) => i !== item.index),
                            })
                          }
                        />
                      </Tooltip>
                    ),
                  },
                ]}
              />
              <AppButton
                className={styles.addControl}
                icon={<PlusOutlined />}
                onClick={() =>
                  updateEditor({
                    columns: [...editor.columns, { category: true, key: "", level: "full" }],
                  })
                }
              >
                {t("knowledgeNetwork.dataPermissionAddColumnRule")}
              </AppButton>
            </section>
            {!!editor.name.trim() && !!editor.id.trim() && !hasTemplateRule && (
              <Typography.Text type="secondary">
                {t("knowledgeNetwork.dataPermissionTemplateRuleRequired")}
              </Typography.Text>
            )}
          </Form>
        )}
      </Modal>
    </Space>
  );
}
