/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Alert, TreeSelect } from "antd";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AppButton } from "@/framework/ui/common/AppButton";
import {
  readBusinessDirectory,
  type BusinessDirectory,
  type DirectoryProvider,
} from "../services/business-organization.service";
import type { Namespace } from "../services/data-permission.service";
import type { AdminDepartment } from "../types/admin";
import { getCachedDepartments } from "../utils/audit-lookup-cache";
import { PermissionRecipientLabel } from "./PermissionConfigurationControls";

type MemberKind = "department" | "organization" | "position";

export type PermissionSubjectSelection = {
  namespace: Namespace;
  id: string;
};

type DirectoryNode = {
  id: string;
  pId: string;
  value: string;
  title: string;
  selectable?: boolean;
  disabled?: boolean;
  isLeaf?: boolean;
  selection?: PermissionSubjectSelection;
};

type SelectedValue = { value: string; label?: ReactNode };

const localRoot = "local-directory";
const externalRoot = "external-directory";
const treeRoot = "directory-root";

function sourceKey(namespace: Namespace) {
  return JSON.stringify([
    namespace.source,
    namespace.provider_id ?? "",
    namespace.system_key ?? "",
    namespace.organization ?? "",
  ]);
}

function subjectKey(namespace: Namespace, id: string) {
  return JSON.stringify(["recipient", sourceKey(namespace), id]);
}

function group(id: string, pId: string, title: string, isLeaf = false): DirectoryNode {
  return { id, pId, value: id, title, selectable: false, isLeaf };
}

function recipient(namespace: Namespace, id: string, pId: string, title: string): DirectoryNode {
  const key = subjectKey(namespace, id);
  return { id: key, pId, value: key, title, isLeaf: true, selection: { namespace, id } };
}

function departmentNodes(
  namespace: Namespace,
  parent: string,
  departments: Array<{ id: string; name: string; parentId?: string | null }>,
) {
  const ids = new Set(departments.map((department) => department.id));
  const parents = new Set(departments.map((department) => department.parentId));
  return departments.map((department) => ({
    ...recipient(
      namespace,
      department.id,
      department.parentId && ids.has(department.parentId)
        ? subjectKey(namespace, department.parentId)
        : parent,
      department.name,
    ),
    isLeaf: !parents.has(department.id),
  }));
}

export function PermissionSubjectPicker({
  kind,
  namespace,
  value,
  disabled,
  onChange,
}: {
  kind: MemberKind;
  namespace: Namespace;
  value: string;
  disabled?: boolean;
  onChange: (selection?: PermissionSubjectSelection) => void;
}) {
  const { t } = useTranslation();
  const [providers, setProviders] = useState<DirectoryProvider[]>([]);
  const [departments, setDepartments] = useState<AdminDepartment[]>([]);
  const [directories, setDirectories] = useState<Record<string, BusinessDirectory>>({});
  const [localFailed, setLocalFailed] = useState(false);
  const [externalFailed, setExternalFailed] = useState(false);
  const [failedSource, setFailedSource] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [expanded, setExpanded] = useState<string[]>([localRoot, externalRoot]);
  const requests = useRef(new Map<string, AbortController>());
  const loadedDirectories = useRef<Record<string, BusinessDirectory>>({});
  const activeSource = sourceKey(namespace);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setLocalFailed(false);
    setExternalFailed(false);
    loadedDirectories.current = {};
    setDirectories({});
    const localRequest = (
      kind === "position" ? Promise.resolve([]) : getCachedDepartments({ skipErrorToast: true })
    )
      .then((result) => {
        if (active) setDepartments(result);
      })
      .catch(() => {
        if (active) setLocalFailed(true);
      });
    const externalRequest = readBusinessDirectory(undefined, undefined, {
      permission: true,
      signal: controller.signal,
    })
      .then((result) => {
        if (!active) return;
        setProviders(result.providers);
        setExpanded((current) => [
          ...new Set([
            ...current,
            ...(result.providers.length === 1
              ? [JSON.stringify(["provider", result.providers[0].provider_id])]
              : []),
          ]),
        ]);
      })
      .catch(() => {
        if (active) setExternalFailed(true);
      });
    void Promise.all([localRequest, externalRequest]).then(() => {
      if (active) setLoading(false);
    });
    const pending = requests.current;
    return () => {
      active = false;
      controller.abort();
      pending.forEach((request) => request.abort());
      pending.clear();
    };
  }, [kind, retry]);

  const scopes = new Map<string, Namespace>();
  const sourceNames = new Map<string, string>();
  const nodes: DirectoryNode[] = [];

  const organizationNodes = (
    source: Namespace,
    parent: string,
    names: Map<string, string>,
  ): DirectoryNode[] => {
    const roots = sourceKey(source) === activeSource ? (namespace.organization_roots ?? {}) : {};
    const organizations = new Map<string, string>();
    for (const [root, id] of Object.entries(roots)) {
      if (!organizations.has(id)) organizations.set(id, names.get(root) ?? root);
    }
    return [...organizations].map(([id, name]) => recipient(source, id, parent, `${name} (${id})`));
  };

  if (kind !== "position" && (kind !== "organization" || namespace.source === "local")) {
    const local: Namespace = { source: "local" };
    nodes.push(group(localRoot, treeRoot, t("knowledgeNetwork.dataPermissionLocal")));
    if (kind === "organization") {
      nodes.push(
        ...organizationNodes(
          local,
          localRoot,
          new Map(departments.map((item) => [item.id, item.name])),
        ),
      );
    } else {
      nodes.push(...departmentNodes(local, localRoot, departments));
    }
  }

  if (kind !== "organization" || namespace.source === "sso") {
    nodes.push(group(externalRoot, treeRoot, t("knowledgeNetwork.dataPermissionSso")));
  }
  for (const provider of providers) {
    if (
      kind === "organization" &&
      (namespace.source !== "sso" ||
        provider.provider_id !== namespace.provider_id ||
        provider.organization !== namespace.organization)
    )
      continue;
    const providerNode = JSON.stringify(["provider", provider.provider_id]);
    nodes.push(group(providerNode, externalRoot, provider.provider_name));
    for (const system of provider.systems) {
      const source: Namespace = {
        source: "sso",
        provider_id: provider.provider_id,
        system_key: system.system_key,
        organization: provider.organization,
      };
      const key = sourceKey(source);
      scopes.set(key, source);
      sourceNames.set(key, system.system_name || system.system_key);
      const directory = directories[key];
      if (
        kind === "organization" &&
        (key !== activeSource || !Object.keys(namespace.organization_roots ?? {}).length)
      )
        continue;
      nodes.push(group(key, providerNode, system.system_name || system.system_key));
      if (directory) {
        if (kind === "organization") {
          nodes.push(
            ...organizationNodes(
              source,
              key,
              new Map(directory.departments.map((item) => [item.id, item.path || item.name])),
            ),
          );
        } else if (kind === "position") {
          nodes.push(
            ...(directory.positions ?? []).map((position) =>
              recipient(source, position, key, position),
            ),
          );
        } else {
          nodes.push(
            ...departmentNodes(
              source,
              key,
              directory.departments.map((item) => ({
                id: item.id,
                name: item.name,
                parentId: item.parent_id,
              })),
            ),
          );
        }
        if (!nodes.some((node) => node.pId === key)) {
          const empty = JSON.stringify(["empty", key]);
          nodes.push({
            ...group(empty, key, t("knowledgeNetwork.dataPermissionDirectoryEmpty"), true),
            disabled: true,
          });
        }
      }
    }
  }

  const loadDirectory = useCallback(
    async (source: Namespace) => {
      const key = sourceKey(source);
      if (loadedDirectories.current[key] || requests.current.has(key)) return;
      const controller = new AbortController();
      requests.current.set(key, controller);
      setFailedSource(undefined);
      try {
        const directory = await readBusinessDirectory(source.provider_id, source.system_key, {
          permission: true,
          signal: controller.signal,
          includeOrganizationRoots: kind === "organization",
          includePositions: kind === "position",
        });
        if (controller.signal.aborted) return;
        if (
          !directory.providers.some(
            (provider) =>
              provider.provider_id === source.provider_id &&
              provider.organization === source.organization,
          )
        ) {
          throw new Error("Identity directory changed");
        }
        loadedDirectories.current[key] = directory;
        setDirectories((current) => ({ ...current, [key]: directory }));
      } catch {
        if (!controller.signal.aborted) setFailedSource(key);
      } finally {
        if (requests.current.get(key) === controller) requests.current.delete(key);
      }
    },
    [kind],
  );
  const loadSource = async (key: string) => {
    const source = scopes.get(key);
    if (source) await loadDirectory(source);
  };
  const { provider_id, system_key, organization } = namespace;
  const hasOrganizationMapping = Boolean(Object.keys(namespace.organization_roots ?? {}).length);
  useEffect(() => {
    if (namespace.source !== "sso" || !provider_id || !system_key || !organization) return;
    const provider = providers.find(
      (item) => item.provider_id === provider_id && item.organization === organization,
    );
    if (provider?.systems.some((item) => item.system_key === system_key)) {
      const source: Namespace = { source: "sso", provider_id, system_key, organization };
      setExpanded((current) => [
        ...new Set([...current, JSON.stringify(["provider", provider_id]), sourceKey(source)]),
      ]);
      if (kind !== "organization" || hasOrganizationMapping) void loadDirectory(source);
    }
  }, [
    kind,
    hasOrganizationMapping,
    namespace.source,
    provider_id,
    system_key,
    organization,
    providers,
    loadDirectory,
  ]);

  const pickerLabel = t(
    kind === "organization"
      ? "knowledgeNetwork.dataPermissionChooseOrganization"
      : kind === "position"
        ? "knowledgeNetwork.dataPermissionChoosePosition"
        : "knowledgeNetwork.dataPermissionChooseDepartment",
  );
  const selectedNode = nodes.find((node) => node.value === subjectKey(namespace, value));
  const selectedSourceName = sourceNames.get(activeSource);
  return (
    <>
      <TreeSelect<SelectedValue | undefined>
        treeDataSimpleMode={{ rootPId: treeRoot }}
        treeData={nodes}
        treeExpandedKeys={expanded}
        onTreeExpand={(keys) => setExpanded(keys.map(String))}
        loadData={(node) => loadSource(String(node.value))}
        treeLoadedKeys={Object.keys(directories)}
        listHeight={380}
        showSearch
        treeNodeFilterProp="title"
        labelInValue
        allowClear
        loading={loading}
        disabled={disabled}
        aria-label={pickerLabel}
        placeholder={pickerLabel}
        value={
          value
            ? {
                value: subjectKey(namespace, value),
                label: selectedNode ? (
                  [selectedSourceName, selectedNode.title].filter(Boolean).join(" / ")
                ) : (
                  <PermissionRecipientLabel
                    subject={{ type: kind, id: value }}
                    source={namespace.source}
                    namespace={namespace}
                    showType={false}
                  />
                ),
              }
            : undefined
        }
        onChange={(next) => {
          if (!next) {
            onChange();
            return;
          }
          const selected = nodes.find((node) => node.value === next.value)?.selection;
          if (selected) onChange(selected);
        }}
        style={{ width: "100%" }}
      />
      {(localFailed || externalFailed || failedSource) && (
        <Alert
          type="warning"
          message={t("knowledgeNetwork.dataPermissionDirectoryLookupFailed")}
          action={
            <AppButton
              type="link"
              onClick={() =>
                failedSource ? void loadSource(failedSource) : setRetry((current) => current + 1)
              }
            >
              {t("common.retry")}
            </AppButton>
          }
        />
      )}
    </>
  );
}
