/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  Alert,
  Checkbox,
  Col,
  Empty,
  Form,
  Input,
  Row,
  Select,
  Spin,
  TreeSelect,
  Tooltip,
} from "antd";
import { ApartmentOutlined, BankOutlined } from "@ant-design/icons";
import { BusinessTree } from "@/framework/ui/common/BusinessTreePanel";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getCachedDepartments, getCachedUser } from "../utils/audit-lookup-cache";
import { getRole } from "../services/admin.service";
import { listGrantableDepartmentsForObject } from "../services/authz.service";
import {
  readBusinessDirectory,
  type DirectoryDepartment,
  type DirectoryProvider,
} from "../services/business-organization.service";
import type { AdminDepartment } from "../types/admin";
import type { Namespace, Selector } from "../services/data-permission.service";

function departmentLabel(dept: AdminDepartment, byId: Map<string, AdminDepartment>) {
  const path = [dept.name];
  const seen = new Set([dept.id]);
  let parent = dept.parentId;
  while (parent && !seen.has(parent)) {
    seen.add(parent);
    const node = byId.get(parent);
    if (!node) break;
    path.unshift(node.name);
    parent = node.parentId;
  }
  return path.join(" / ");
}

function departmentTree(
  departments: Array<{ id: string; name: string; parentId?: string | null; path?: string }>,
) {
  const byId = new Map(departments.map((dept) => [dept.id, dept]));
  return departments.map((dept) => ({
    id: dept.id,
    pId: dept.parentId && byId.has(dept.parentId) ? dept.parentId : "0",
    value: dept.id,
    title: dept.path || dept.name,
  }));
}

export function PermissionDirectoryPicker({
  namespace,
  kind,
  value,
  onChange,
  disabled,
  root = false,
  permission = true,
  inline = false,
  platformTree = false,
  departmentOnly = false,
  grantObjectTypeRef,
  systemName,
  placeholder: customPlaceholder,
}: {
  namespace: Namespace;
  kind: "department" | "organization" | "position";
  value: string;
  onChange: (value: string, label?: string) => void;
  disabled?: boolean;
  root?: boolean;
  permission?: boolean;
  inline?: boolean;
  platformTree?: boolean;
  departmentOnly?: boolean;
  grantObjectTypeRef?: string;
  systemName?: string;
  placeholder?: string;
}) {
  const { t } = useTranslation();
  const [keyword, setKeyword] = useState("");
  const [departments, setDepartments] = useState<AdminDepartment[]>([]);
  const [external, setExternal] = useState<DirectoryDepartment[]>([]);
  const [positions, setPositions] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const local = namespace.source === "local";
  const { provider_id, system_key, organization } = namespace;
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setDepartments([]);
    setExternal([]);
    setPositions([]);
    setFailed(false);
    if (
      (kind === "position" && local) ||
      (!local && (!provider_id || !system_key || !organization))
    ) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const request = local
      ? grantObjectTypeRef
        ? listGrantableDepartmentsForObject(grantObjectTypeRef, controller.signal).then(
            (result) => {
              if (!active) return;
              setDepartments(result.departments);
            },
          )
        : getCachedDepartments({ skipErrorToast: true }).then((result) => {
            if (active) setDepartments(result);
          })
      : readBusinessDirectory(provider_id, system_key, {
          permission,
          includeOrganizationRoots: root,
          includePositions: kind === "position",
          signal: controller.signal,
        }).then((result) => {
          if (active) {
            if (
              !result.providers.some(
                (provider) =>
                  provider.provider_id === provider_id && provider.organization === organization,
              )
            ) {
              setFailed(true);
              return;
            }
            setExternal(result.departments);
            setPositions(result.positions ?? []);
          }
        });
    void request
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [local, provider_id, system_key, organization, permission, root, kind, grantObjectTypeRef]);
  const byId = new Map(departments.map((department) => [department.id, department]));
  const externalById = new Map(external.map((department) => [department.id, department]));
  const label = (id: string) =>
    local
      ? byId.has(id)
        ? departmentLabel(byId.get(id)!, byId)
        : id
      : externalById.get(id)?.path || externalById.get(id)?.name || id;
  const displayPath = (id: string) => {
    const path = label(id);
    return systemName ? `${systemName} / ${path.replace(/^\/+/, "")}` : path;
  };
  const entries = local
    ? departments.map((dept) => ({
        id: dept.id,
        name: dept.name,
        parentId: dept.parentId,
        path: platformTree
          ? [
              dept.name,
              dept.source === "sso" && t("systemAdmin.users.identitySources.sso"),
              dept.type === "org" && t("systemAdmin.users.deptDrawer.typeOrg"),
            ]
              .filter(Boolean)
              .join(" · ")
          : departmentLabel(dept, byId),
      }))
    : external.map((dept) => ({
        id: dept.id,
        name: dept.name,
        parentId: dept.parent_id,
        path: displayPath(dept.id),
      }));
  const placeholder =
    customPlaceholder ??
    t(
      kind === "organization"
        ? "knowledgeNetwork.dataPermissionChooseOrganization"
        : root
          ? "knowledgeNetwork.dataPermissionRootId"
          : "knowledgeNetwork.dataPermissionChooseDepartment",
    );
  if (kind === "position") {
    const positionPlaceholder = t("knowledgeNetwork.dataPermissionChoosePosition");
    const options = positions.map((title) => ({ value: title, label: title, disabled: false }));
    if (value && !positions.includes(value)) {
      options.push({
        value,
        label: `${value} (${t("knowledgeNetwork.dataPermissionPositionNoOccupants")})`,
        disabled: true,
      });
    }
    return (
      <>
        <Select
          showSearch
          optionFilterProp="label"
          allowClear
          value={value || undefined}
          loading={loading}
          disabled={disabled || failed || local || !provider_id || !system_key || !organization}
          aria-label={positionPlaceholder}
          placeholder={positionPlaceholder}
          options={options}
          onChange={(next) => onChange(next ?? "")}
          style={{ width: "100%" }}
        />
        {failed && (
          <Alert
            type="warning"
            message={t("knowledgeNetwork.dataPermissionDirectoryLookupFailed")}
          />
        )}
      </>
    );
  }
  if (kind === "organization") {
    const options = [
      ...new Map(
        Object.entries(namespace.organization_roots ?? {}).map(([id, org]) => [
          org,
          { value: org, label: `${displayPath(id)} (${org})` },
        ]),
      ).values(),
    ];
    return (
      <Select
        showSearch
        optionFilterProp="label"
        allowClear
        value={value || undefined}
        loading={loading}
        disabled={disabled || failed || loading}
        aria-label={placeholder}
        placeholder={placeholder}
        options={options}
        onChange={(next) => onChange(next ?? "")}
        style={{ minWidth: 220 }}
      />
    );
  }
  const treeData = departmentTree(entries).map((node) => ({
    ...node,
    selectedLabel: platformTree ? label(node.id) : node.title,
    selectable: !departmentOnly || byId.get(node.id)?.type !== "org",
  }));
  if (inline) {
    const query = keyword.trim().toLowerCase();
    const visible = new Set<string>();
    const nodes = new Map(treeData.map((node) => [node.id, node]));
    for (const node of treeData) {
      if (!node.title.toLowerCase().includes(query)) continue;
      let current = nodes.get(node.id);
      while (current && !visible.has(current.id)) {
        visible.add(current.id);
        current = nodes.get(current.pId);
      }
    }
    const children = new Map<string, typeof treeData>();
    for (const node of treeData) {
      if (!visible.has(node.id)) continue;
      const siblings = children.get(node.pId) ?? [];
      siblings.push(node);
      children.set(node.pId, siblings);
    }
    const buildTree = (id: string): import("antd").TreeDataNode[] =>
      (children.get(id) ?? []).map((node) => ({
        key: node.id,
        title: (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            {byId.get(node.id)?.type === "org" ? <BankOutlined /> : <ApartmentOutlined />}
            <span>{node.title}</span>
          </span>
        ),
        selectable: node.selectable,
        children: buildTree(node.id),
      }));
    return (
      <>
        <Input
          allowClear
          value={keyword}
          disabled={disabled}
          onChange={(event) => setKeyword(event.target.value)}
          aria-label={t("systemAdmin.users.deptNode.deptSearchPlaceholder")}
          placeholder={t("systemAdmin.users.deptNode.deptSearchPlaceholder")}
        />
        {loading ? (
          <Spin />
        ) : failed ? (
          <Alert
            type="warning"
            message={t("knowledgeNetwork.dataPermissionDirectoryLookupFailed")}
          />
        ) : !visible.size ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={t("systemAdmin.users.deptNode.searchEmpty")}
          />
        ) : (
          <BusinessTree
            key={query}
            disabled={disabled}
            defaultExpandAll
            selectedKeys={value ? [value] : []}
            treeData={buildTree("0")}
            onSelect={(keys) => {
              const id = String(keys[0] ?? "");
              onChange(id, byId.get(id)?.name);
            }}
          />
        )}
      </>
    );
  }
  // A historical value remains visible but cannot be selected as a new grant.
  if (value && !entries.some((item) => item.id === value)) {
    treeData.push({
      id: value,
      pId: "0",
      value,
      title: `${value} (${t("knowledgeNetwork.dataPermissionUnmapped")})`,
      selectedLabel: `${value} (${t("knowledgeNetwork.dataPermissionUnmapped")})`,
      selectable: false,
      disabled: true,
    } as (typeof treeData)[number] & { disabled: boolean });
  }
  return (
    <>
      <TreeSelect
        treeDataSimpleMode={{ rootPId: "0" }}
        showSearch
        treeNodeFilterProp="title"
        treeNodeLabelProp="selectedLabel"
        allowClear
        value={value || undefined}
        treeData={treeData}
        loading={loading}
        disabled={
          disabled ||
          failed ||
          (!!grantObjectTypeRef && loading) ||
          (!local && (loading || !provider_id || !system_key || !organization))
        }
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={(next) => onChange(next ?? "")}
        style={{ minWidth: 220, width: "100%" }}
      />
      {failed && (
        <Alert type="warning" message={t("knowledgeNetwork.dataPermissionDirectoryLookupFailed")} />
      )}
    </>
  );
}

export function PermissionPositionLimit({
  namespace,
  value,
  onChange,
  disabled,
}: {
  namespace: Namespace;
  value?: Selector;
  onChange: (value?: Selector) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Form.Item label={t("knowledgeNetwork.dataPermissionPositionDepartmentScope")}>
      <Checkbox
        disabled={disabled}
        checked={Boolean(value)}
        onChange={(event) =>
          onChange(event.target.checked ? { type: "department", id: "" } : undefined)
        }
      >
        {t("knowledgeNetwork.dataPermissionPositionLimitDepartment")}
      </Checkbox>
      {value && (
        <>
          <PermissionDirectoryPicker
            namespace={namespace}
            kind={value.type === "organization" ? "organization" : "department"}
            value={value.id}
            disabled={disabled}
            onChange={(id) => onChange({ ...value, id })}
          />
          <Checkbox
            disabled={disabled}
            checked={!!value.descendants}
            onChange={(event) => onChange({ ...value, descendants: event.target.checked })}
          >
            {t("knowledgeNetwork.dataPermissionDescendants")}
          </Checkbox>
        </>
      )}
    </Form.Item>
  );
}

export function PermissionExternalIdentityFields({
  namespace,
  onChange,
  disabled,
  permission = true,
}: {
  namespace: Namespace;
  onChange: (namespace: Namespace) => void;
  disabled?: boolean;
  permission?: boolean;
}) {
  const { t } = useTranslation();
  const [providers, setProviders] = useState<DirectoryProvider[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void readBusinessDirectory(undefined, undefined, {
      permission,
      signal: controller.signal,
    })
      .then((result) => setProviders(result.providers))
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [permission]);
  const provider = providers.find((item) => item.provider_id === namespace.provider_id);
  const providerOptions = providers.map((item) => ({
    value: item.provider_id,
    label: item.provider_name || item.provider_id,
    disabled: false,
  }));
  if (namespace.provider_id && !provider)
    providerOptions.push({
      value: namespace.provider_id,
      label: `${namespace.provider_id} (${t("knowledgeNetwork.dataPermissionUnmapped")})`,
      disabled: true,
    });
  const systemOptions = (provider?.systems ?? []).map((system) => ({
    value: system.system_key,
    label: `${system.system_name} (${system.system_key})`,
    disabled: false,
  }));
  if (namespace.system_key && !systemOptions.some((item) => item.value === namespace.system_key)) {
    systemOptions.push({
      value: namespace.system_key,
      label: `${namespace.system_key} (${t("knowledgeNetwork.dataPermissionUnmapped")})`,
      disabled: true,
    });
  }
  const organizationOptions = provider
    ? [{ value: provider.organization, label: provider.organization }]
    : [];
  if (
    namespace.organization &&
    !organizationOptions.some((item) => item.value === namespace.organization)
  ) {
    organizationOptions.push({
      value: namespace.organization,
      label: `${namespace.organization} (${t("knowledgeNetwork.dataPermissionUnmapped")})`,
    });
  }
  const label = t("knowledgeNetwork.dataPermissionProvider");
  return (
    <>
      {failed && (
        <Alert type="warning" message={t("knowledgeNetwork.dataPermissionDirectoryLookupFailed")} />
      )}
      <Row gutter={16}>
        <Col xs={24} md={8}>
          <Form.Item label={label} required>
            <Select
              aria-label={label}
              placeholder={label}
              showSearch
              optionFilterProp="label"
              disabled={disabled || failed}
              loading={loading}
              value={namespace.provider_id || undefined}
              options={providerOptions}
              onChange={(provider_id) => {
                const selected = providers.find((item) => item.provider_id === provider_id);
                onChange({ source: "sso", provider_id, organization: selected?.organization });
              }}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item label={t("knowledgeNetwork.dataPermissionSystemKey")} required>
            <Select
              aria-label={t("knowledgeNetwork.dataPermissionSystemKey")}
              showSearch
              optionFilterProp="label"
              placeholder={t("knowledgeNetwork.dataPermissionSystemKey")}
              value={namespace.system_key}
              disabled={disabled || !provider || failed}
              loading={loading}
              options={systemOptions}
              onChange={(system_key) =>
                onChange({ ...namespace, system_key, organization_roots: undefined })
              }
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item label={t("knowledgeNetwork.dataPermissionSsoOrganization")} required>
            <Select
              aria-label={t("knowledgeNetwork.dataPermissionSsoOrganization")}
              placeholder={t("knowledgeNetwork.dataPermissionSsoOrganization")}
              disabled={disabled || !provider || failed}
              value={namespace.organization || undefined}
              options={organizationOptions}
              onChange={(organization) =>
                onChange({
                  ...namespace,
                  organization,
                  system_key: undefined,
                  organization_roots: undefined,
                })
              }
            />
          </Form.Item>
        </Col>
      </Row>
    </>
  );
}

// Share in-flight label lookups for grants from the same external system.
const directoryLabelRequests = new Map<string, Promise<DirectoryDepartment[]>>();
function readDirectoryLabels(providerId: string, systemKey: string) {
  const key = JSON.stringify([providerId, systemKey]);
  const existing = directoryLabelRequests.get(key);
  if (existing) return existing;
  const request = readBusinessDirectory(providerId, systemKey, {
    permission: true,
    includeOrganizationRoots: true,
  })
    .then((directory) => directory.departments)
    .finally(() => directoryLabelRequests.delete(key));
  directoryLabelRequests.set(key, request);
  return request;
}

export function PermissionRecipientLabel({
  subject,
  source,
  namespace,
  showType = true,
}: {
  subject: Selector;
  source?: Namespace["source"];
  namespace?: Namespace;
  showType?: boolean;
}) {
  const { t } = useTranslation();
  const { provider_id, system_key, organization } = namespace ?? {};
  const namespaceKey = JSON.stringify([provider_id, system_key, organization]);
  const [resolved, setResolved] = useState<{
    id: string;
    type: Selector["type"];
    source?: Namespace["source"];
    name: string;
    namespaceKey: string;
  }>();
  useEffect(() => {
    let active = true;
    const resolve = async () => {
      if (subject.type === "user") return (await getCachedUser(subject.id))?.name;
      if (subject.type === "role")
        return (await getRole(subject.id, { skipErrorToast: true })).name;
      if (subject.type === "department" && source === "local")
        return (await getCachedDepartments({ skipErrorToast: true })).find(
          (dept) => dept.id === subject.id,
        )?.name;
      if (subject.type === "department" && source === "sso" && provider_id && system_key) {
        const departments = await readDirectoryLabels(provider_id, system_key);
        return departments.find((dept) => dept.id === subject.id)?.name;
      }
      return undefined;
    };
    void resolve()
      .then((name) => {
        if (active && name)
          setResolved({ id: subject.id, type: subject.type, source, name, namespaceKey });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [subject.id, subject.type, source, provider_id, system_key, namespaceKey]);
  const name =
    resolved?.id === subject.id &&
    resolved?.type === subject.type &&
    resolved?.source === source &&
    resolved.namespaceKey === namespaceKey
      ? resolved.name
      : subject.id;
  return (
    <Tooltip title={subject.id}>
      {showType ? `${t(`knowledgeNetwork.dataPermissionSubjects.${subject.type}`)} · ` : ""}
      {name}
    </Tooltip>
  );
}
