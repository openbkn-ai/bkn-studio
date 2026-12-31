/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  ApartmentOutlined,
  CheckCircleOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  CloseCircleOutlined,
  GlobalOutlined,
  InfoCircleOutlined,
  LockOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  TeamOutlined,
  UserOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import {
  Alert,
  Avatar,
  Checkbox,
  Drawer,
  Empty,
  Input,
  Space,
  Spin,
  Segmented,
  Select,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import type { RowFilterSubject } from "../types/row-filter-authorization";
import {
  GrantSourceDrawer,
  Grantor,
  type PermissionListRow,
  type GrantRecipient,
} from "../components/object-type/data-permission/PermissionRuleList";
import { useCallback, useEffect, useMemo, useRef, useState, type Key, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import { CAPABILITIES } from "@/framework/entitlement/capabilities";
import { EditionBadge } from "@/framework/entitlement/EditionBadge";
import { RequireEdition } from "@/framework/entitlement/RequireEdition";
import { useCapability } from "@/framework/entitlement/use-entitlement";
import { useAppServices } from "@/framework/context/use-app-services";
import { hasPermissions } from "@/framework/permission/has-permissions";
import { extractRequestErrorMessage, readErrorDetails } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import {
  BaseOperationPermissionEditor,
  GrantableRolePicker,
  GrantableUserPicker,
  PermissionDirectoryPicker,
  PermissionRecipientLabel,
  useBaseOperationChoices,
} from "@/modules/system-admin";
import { listDepartmentMemberIds } from "@/modules/system-admin/services/admin.service";
import { AuthorizationRegistryFailureAlert } from "@/modules/system-admin/components/AuthorizationRegistryFailureAlert";
import { ObjectTypeDataAttributeFormDrawer } from "@/modules/knowledge-network/components/object-type/data-attribute/ObjectTypeDataAttributeFormDrawer";
import { DataPermissionPanel } from "@/modules/knowledge-network/components/object-type/data-permission/DataPermissionPanel";
import { RowFilterAuthorizationPanel } from "@/modules/knowledge-network/components/object-type/row-filter/RowFilterAuthorizationPanel";
import { KnowledgeNetworkResourceConfigShell } from "@/modules/knowledge-network/components/shared/KnowledgeNetworkResourceConfigShell";
import { useKnowledgeNetworkCanOperate } from "@/modules/knowledge-network/hooks/useKnowledgeNetworkCanModify";
import { knowledgeNetworkReturnPath } from "@/modules/knowledge-network/lib/knowledge-network-navigation";
import {
  getKnowledgeNetworkObjectTypeDetail,
  getObjectTypePropertyMask,
  updateObjectTypePropertyMask,
} from "@/modules/knowledge-network/services/object-type.service";
import {
  getEffectivePropertySnapshot,
  listPropertyGrantSnapshot,
  patchPropertyGrants,
} from "@/modules/knowledge-network/services/property-authorization.service";
import type {
  ObjectTypeDataProperty,
  ObjectTypeDetail,
  PropertyAccessLevel,
  PropertyAccessSelection,
  PropertyGrantSnapshot,
  PropertyGrantSubject,
  PropertyGrantSubjectType,
} from "@/modules/knowledge-network/types/knowledge-network";
import type { PublishedPermissionModel } from "../services/data-permission.service";
import {
  applyPropertySelectionBatch,
  basePropertyAccessLevel,
  propertyAccessRowState,
  propertyMaskState,
  summarizePropertyGrantChanges,
} from "@/modules/knowledge-network/utils/property-authorization";
import { authzPoints } from "@/modules/system-admin/permissions";
import {
  type GrantableRole,
  getNetworkPermissionSources,
  type PermissionSourceDecision,
  listGrantableRolesForObject,
  listObjectGrantsForObject,
  projectNetworkPermissions,
  revokeObjectGrantsForObject,
  upsertObjectGrantForObject,
} from "@/modules/system-admin/services/authz.service";
import type { AdminUser } from "@/modules/system-admin/types/admin";
import type {
  GrantAuthoritySource,
  GrantEffect,
  GrantRecord,
  ObjectGrant,
} from "@/modules/system-admin/types/authz";
import { HIDDEN_INSTANCE_OPS } from "@/modules/system-admin/utils/authz-catalog";
import {
  canManageGrantSource,
  grantCreatorUserId,
  isDelegatedSelfViewDeny,
  isDelegateProtectedGrant,
  isRoleGrantSubject,
  isSelfAuthorizeLockout,
  managedObjectGrantOperations,
  managedObjectGrantSources,
  objectGrantMatchesSubject,
  PUBLIC_ACCESSOR_ID,
} from "@/modules/system-admin/utils/object-grant-guards";
import { useAuthorizationRegistry } from "@/modules/system-admin/hooks/use-authorization-registry";

import styles from "./ObjectTypeAuthorizationScene.module.css";
import { useAssistantPage } from "@/shared/assistant";

type AuthorizationTab = "base" | "row-filter" | "property";
type PropertyFilter = "all" | "explicit" | "inherit" | "invalid";

type PropertyRow = Pick<ObjectTypeDataProperty, "name" | "displayName" | "type"> & {
  effective: PropertyAccessLevel;
  explicit: PropertyAccessSelection;
  maskState: "configured" | "missing" | "invalid" | "unsupported";
  source: string;
};

type GrantSourceRow = GrantRecord & {
  grantIds: string[];
};

type BindingSourceRow = Pick<GrantRecord, "operation" | "effect"> & {
  bindingId: string;
  createdBy?: string;
  createdAt?: string;
  policySource: "automatic_template";
};
type SourceRow = GrantSourceRow | BindingSourceRow;

const LEVELS: PropertyAccessSelection[] = ["inherit", "none", "schema", "masked", "full"];
const MAX_PROPERTY_GRANT_CHANGES = 200;
const PROPERTY_GRANT_AUDIT_REASON = "updated-from-object-type-authorization";
const PROPERTY_PAGE_SIZE = 50;

function mergeUsers(primary: AdminUser[], secondary: AdminUser[]) {
  return [...new Map([...primary, ...secondary].map((user) => [user.id, user])).values()];
}

function grantGranteeLabel(grant: ObjectGrant, user?: AdminUser) {
  return grant.accessorName || grant.accessorAccount || user?.name;
}

function collapseGrantSources(records: GrantRecord[]): GrantSourceRow[] {
  const grouped = new Map<string, GrantSourceRow>();
  for (const record of records) {
    const key = [
      record.accessorId,
      record.active,
      record.authoritySource,
      record.createdBy,
      record.effect,
      record.inherited,
      record.operation,
      record.policySource,
    ].join("\u0000");
    const current = grouped.get(key);
    if (current) {
      current.grantIds.push(record.grantId);
      continue;
    }
    grouped.set(key, { ...record, grantIds: [record.grantId] });
  }
  return [...grouped.values()];
}

export function ObjectTypeAuthorizationScene() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { message, modal, runtimeConfig } = useAppServices();
  const { catalogError, catalogLoading, operationsForType, retryAuthorizationRegistry } =
    useAuthorizationRegistry();
  const { networkId = "", objectTypeId = "" } = useParams<{
    networkId: string;
    objectTypeId: string;
  }>();
  const propertyCapability = useCapability(CAPABILITIES.PERM_OBJECT_LEVEL);
  const propertyAvailable = propertyCapability === "available";
  const networkAuthorized = useKnowledgeNetworkCanOperate(networkId, "authorize");
  const objectTypeRef = `${networkId}/${objectTypeId}`;
  const detailPath = `/knowledge-network/workspace/${networkId}/object-types/${objectTypeId}/detail`;
  const returnPath = knowledgeNetworkReturnPath(networkId, location.state, detailPath);
  const matrixState = location.state as {
    matrixReturn?: unknown;
    matrixTarget?: {
      networkId: string;
      objectId: string;
      tab: AuthorizationTab;
      subject: { type: GrantRecipient["type"]; id: string; name: string };
      descendants: boolean;
    };
  } | null;
  const matrixTarget = matrixState?.matrixTarget;
  const fromMatrix =
    matrixTarget?.networkId === networkId &&
    matrixTarget.objectId === objectTypeId &&
    ["base", "row-filter", "property"].includes(matrixTarget.tab) &&
    ["department", "user", "role"].includes(matrixTarget.subject?.type) &&
    matrixTarget.subject.id
      ? matrixTarget
      : undefined;
  const returnToWorkspace = () =>
    navigate(returnPath, {
      state: fromMatrix ? { matrixReturn: matrixState?.matrixReturn } : undefined,
    });
  const configurationSearch = useMemo(() => new URLSearchParams(window.location.search), []);
  const configurationRequesterID = configurationSearch.get("requester_id") ?? undefined;
  const grantParams = new URLSearchParams(location.search);
  const editorTab = grantParams.has("base_grant")
    ? "base"
    : grantParams.has("row_grant")
      ? "row-filter"
      : grantParams.has("column_grant")
        ? "property"
        : undefined;
  const grantEditorRequest =
    grantParams.get("base_grant") ??
    grantParams.get("row_grant") ??
    grantParams.get("column_grant") ??
    undefined;
  const changeGrantEditorRequest = (request?: string) => {
    const params = new URLSearchParams(location.search);
    params.delete("base_grant");
    params.delete("row_grant");
    params.delete("column_grant");
    if (request)
      params.set(
        activeTab === "base"
          ? "base_grant"
          : activeTab === "row-filter"
            ? "row_grant"
            : "column_grant",
        request,
      );
    void navigate(
      { pathname: location.pathname, search: params.toString() },
      { replace: !request, state: location.state },
    );
  };
  const currentPermissions = runtimeConfig.currentUser.permissions;
  const isAdminGrantor = hasPermissions({
    currentPermissions,
    requiredPermissions: authzPoints.grant,
  });
  const isAdminRevoker = hasPermissions({
    currentPermissions,
    requiredPermissions: authzPoints.revoke,
  });
  const canReadUserRowFilters =
    networkAuthorized ||
    hasPermissions({
      currentPermissions,
      requiredPermissions: authzPoints.review,
    });
  const canWriteUserRowFilters = networkAuthorized || (isAdminGrantor && isAdminRevoker);
  const canReadRoleRowFilters =
    networkAuthorized ||
    hasPermissions({
      currentPermissions,
      requiredPermissions: "admin-role:view",
    });
  const canWriteRoleRowFilters =
    networkAuthorized ||
    hasPermissions({
      currentPermissions,
      requiredPermissions: authzPoints.rolePermissions,
    });
  const canUseRoleSubjects = canReadRoleRowFilters && canWriteRoleRowFilters;
  const canReadAnyRowFilters = canReadUserRowFilters || canReadRoleRowFilters;
  const canReadDataPermissions = hasPermissions({
    currentPermissions,
    requiredPermissions: authzPoints.review,
  });

  const [detail, setDetail] = useState<ObjectTypeDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [baseLoading, setBaseLoading] = useState(true);
  const [baseLoadError, setBaseLoadError] = useState<string>();
  const [loadedBaseRef, setLoadedBaseRef] = useState<string>();
  const activeBaseRef = useRef(objectTypeRef);
  const baseRequestId = useRef(0);
  const baseReady = !baseLoading && loadedBaseRef === objectTypeRef;
  const [baseBusy, setBaseBusy] = useState(false);
  const [objectGrants, setObjectGrants] = useState<ObjectGrant[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [roles, setRoles] = useState<GrantableRole[]>([]);
  const [candidateUserId, setCandidateUserId] = useState<string>();
  const [candidateSubjectType, setCandidateSubjectType] = useState<GrantRecipient["type"]>("user");
  const [candidateDescendants, setCandidateDescendants] = useState(false);
  const [candidateEffect, setCandidateEffect] = useState<GrantEffect>("allow");
  const [candidateOperations, setCandidateOperations] = useState<string[]>([]);
  const [sourceTarget, setSourceTarget] = useState<ObjectGrant>();
  const [sourceOperation, setSourceOperation] = useState<string>();
  const [bindingDetails, setBindingDetails] = useState<{
    bindingId: string;
    row: PermissionListRow;
    removeOperation?: (operation: string) => Promise<boolean>;
  }>();
  const [activeTab, setActiveTab] = useState<AuthorizationTab>(
    editorTab ??
      fromMatrix?.tab ??
      (configurationRequesterID && canReadUserRowFilters ? "row-filter" : "base"),
  );
  useEffect(() => {
    if (editorTab) setActiveTab(editorTab);
  }, [editorTab]);
  const [grantEditorBusy, setGrantEditorBusy] = useState(false);
  const [rowEditorBusy, setRowEditorBusy] = useState(false);
  const [rowEditorCanSubmit, setRowEditorCanSubmit] = useState(false);
  const rowEditorRef = useRef<{ submit: () => Promise<void> }>(null);
  const unified = canReadDataPermissions && propertyAvailable;
  const inline = unified && (!grantEditorRequest || grantEditorRequest === "new");
  const embeddedProperty = unified && activeTab === "property";
  const [manualEditorOpen, setManualEditorOpen] = useState(false);
  const [subjectKind, setSubjectKind] = useState<GrantRecipient["type"]>("user");
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [onlyGranted, setOnlyGranted] = useState(false);
  const [workspaceEditing, setWorkspaceEditing] = useState(false);
  const [operationSources, setOperationSources] = useState<PermissionSourceDecision[]>([]);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourcesFailed, setSourcesFailed] = useState(false);
  const [filterDepartment, setFilterDepartment] = useState("");
  const [departmentMembers, setDepartmentMembers] = useState<ReadonlySet<string>>();
  const [filterFailed, setFilterFailed] = useState(false);
  useEffect(() => {
    setDepartmentMembers(undefined);
    setFilterFailed(false);
    if (!filterDepartment) return;
    let current = true;
    void listDepartmentMemberIds(filterDepartment, { skipErrorToast: true })
      .then((ids) => {
        if (current) setDepartmentMembers(new Set(ids));
      })
      .catch(() => {
        if (current) setFilterFailed(true);
      });
    return () => {
      current = false;
    };
  }, [filterDepartment]);
  const [manualSubject, setManualSubject] = useState<GrantRecipient>();
  const [manualRevision, setManualRevision] = useState(0);
  const [subjectType, setSubjectType] = useState<PropertyGrantSubjectType>("user");
  const [subjectId, setSubjectId] = useState<string>();
  const [propertyKeyword, setPropertyKeyword] = useState("");
  const [propertyFilter, setPropertyFilter] = useState<PropertyFilter>("all");
  const [selectedProperties, setSelectedProperties] = useState<Key[]>([]);
  const [columnModel, setColumnModel] = useState<PublishedPermissionModel>();
  const [columnDepartmentScopes, setColumnDepartmentScopes] = useState(
    new Map<string, Set<boolean>>(),
  );
  const [grantSnapshot, setGrantSnapshot] = useState<PropertyGrantSnapshot | null>(null);
  const [effectiveGrant, setEffectiveGrant] = useState<ObjectGrant>();
  const [propertyLoading, setPropertyLoading] = useState(false);
  const [projectionFailed, setProjectionFailed] = useState(false);
  const [propertyRetry, setPropertyRetry] = useState(0);
  const [propertySaving, setPropertySaving] = useState(false);
  const [draft, setDraft] = useState<Map<string, PropertyAccessSelection>>(new Map());
  const [editingMask, setEditingMask] = useState<{
    property: ObjectTypeDataProperty;
    target: { revision?: string };
  }>();
  const [loadingMask, setLoadingMask] = useState<string>();
  const [maskRevision, setMaskRevision] = useState(0);
  const [rowFilterDirty, setRowFilterDirty] = useState(false);
  const [dataPermissionDirty, setDataPermissionDirty] = useState(false);
  const [rowFilterDiscardNonce, setRowFilterDiscardNonce] = useState(0);
  const [dataPermissionDiscardNonce, setDataPermissionDiscardNonce] = useState(0);

  const loadBase = useCallback(
    async (signal?: AbortSignal) => {
      if (activeBaseRef.current !== objectTypeRef) return;
      const requestId = ++baseRequestId.current;
      const isCurrent = () =>
        !signal?.aborted &&
        activeBaseRef.current === objectTypeRef &&
        baseRequestId.current === requestId;
      setBaseLoading(true);
      setBaseLoadError(undefined);
      try {
        const [grantResult, roleResult] = await Promise.all([
          listObjectGrantsForObject("object_type", objectTypeRef),
          listGrantableRolesForObject("object_type", objectTypeRef).catch(() => null),
        ]);
        if (!isCurrent()) return;
        setObjectGrants(grantResult.grants);
        setUsers((current) => mergeUsers(current, grantResult.accounts));
        setRoles(roleResult ?? []);
        setLoadedBaseRef(objectTypeRef);
      } catch (error) {
        if (!isCurrent()) return;
        setLoadedBaseRef(undefined);
        setObjectGrants([]);
        setUsers([]);
        setRoles([]);
        setCandidateUserId(undefined);
        setCandidateOperations([]);
        setBaseLoadError(extractRequestErrorMessage(error));
      } finally {
        if (isCurrent()) setBaseLoading(false);
      }
    },
    [objectTypeRef],
  );

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    activeBaseRef.current = objectTypeRef;
    const initialSubject = fromMatrix?.subject;
    setManualSubject(
      initialSubject
        ? initialSubject.type === "department"
          ? { type: "department", id: initialSubject.id, descendants: !!fromMatrix?.descendants }
          : { type: initialSubject.type, id: initialSubject.id }
        : configurationRequesterID && canReadUserRowFilters
          ? { type: "user", id: configurationRequesterID }
          : undefined,
    );
    setSubjectKind(initialSubject?.type ?? "user");
    setOnlyGranted(false);
    setWorkspaceEditing(false);
    setUsers([]);
    setFilterDepartment("");
    setSubjectId(undefined);
    setDraft(new Map());
    setLoading(true);
    setCandidateUserId(undefined);
    setCandidateOperations([]);
    setCandidateEffect("allow");
    void getKnowledgeNetworkObjectTypeDetail(networkId, objectTypeId)
      .then((result) => {
        if (!cancelled) {
          setDetail(result);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          void message.error(extractRequestErrorMessage(error));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    void loadBase(controller.signal);
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    loadBase,
    message,
    networkId,
    objectTypeId,
    objectTypeRef,
    configurationRequesterID,
    canReadUserRowFilters,
    fromMatrix,
  ]);

  const selectedSubject = useMemo<PropertyGrantSubject | null>(() => {
    if (inline) return manualSubject && manualSubject.type !== "department" ? manualSubject : null;
    return subjectId ? { id: subjectId, type: subjectType } : null;
  }, [inline, manualSubject, subjectId, subjectType]);

  useEffect(() => {
    setOperationSources([]);
    setSourcesFailed(false);
    setSourcesLoading(false);
    if (!inline || !selectedSubject || !baseReady || activeTab !== "base") return;
    const controller = new AbortController();
    setSourcesLoading(true);
    void getNetworkPermissionSources(
      networkId,
      selectedSubject,
      { type: "object_type", id: objectTypeRef },
      controller.signal,
    )
      .then((data) => {
        if (!controller.signal.aborted) setOperationSources(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSourcesFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setSourcesLoading(false);
      });
    return () => controller.abort();
  }, [inline, selectedSubject, baseReady, networkId, objectTypeRef, activeTab]);

  useEffect(() => {
    setEffectiveGrant(undefined);
    if (!inline || !selectedSubject || !baseReady) return;
    const controller = new AbortController();
    void projectNetworkPermissions(
      networkId,
      selectedSubject,
      [{ type: "object_type", id: objectTypeRef }],
      controller.signal,
    )
      .then((entries) => {
        if (!controller.signal.aborted)
          setEffectiveGrant(entries.find((entry) => entry.objId === objectTypeRef));
      })
      .catch(() => {
        if (!controller.signal.aborted) setEffectiveGrant(undefined);
      });
    return () => controller.abort();
  }, [inline, selectedSubject, baseReady, networkId, objectTypeRef]);

  useEffect(() => {
    setProjectionFailed(false);
    if (!selectedSubject || !propertyAvailable || (unified && activeTab !== "property")) {
      setGrantSnapshot(null);
      setPropertyLoading(false);
      return;
    }

    let cancelled = false;
    setGrantSnapshot(null);
    setPropertyLoading(true);
    const controller = new AbortController();
    const options = { signal: controller.signal, skipErrorToast: true };
    // The editable grant list is sparse. Effective access also includes inherited rules.
    const effective =
      inline && selectedSubject.type === "user"
        ? getEffectivePropertySnapshot(selectedSubject, objectTypeRef, options).catch(() => {
            if (!cancelled) setProjectionFailed(true);
            return undefined;
          })
        : undefined;
    void Promise.all([
      listPropertyGrantSnapshot(selectedSubject, objectTypeRef, options),
      effective,
    ])
      .then(([snapshot, projection]) => {
        if (!cancelled) {
          setGrantSnapshot({
            ...snapshot,
            decisions: projection?.decisions ?? snapshot.decisions,
          });
          setDraft(new Map());
          setSelectedProperties([]);
          setManualRevision((current) => current + 1);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setGrantSnapshot(null);
          void message.error(extractRequestErrorMessage(error));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setPropertyLoading(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    inline,
    message,
    objectTypeRef,
    propertyAvailable,
    selectedSubject,
    propertyRetry,
    unified,
    activeTab,
  ]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (draft.size || dataPermissionDirty || rowFilterDirty) {
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [draft.size, dataPermissionDirty, rowFilterDirty]);
  useAssistantPage({ context: { dirty: draft.size > 0 || rowFilterDirty || dataPermissionDirty } });

  const confirmDiscard = useCallback(
    (next: () => void) => {
      if (!draft.size && !rowFilterDirty && !dataPermissionDirty) {
        next();
        return;
      }
      void modal.confirm({
        cancelText: t("common.cancel"),
        content: dataPermissionDirty
          ? t("knowledgeNetwork.dataPermissionDiscard")
          : rowFilterDirty
            ? t("knowledgeNetwork.rowFilterDiscardDescription")
            : t("knowledgeNetwork.propertyAuthorizationDiscardDescription", { count: draft.size }),
        okButtonProps: { danger: true },
        okText:
          rowFilterDirty || dataPermissionDirty
            ? t("knowledgeNetwork.rowFilterDiscard")
            : t("knowledgeNetwork.propertyAuthorizationDiscard"),
        onOk: () => {
          setDraft(new Map());
          setRowFilterDirty(false);
          setRowFilterDiscardNonce((current) => current + 1);
          setDataPermissionDiscardNonce((current) => current + 1);
          next();
        },
        title: dataPermissionDirty
          ? t("knowledgeNetwork.dataPermissionDiscardTitle")
          : rowFilterDirty
            ? t("knowledgeNetwork.rowFilterDiscardTitle")
            : t("knowledgeNetwork.propertyAuthorizationDiscardTitle"),
      });
    },
    [draft.size, modal, rowFilterDirty, dataPermissionDirty, t],
  );

  const confirmManualDiscard = useCallback(
    (next: () => void) => {
      if (!draft.size && !rowFilterDirty) {
        next();
        return;
      }
      void modal.confirm({
        cancelText: t("common.cancel"),
        content: rowFilterDirty
          ? t("knowledgeNetwork.rowFilterDiscardDescription")
          : t("knowledgeNetwork.propertyAuthorizationDiscardDescription", { count: draft.size }),
        okText: rowFilterDirty
          ? t("knowledgeNetwork.rowFilterDiscard")
          : t("knowledgeNetwork.propertyAuthorizationDiscard"),
        okButtonProps: { danger: true },
        title: rowFilterDirty
          ? t("knowledgeNetwork.rowFilterDiscardTitle")
          : t("knowledgeNetwork.propertyAuthorizationDiscardTitle"),
        onOk: () => {
          setDraft(new Map());
          setRowFilterDirty(false);
          setRowFilterDiscardNonce((current) => current + 1);
          next();
        },
      });
    },
    [draft.size, rowFilterDirty, modal, t],
  );

  const userMap = useMemo(() => new Map(users.map((user) => [user.id, user])), [users]);
  const directoryUser = useCallback((id: string) => userMap.get(id), [userMap]);
  const resolveGrantSubject = useCallback(
    (grant: ObjectGrant) => {
      const id = grant.accessorId;
      const user = grant.accessorType === "department" ? undefined : directoryUser(id);
      const name = grantGranteeLabel(grant, user);
      const roleSubject = isRoleGrantSubject(grant);
      const publicSubject = grant.accessorType === "public" || id === PUBLIC_ACCESSOR_ID;
      return {
        account: grant.accessorAccount || user?.account,
        name:
          name ||
          (publicSubject
            ? t("systemAdmin.objectGrants.publicSubject")
            : roleSubject
              ? t("systemAdmin.objectGrants.roleSubject")
              : id),
        publicSubject,
        roleSubject,
      };
    },
    [directoryUser, t],
  );
  const roleMap = useMemo(() => new Map(roles.map((role) => [role.id, role])), [roles]);
  const currentSubjectRecord =
    subjectType === "user" ? userMap.get(subjectId ?? "") : roleMap.get(subjectId ?? "");

  const subjectOperations = useMemo(() => {
    const subject = inline ? manualSubject : selectedSubject;
    if (!subject) return [];
    const grant =
      (effectiveGrant?.accessorId === subject.id ? effectiveGrant : undefined) ??
      objectGrants.find((grant) =>
        objectGrantMatchesSubject(
          grant,
          subject.id,
          subject.type,
          subject.type === "department" && subject.descendants,
        ),
      );
    if (subject.type === "department" && grant && !grant.effectiveDecisions?.length) {
      const active = grant.grants?.filter((source) => source.active) ?? [];
      const denied = new Set(
        active.filter((source) => source.effect === "deny").map((source) => source.operation),
      );
      return active
        .filter((source) => source.effect === "allow" && !denied.has(source.operation))
        .map((source) => source.operation);
    }
    return (grant?.effectiveDecisions ?? [])
      .filter((decision) => decision.decision === "allow")
      .map((decision) => decision.operation);
  }, [objectGrants, inline, manualSubject, selectedSubject, effectiveGrant]);
  const baseLevel = basePropertyAccessLevel(subjectOperations);

  const entryMap = useMemo(
    () => new Map((grantSnapshot?.entries ?? []).map((entry) => [entry.propertyName, entry])),
    [grantSnapshot],
  );
  const decisionMap = useMemo(
    () => new Map((grantSnapshot?.decisions ?? []).map((entry) => [entry.name, entry])),
    [grantSnapshot],
  );

  const managedFields =
    unified && columnModel?.object_type_ref === objectTypeRef
      ? columnModel.all_properties
      : undefined;
  const propertyFields = useMemo(() => {
    const visible = detail?.dataProperties ?? [];
    if (!managedFields)
      return visible.map((property) => ({
        ...property,
        maskState: propertyMaskState(property),
      }));
    // The object detail is filtered for the viewer. The permission model lists all
    // published fields, including those the viewer cannot read.
    const byName = new Map(visible.map((property) => [property.name, property]));
    return Object.entries(managedFields).map(([name, field]) => {
      const property = byName.get(name);
      const maskState = propertyMaskState(property ?? field);
      return {
        name,
        displayName: field.display_name || property?.displayName || name,
        type: field.type,
        maskState: field.maskable
          ? ("configured" as const)
          : maskState === "configured"
            ? ("invalid" as const)
            : maskState,
      };
    });
  }, [detail?.dataProperties, managedFields]);
  const { propertyRows, savedPropertyRows } = useMemo(() => {
    const getPropertyRows = (changes: typeof draft): PropertyRow[] => {
      const keyword = propertyKeyword.trim().toLowerCase();
      return propertyFields
        .map((property) => ({
          ...property,
          ...propertyAccessRowState(
            property,
            baseLevel,
            entryMap,
            decisionMap,
            changes,
            property.maskState,
          ),
        }))
        .filter((row) => {
          if (keyword && !`${row.name} ${row.displayName}`.toLowerCase().includes(keyword)) {
            return false;
          }
          if (propertyFilter === "explicit" && row.explicit === "inherit") {
            return false;
          }
          if (propertyFilter === "inherit" && row.explicit !== "inherit") {
            return false;
          }
          if (
            propertyFilter === "invalid" &&
            row.maskState !== "invalid" &&
            !(row.explicit === "masked" && row.maskState !== "configured")
          ) {
            return false;
          }
          return true;
        });
    };
    const propertyRows = getPropertyRows(draft);
    return {
      propertyRows,
      savedPropertyRows: inline && draft.size ? getPropertyRows(new Map()) : propertyRows,
    };
  }, [
    baseLevel,
    decisionMap,
    propertyFields,
    draft,
    entryMap,
    inline,
    propertyFilter,
    propertyKeyword,
  ]);

  const setPropertySelection = (name: string, next: PropertyAccessSelection) => {
    setDraft((current) => {
      const result = new Map(current);
      const original = entryMap.get(name)?.level ?? "inherit";
      if (next === original) {
        result.delete(name);
      } else {
        result.set(name, next);
      }
      return result;
    });
  };

  const canMaskSelection = selectedProperties.every((key) =>
    propertyFields.some((row) => row.name === String(key) && row.maskState === "configured"),
  );
  const applyBatch = (next: PropertyAccessSelection) => {
    setDraft((current) =>
      applyPropertySelectionBatch(
        propertyFields.map((property) => property.name),
        selectedProperties.map(String),
        next,
        entryMap,
        current,
      ),
    );
    if (embeddedProperty) setSelectedProperties([]);
  };

  const invalidMaskedProperties = useMemo(
    () =>
      [...draft].filter(
        ([name, level]) =>
          level === "masked" &&
          !propertyFields.some((item) => item.name === name && item.maskState === "configured"),
      ),
    [propertyFields, draft],
  );
  const tooManyChanges = draft.size > MAX_PROPERTY_GRANT_CHANGES;

  const savePropertyChanges = () => {
    if (
      !canManageSelectedPropertySubject ||
      !selectedSubject ||
      !grantSnapshot ||
      propertyLoading ||
      !draft.size ||
      invalidMaskedProperties.length ||
      tooManyChanges
    ) {
      return;
    }
    const summary = summarizePropertyGrantChanges(baseLevel, entryMap, draft);
    const needsConfirmation =
      !embeddedProperty ||
      selectedSubject.type === "role" ||
      [...draft.values()].some((next) => next === "full" || next === "inherit");
    const save = async () => {
      setPropertySaving(true);
      try {
        const result = await patchPropertyGrants({
          accessor: selectedSubject,
          changes: [...draft].map(([propertyName, level]) => ({ level, propertyName })),
          objectTypeRef,
          reason: PROPERTY_GRANT_AUDIT_REASON,
        });
        setGrantSnapshot(result);
        if (inline) setPropertyRetry((current) => current + 1);
        setDraft(new Map());
        setSelectedProperties([]);
        void message.success(
          t("knowledgeNetwork.propertyAuthorizationSaveSuccess", { count: result.changed }),
        );
        if (unified && activeTab === "property") {
          setWorkspaceEditing(false);
          setManualRevision((current) => current + 1);
          if (grantEditorRequest && !inline) changeGrantEditorRequest();
          else setManualEditorOpen(false);
        }
      } catch (error) {
        void message.error(extractRequestErrorMessage(error));
        if (needsConfirmation) throw error;
      } finally {
        setPropertySaving(false);
      }
    };
    if (!needsConfirmation) {
      void save();
      return;
    }
    void modal.confirm({
      cancelText: t("common.cancel"),
      content: (
        <div className={styles.confirmContent}>
          {embeddedProperty ? (
            <ul className={styles.propertyChanges}>
              {[...draft].map(([name, level]) => (
                <li key={name}>
                  {propertyFields.find((property) => property.name === name)?.displayName || name}
                  <strong>{t(`knowledgeNetwork.propertyAuthorizationLevel.${level}`)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p>{t("knowledgeNetwork.propertyAuthorizationConfirmSummary", summary)}</p>
          )}
          {selectedSubject.type === "role" ? (
            <Alert
              message={t("knowledgeNetwork.propertyAuthorizationRoleImpactUnknown")}
              showIcon
              type="warning"
            />
          ) : null}
          {summary.full ? (
            <Alert
              message={t("knowledgeNetwork.propertyAuthorizationFullRisk", {
                count: summary.full,
              })}
              showIcon
              type="warning"
            />
          ) : null}
        </div>
      ),
      okText: t("common.confirm"),
      onOk: save,
      title: t("knowledgeNetwork.propertyAuthorizationConfirmTitle"),
      width: 520,
    });
  };

  const saveMaskRule = async (nextProperty: ObjectTypeDataProperty) => {
    if (!editingMask) return;
    await updateObjectTypePropertyMask(networkId, objectTypeId, nextProperty, editingMask.target);
    setDetail(
      (current) =>
        current && {
          ...current,
          dataProperties: current.dataProperties.map((item) =>
            item.name === nextProperty.name ? { ...item, maskRule: nextProperty.maskRule } : item,
          ),
        },
    );
    setMaskRevision((current) => current + 1);
    void message.success(t("common.success"));
  };

  const levelTag = (level: PropertyAccessLevel | PropertyAccessSelection) => (
    <Tag className={`${styles.levelTag} ${styles[`level_${level}`]}`}>
      {t(`knowledgeNetwork.propertyAuthorizationLevel.${level}`)}
    </Tag>
  );

  const explicitCount = useMemo(() => {
    let count = entryMap.size;
    for (const [name, level] of draft) {
      if (level === "inherit" && entryMap.has(name)) count--;
      if (level !== "inherit" && !entryMap.has(name)) count++;
    }
    return count;
  }, [entryMap, draft]);
  const propertySource = (source: string) =>
    t(`knowledgeNetwork.propertyAuthorizationSource.${source}`, { defaultValue: source });
  const renderPropertySource = (row: PropertyRow, propertyEditable: boolean) => {
    const decision = decisionMap.get(row.name);
    if (
      selectedSubject?.type === "role" ||
      (propertyEditable && draft.has(row.name)) ||
      (!decision && projectionFailed)
    ) {
      return propertySource(row.explicit === "inherit" ? "no_direct" : "property");
    }
    if (!decision?.origins?.length) {
      return propertySource(decision?.source === "property" ? "column" : row.source);
    }
    const labels = decision.origins.map(({ kind, subject_id }) => {
      const name = kind === "role" && subject_id ? roleMap.get(subject_id)?.name : undefined;
      const subject = name || (kind === "user" ? undefined : subject_id);
      return subject ? `${propertySource(kind)} · ${subject}` : propertySource(kind);
    });
    return (
      <Tooltip title={labels.join("、")}>
        {[...new Set(decision.origins.map(({ kind }) => propertySource(kind)))].join("、")}
      </Tooltip>
    );
  };
  const openMaskEditor = async (name: string) => {
    const property = detail?.dataProperties.find((item) => item.name === name);
    const field = managedFields?.[name];
    if (loadingMask || (!field && !property)) return;
    if (field && property && field.type !== property.type) {
      void message.error(t("knowledgeNetwork.propertyAuthorizationMaskChanged"));
      return;
    }
    setLoadingMask(name);
    try {
      const target = await getObjectTypePropertyMask(networkId, objectTypeId, name);
      if (target.type !== (field?.type ?? property?.type)) {
        void message.error(t("knowledgeNetwork.propertyAuthorizationMaskChanged"));
        return;
      }
      setEditingMask({
        target,
        property: {
          name,
          displayName: field?.display_name || property?.displayName || name,
          type: target.type,
          maskRule: target.maskRule,
          displayKey: false,
          primaryKey: false,
          incrementalKey: false,
        },
      });
    } catch (error) {
      void message.error(extractRequestErrorMessage(error));
    } finally {
      setLoadingMask(undefined);
    }
  };
  const renderMaskAction = (name: string) => {
    const reason = !detail?.operations?.includes("modify")
      ? t("knowledgeNetwork.propertyAuthorizationMaskNeedsModify")
      : undefined;
    return (
      <Tooltip title={reason}>
        <span>
          <AppButton
            type="link"
            disabled={!!reason || !!loadingMask}
            loading={loadingMask === name}
            onClick={() => void openMaskEditor(name)}
          >
            {t("knowledgeNetwork.propertyAuthorizationConfigureMask")}
          </AppButton>
        </span>
      </Tooltip>
    );
  };
  const maskControl = (row: PropertyRow, propertyEditable: boolean) => {
    const value = row.maskState;
    return (
      <div className={styles.maskStateCell}>
        <span className={`${styles.maskState} ${styles[`mask_${value}`]}`}>
          {value === "configured" ? (
            <CheckCircleOutlined />
          ) : value === "invalid" ? (
            <WarningOutlined />
          ) : (
            <LockOutlined />
          )}
          {t(`knowledgeNetwork.propertyAuthorizationMaskState.${value}`)}
        </span>
        {propertyEditable && value !== "unsupported" && renderMaskAction(row.name)}
      </div>
    );
  };

  const propertyColumns = (propertyEditable: boolean): ColumnsType<PropertyRow> => [
    {
      dataIndex: "name",
      fixed: embeddedProperty ? undefined : "left",
      key: "property",
      render: (_name, row) => (
        <div className={styles.propertyIdentity}>
          <strong>{row.displayName || row.name}</strong>
          {row.displayName && row.displayName !== row.name && <span>{row.name}</span>}
        </div>
      ),
      title: t("knowledgeNetwork.propertyAuthorizationColumnProperty"),
      width: embeddedProperty ? "18%" : 185,
    },
    {
      dataIndex: "type",
      key: "type",
      title: t("knowledgeNetwork.propertyAuthorizationColumnType"),
      width: embeddedProperty ? "8%" : 85,
    },
    {
      key: "base",
      render: () => levelTag(baseLevel),
      title: t("knowledgeNetwork.propertyAuthorizationBasePermission"),
      width: embeddedProperty ? "13.5%" : 105,
    },
    {
      dataIndex: "explicit",
      key: "explicit",
      render: (value: PropertyAccessSelection, row) =>
        !propertyEditable ? (
          <span className={styles.savedSelection}>
            {t(`knowledgeNetwork.propertyAuthorizationLevel.${value}`)}
          </span>
        ) : (
          <Select
            className={styles.levelSelect}
            aria-label={`${row.displayName || row.name} · ${t("knowledgeNetwork.propertyAuthorizationColumnExplicit")}`}
            disabled={
              !canManageSelectedPropertySubject ||
              propertySaving ||
              propertyLoading ||
              !grantSnapshot
            }
            popupMatchSelectWidth={embeddedProperty ? false : undefined}
            onChange={(next) => setPropertySelection(row.name, next)}
            options={LEVELS.map((level) => ({
              label: t(`knowledgeNetwork.propertyAuthorizationLevel.${level}`),
              value: level,
              disabled: level === "masked" && row.maskState !== "configured",
              title:
                level === "masked" && row.maskState !== "configured"
                  ? t("knowledgeNetwork.propertyAuthorizationMaskedUnavailable")
                  : undefined,
            }))}
            value={value}
          />
        ),
      title: t("knowledgeNetwork.propertyAuthorizationColumnExplicit"),
      width: embeddedProperty ? "16%" : 125,
    },
    {
      dataIndex: "effective",
      key: "effective",
      render: (level: PropertyAccessLevel, row) => {
        // A direct edit cannot predict the result of a separately published column rule.
        if (selectedSubject?.type === "role") return t("knowledgeNetwork.dataPermissionPerMember");
        if (
          propertyEditable &&
          draft.has(row.name) &&
          decisionMap.get(row.name)?.origins?.some((origin) => origin.binding_id)
        ) {
          return t("knowledgeNetwork.propertyAuthorizationCheckAfterSave");
        }
        if (!decisionMap.has(row.name)) {
          if (projectionFailed) return t("knowledgeNetwork.propertyAuthorizationProjectionFailed");
        }
        return levelTag(level);
      },
      title: (
        <span className={styles.columnTitleWithHelp}>
          {t("knowledgeNetwork.propertyAuthorizationColumnEffective")}
          <Tooltip title={t("knowledgeNetwork.propertyAuthorizationBoundaryHint")}>
            <InfoCircleOutlined
              aria-label={t("knowledgeNetwork.propertyAuthorizationBoundaryHint")}
              className={styles.columnHelpIcon}
              tabIndex={0}
            />
          </Tooltip>
        </span>
      ),
      width: embeddedProperty ? "13.5%" : 105,
    },
    {
      dataIndex: "source",
      key: "source",
      render: (_, row) => renderPropertySource(row, propertyEditable),
      title: t("knowledgeNetwork.propertyAuthorizationColumnSource"),
      width: embeddedProperty ? "13%" : 125,
    },
    {
      dataIndex: "maskState",
      key: "mask",
      render: (_, row) => maskControl(row, propertyEditable),
      title: t("knowledgeNetwork.propertyAuthorizationColumnMaskRule"),
      width: embeddedProperty ? "18%" : 150,
    },
  ];

  const canGrant = networkAuthorized || isAdminGrantor;
  const canRevoke = networkAuthorized || isAdminRevoker;
  const canEditBaseDraft = baseReady && !baseBusy && canGrant;
  const canManageUserPropertyGrants = networkAuthorized || canWriteUserRowFilters;
  const canManageSelectedPropertySubject =
    selectedSubject?.type === "user" ? canManageUserPropertyGrants : canUseRoleSubjects;
  const isPlatformAuthzRevoker = isAdminRevoker;
  const bindingOperations = useBaseOperationChoices();
  const baseOps = useMemo(
    () =>
      operationsForType("object_type").filter(
        (operation) =>
          !HIDDEN_INSTANCE_OPS.has(operation.key) &&
          (operation.key !== "authorize" || isAdminGrantor),
      ),
    [isAdminGrantor, operationsForType],
  );
  const candidateRequirements = useMemo(
    () =>
      candidateEffect === "deny"
        ? []
        : baseOps.flatMap((requirement) => {
            const dependents = baseOps.filter(
              (operation) =>
                candidateOperations.includes(operation.key) &&
                operation.requires.includes(requirement.key),
            );
            return dependents.length ? [{ dependents, requirement }] : [];
          }),
    [baseOps, candidateEffect, candidateOperations],
  );

  const isProtectedBaseGrant = (grant: ObjectGrant) =>
    !isPlatformAuthzRevoker && isDelegateProtectedGrant(grant);
  const isSelfAuthorizeSourceLocked = (grant: ObjectGrant, operation: string) =>
    operation === "authorize" &&
    isSelfAuthorizeLockout({
      currentUserId: runtimeConfig.currentUser.id,
      grant,
      isAdminGrantor,
    });

  const candidateGrant = objectGrants.find((grant) =>
    objectGrantMatchesSubject(grant, candidateUserId, candidateSubjectType, candidateDescendants),
  );
  // `POST /me/object-grants` replaces one professional-rule source slice. The server derives the
  // authority source from the current grantor, so an owner must not submit an administrator's
  // operations (and vice versa) as part of its own replacement set.
  const candidateAuthoritySource: GrantAuthoritySource = isAdminGrantor
    ? "admin_authz"
    : "owner_delegate";
  const candidateManagedSources = managedObjectGrantSources({
    authoritySource: candidateAuthoritySource,
    createdBy: runtimeConfig.currentUser.id,
    effect: candidateEffect,
    grant: candidateGrant,
  });
  const candidateManagedOperations = new Set(
    candidateManagedSources.map((source) => source.operation),
  );
  const candidateHasDuplicateManagedOperations =
    candidateManagedSources.length !== candidateManagedOperations.size;
  const candidateWriteLocked = candidateGrant
    ? !isAdminGrantor && isDelegateProtectedGrant(candidateGrant)
    : false;
  const candidateHasChanges =
    candidateHasDuplicateManagedOperations ||
    candidateOperations.length !== candidateManagedOperations.size ||
    candidateOperations.some((operation) => !candidateManagedOperations.has(operation));

  const selectCandidateSubject = (accessorId?: string) => {
    setCandidateUserId(accessorId);
    const grant = objectGrants.find((candidate) =>
      objectGrantMatchesSubject(candidate, accessorId, candidateSubjectType, candidateDescendants),
    );
    setCandidateOperations(
      managedObjectGrantOperations({
        authoritySource: candidateAuthoritySource,
        createdBy: runtimeConfig.currentUser.id,
        effect: candidateEffect,
        grant,
      }),
    );
  };

  const selectCandidateEffect = (effect: GrantEffect) => {
    setCandidateEffect(effect);
    setCandidateOperations(
      managedObjectGrantOperations({
        authoritySource: candidateAuthoritySource,
        createdBy: runtimeConfig.currentUser.id,
        effect,
        grant: candidateGrant,
      }),
    );
  };

  const toggleCandidateOperation = (operationKey: string) => {
    setCandidateOperations((current) => {
      if (candidateEffect === "deny") {
        return current.includes(operationKey)
          ? current.filter((operation) => operation !== operationKey)
          : [...current, operationKey];
      }
      if (current.includes(operationKey)) {
        const requiredBySelection = baseOps.some(
          (operation) =>
            current.includes(operation.key) && operation.requires.includes(operationKey),
        );
        return requiredBySelection
          ? current
          : current.filter((candidateOperation) => candidateOperation !== operationKey);
      }
      const requirements =
        baseOps.find((operation) => operation.key === operationKey)?.requires ?? [];
      return [...new Set([...current, ...requirements, operationKey])];
    });
  };

  const handleAddBaseUser = async () => {
    if (
      !candidateUserId ||
      (!candidateOperations.length && !canClearCandidate) ||
      !candidateHasChanges ||
      !canEditBaseDraft ||
      candidateWriteLocked ||
      !detail
    ) {
      return false;
    }
    setBaseBusy(true);
    try {
      if (candidateOperations.length) {
        await upsertObjectGrantForObject({
          accessorId: candidateUserId,
          accessorType: candidateSubjectType,
          includeDescendants:
            candidateSubjectType === "department" ? candidateDescendants : undefined,
          effect: candidateEffect,
          objId: objectTypeRef,
          objName: detail.name,
          objSub: networkId,
          objType: "object_type",
          operations: candidateOperations,
        });
      } else {
        await revokeObjectGrantsForObject(candidateManagedSources.map((source) => source.grantId));
      }
      setCandidateUserId(undefined);
      setCandidateOperations([]);
      await loadBase();
      setManualEditorOpen(false);
      setManualRevision((current) => current + 1);
      void message.success(
        t(
          candidateOperations.length
            ? "systemAdmin.objectGrants.toast.grantSaved"
            : "systemAdmin.objectGrants.toast.revoked",
        ),
      );
      return true;
    } catch (error) {
      void message.error(
        isDelegatedSelfViewDeny(readErrorDetails(error))
          ? t("systemAdmin.objectGrants.selfViewDenyBlocked")
          : extractRequestErrorMessage(error),
      );
      return false;
    } finally {
      setBaseBusy(false);
    }
  };

  const revocableSourcesForGrant = (grant: ObjectGrant) =>
    (grant.grants ?? []).filter(
      (source) =>
        source.active &&
        !source.inherited &&
        source.policySource !== "role_permission" &&
        source.policySource !== "automatic_template" &&
        canManageGrantSource({
          allowDelegatedDeny: true,
          currentUserId: runtimeConfig.currentUser.id,
          isPlatformAuthzAdmin: isPlatformAuthzRevoker,
          source,
        }) &&
        !isSelfAuthorizeSourceLocked(grant, source.operation) &&
        Boolean(source.grantId),
    );

  const revocableCandidateIds = new Set(
    candidateGrant ? revocableSourcesForGrant(candidateGrant).map((source) => source.grantId) : [],
  );
  const canClearCandidate =
    canRevoke &&
    candidateManagedSources.length > 0 &&
    candidateManagedSources.every((source) => revocableCandidateIds.has(source.grantId));

  const deleteBaseGrant = (grant: ObjectGrant) => {
    if (!baseReady || !canRevoke || isProtectedBaseGrant(grant)) {
      return;
    }
    const sources = revocableSourcesForGrant(grant);
    if (!sources.length) {
      return;
    }
    const grantee = resolveGrantSubject(grant).name;
    const denyCount = sources.filter((source) => source.effect === "deny").length;
    void modal.confirm({
      cancelText: t("common.cancel"),
      content: t(
        denyCount
          ? "systemAdmin.objectGrants.deleteGrantWithDenyConfirm"
          : "systemAdmin.objectGrants.deleteGrantConfirm",
        {
          allowCount: sources.length - denyCount,
          count: sources.length,
          denyCount,
          name: grantee || t("systemAdmin.objectGrants.granteeUnresolved"),
        },
      ),
      okButtonProps: { danger: true },
      okText: t("systemAdmin.objectGrants.deleteGrant"),
      onOk: async () => {
        setBaseBusy(true);
        try {
          await revokeObjectGrantsForObject(sources.map((source) => source.grantId));
          setSourceTarget(undefined);
          await loadBase();
          void message.success(t("systemAdmin.objectGrants.toast.revoked"));
        } catch (error) {
          void message.error(extractRequestErrorMessage(error));
        } finally {
          setBaseBusy(false);
        }
      },
      title: t("systemAdmin.objectGrants.removeGrantTitle"),
    });
  };

  const sourceGrant = objectGrants.find(
    (grant) =>
      grant.accessorId === sourceTarget?.accessorId &&
      grant.accessorType === sourceTarget?.accessorType &&
      grant.includeDescendants === sourceTarget?.includeDescendants,
  );
  const sourceGrantee = sourceGrant ? resolveGrantSubject(sourceGrant).name : undefined;
  const sourceRows: SourceRow[] = bindingDetails
    ? (bindingDetails.row.baseRules ?? []).map(({ operation, effect, source }) => ({
        operation,
        effect,
        createdBy: source?.created_by,
        createdAt: source?.created_at,
        policySource: "automatic_template",
        bindingId: bindingDetails.bindingId,
      }))
    : collapseGrantSources(
        (sourceGrant?.grants ?? []).filter(
          (source) => source.active && (!sourceOperation || source.operation === sourceOperation),
        ),
      );

  const resolveGrantCreator = (source: SourceRow) => {
    const id = "bindingId" in source ? source.createdBy : grantCreatorUserId(source);
    if (!id && !("bindingId" in source) && source.createdBy) {
      return t(`systemAdmin.objectGrants.authority.${source.authoritySource}`);
    }
    const displayName = "bindingId" in source ? undefined : source.createdByName;
    const name =
      displayName ||
      (id === runtimeConfig.currentUser.id
        ? runtimeConfig.currentUser.name
        : id && directoryUser(id)?.name);
    return name !== id ? name : undefined;
  };

  const allowedOperationsForGrant = (grant: ObjectGrant) =>
    new Set(
      grant.effectiveDecisions?.length
        ? grant.effectiveDecisions
            .filter((decision) => decision.decision === "allow")
            .map((decision) => decision.operation)
        : grant.operations,
    );
  const blockingDependentsForSource = (source: SourceRow) => {
    if (source.effect !== "allow") return [];
    if ("bindingId" in source) {
      return bindingOperations.filter(
        (operation) =>
          sourceRows.some((rule) => rule.operation === operation.value) &&
          operation.requires?.some((required) => required === source.operation),
      );
    }
    if (!sourceGrant) return [];
    const remainingRequirementSource = (sourceGrant.grants ?? []).some(
      (candidate) =>
        candidate.active &&
        candidate.effect === "allow" &&
        candidate.operation === source.operation &&
        !source.grantIds.includes(candidate.grantId),
    );
    if (remainingRequirementSource) {
      return [];
    }
    const allowedOperations = allowedOperationsForGrant(sourceGrant);
    return baseOps.filter(
      (operation) =>
        allowedOperations.has(operation.key) && operation.requires.includes(source.operation),
    );
  };

  const canDeleteSource = (source: SourceRow) => {
    if (baseBusy || blockingDependentsForSource(source).length) return false;
    if ("bindingId" in source) return !!bindingDetails?.removeOperation;
    if (!baseReady || !sourceGrant || !canRevoke || isProtectedBaseGrant(sourceGrant)) return false;
    return (
      source.active &&
      !source.inherited &&
      source.policySource !== "role_permission" &&
      canManageGrantSource({
        allowDelegatedDeny: true,
        currentUserId: runtimeConfig.currentUser.id,
        isPlatformAuthzAdmin: isPlatformAuthzRevoker,
        source,
      }) &&
      !isSelfAuthorizeSourceLocked(sourceGrant, source.operation) &&
      source.grantIds.length > 0
    );
  };

  const sourceLabel = (source: SourceRow) =>
    "bindingId" in source
      ? t("knowledgeNetwork.dataPermissionScopedGrant", {
          subject: t(`knowledgeNetwork.dataPermissionSubjects.${bindingDetails?.row.subjectType}`),
        })
      : t(`systemAdmin.objectGrants.source.${source.policySource}`);

  const handleDeleteSource = (source: SourceRow) => {
    if (!canDeleteSource(source)) return;
    const shared = "bindingId" in source;
    void modal.confirm({
      cancelText: t("common.cancel"),
      content: shared
        ? t("knowledgeNetwork.dataPermissionRemoveOperation", {
            operation:
              baseOps.find((operation) => operation.key === source.operation)?.label ??
              source.operation,
            grantId: source.bindingId,
          })
        : t("systemAdmin.objectGrants.deleteSourceConfirm", {
            effect: t(`systemAdmin.objectGrants.effect.${source.effect}`),
            grantId: source.grantIds.join("、"),
            name: sourceGrantee || t("systemAdmin.objectGrants.granteeUnresolved"),
            operation:
              baseOps.find((operation) => operation.key === source.operation)?.label ??
              source.operation,
            source: sourceLabel(source),
          }),
      okButtonProps: { danger: true },
      okText: t("systemAdmin.objectGrants.deleteGrant"),
      onOk: async () => {
        setBaseBusy(true);
        try {
          if (shared) {
            if (await bindingDetails?.removeOperation?.(source.operation)) {
              setBindingDetails(undefined);
              await loadBase();
            }
            return;
          }
          await revokeObjectGrantsForObject(source.grantIds);
          await loadBase();
          void message.success(t("systemAdmin.objectGrants.toast.revoked"));
        } catch (error) {
          void message.error(extractRequestErrorMessage(error));
        } finally {
          setBaseBusy(false);
        }
      },
      title: t("systemAdmin.objectGrants.deleteSourceTitle"),
    });
  };

  const sourceColumns: ColumnsType<SourceRow> = [
    {
      key: "operation",
      render: (_value, source) => {
        const operation = baseOps.find((candidate) => candidate.key === source.operation);
        const description = operation?.description ?? source.operation;
        return (
          <Tooltip title={description}>
            <div className={styles.sourceOperationCell}>
              <strong>{operation?.label ?? source.operation}</strong>
              <code>{source.operation}</code>
            </div>
          </Tooltip>
        );
      },
      title: t("systemAdmin.objectGrants.columns.operations"),
      width: "16%",
    },
    {
      dataIndex: "effect",
      key: "effect",
      render: (effect: GrantRecord["effect"]) => (
        <Tag color={effect === "allow" ? "green" : "red"}>
          {t(`systemAdmin.objectGrants.effect.${effect}`)}
        </Tag>
      ),
      title: t("systemAdmin.objectGrants.sourceDecision"),
      width: "11%",
    },
    {
      dataIndex: "policySource",
      key: "source",
      render: (_value, source) => sourceLabel(source),
      title: t("systemAdmin.objectGrants.grantSource"),
      width: "17%",
    },
    {
      dataIndex: "createdBy",
      key: "createdBy",
      render: (_, source) => (
        <Grantor name={resolveGrantCreator(source)} createdAt={source.createdAt} />
      ),
      title: t("systemAdmin.objectGrants.actualGrantor"),
      width: "20%",
    },
    {
      dataIndex: "grantId",
      width: "24%",
      key: "grantId",
      render: (_grantId: string, source) => (
        <div className={styles.sourceGrantIds}>
          <code title={"bindingId" in source ? source.bindingId : source.grantIds[0]}>
            {"bindingId" in source ? source.bindingId : source.grantIds[0]}
          </code>
          {!("bindingId" in source) && source.grantIds.length > 1 ? (
            <Tag>
              {t("systemAdmin.objectGrants.collapsedSourceCount", {
                count: source.grantIds.length,
              })}
            </Tag>
          ) : null}
        </div>
      ),
      title: t("systemAdmin.objectGrants.grantId"),
    },
    {
      align: "right",
      key: "actions",
      render: (_value, source) => {
        const blockingDependents = blockingDependentsForSource(source);
        const protectedGrant = !!sourceGrant && isProtectedBaseGrant(sourceGrant);
        const deleteDisabled = !canDeleteSource(source);
        const readOnly =
          "bindingId" in source
            ? !bindingDetails?.removeOperation
            : source.inherited ||
              source.policySource === "role_permission" ||
              source.policySource === "automatic_template";
        return (
          <Tooltip
            title={
              blockingDependents.length
                ? t("systemAdmin.objectGrants.deleteRequiredSourceBlocked", {
                    dependents: blockingDependents.map((operation) => operation.label).join("、"),
                    requirement:
                      baseOps.find((operation) => operation.key === source.operation)?.label ??
                      source.operation,
                  })
                : protectedGrant
                  ? t("systemAdmin.objectGrants.delegateLocked")
                  : readOnly
                    ? t("systemAdmin.objectGrants.readOnlySource")
                    : undefined
            }
          >
            <span>
              <AppButton
                danger
                disabled={deleteDisabled}
                onClick={() => handleDeleteSource(source)}
                size="small"
                type="link"
              >
                {t("systemAdmin.objectGrants.deleteGrant")}
              </AppButton>
            </span>
          </Tooltip>
        );
      },
      title: t("common.actions"),
      width: "12%",
    },
  ];

  const baseGrantColumns: ColumnsType<ObjectGrant> = [
    {
      dataIndex: "accessorId",
      render: (_id: string, grant: ObjectGrant) => {
        const {
          account,
          name: displayName,
          publicSubject,
          roleSubject,
        } = resolveGrantSubject(grant);
        return (
          <div className={styles.subjectName}>
            <Avatar
              icon={
                publicSubject ? (
                  <GlobalOutlined />
                ) : roleSubject ? (
                  <TeamOutlined />
                ) : (
                  <UserOutlined />
                )
              }
              size={34}
            />
            <span>
              <strong>{displayName}</strong>
              {grant.accessorType === "department" ? (
                <small>{departmentScope(grant)}</small>
              ) : account ? (
                <small>{account}</small>
              ) : null}
            </span>
          </div>
        );
      },
      title: t("knowledgeNetwork.dataPermissionSubjectId"),
      width: 220,
    },
    {
      key: "operations",
      render: (_value, grant) => {
        const visibleDecisions = baseOps.flatMap((operation) => {
          const decision = grant.effectiveDecisions?.find(
            (candidate) => candidate.operation === operation.key,
          );
          const state =
            decision?.decision ??
            (grant.deniedOperations?.includes(operation.key)
              ? "deny"
              : grant.operations.includes(operation.key)
                ? "allow"
                : "unset");
          return state === "unset" ? [] : [{ operation, state }];
        });
        return visibleDecisions.length ? (
          <div className={styles.effectivePermissions}>
            {visibleDecisions.map(({ operation, state }) => (
              <Tooltip key={operation.key} title={operation.description ?? operation.key}>
                <span
                  aria-label={t(
                    `systemAdmin.objectGrants.permission${
                      state === "allow" ? "Allowed" : "Denied"
                    }`,
                    { operation: operation.label },
                  )}
                  className={`${styles.permissionDecision} ${styles[`permissionDecision_${state}`]}`}
                >
                  {state === "allow" ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
                  {operation.label}
                </span>
              </Tooltip>
            ))}
          </div>
        ) : (
          <span className={styles.sourceEmptyMark}>—</span>
        );
      },
      title: t("systemAdmin.objectGrants.effectivePermissions"),
    },
    {
      key: "sources",
      render: (_value, grant) => {
        const activeSources = (grant.grants ?? []).filter((source) => source.active);
        const collapsedSources = collapseGrantSources(activeSources);
        const sourceLabels = [
          ...new Set(
            collapsedSources.map((source) =>
              t(`systemAdmin.objectGrants.source.${source.policySource}`),
            ),
          ),
        ];
        return collapsedSources.length ? (
          <AppButton
            className={styles.sourceSummary}
            onClick={() => setSourceTarget(grant)}
            size="small"
            type="link"
          >
            <strong>
              {t("systemAdmin.objectGrants.sourceCount", { count: collapsedSources.length })}
            </strong>
            <small>{sourceLabels.join(" / ")}</small>
          </AppButton>
        ) : (
          <span className={styles.sourceEmptyMark}>—</span>
        );
      },
      title: t("systemAdmin.objectGrants.grantSource"),
      width: 138,
    },
    {
      key: "actions",
      render: (_value, grant) => {
        const protectedGrant = isProtectedBaseGrant(grant);
        const hasRevocableSource = revocableSourcesForGrant(grant).length > 0;
        const deleteDisabled =
          !baseReady || baseBusy || !canRevoke || protectedGrant || !hasRevocableSource;
        return (
          <div className={styles.grantActions}>
            <AppButton onClick={() => setSourceTarget(grant)} size="small" type="link">
              {t("common.viewDetails")}
            </AppButton>
            <span aria-hidden className={styles.grantActionDivider} />
            <Tooltip
              title={
                protectedGrant
                  ? t("systemAdmin.objectGrants.delegateLocked")
                  : !hasRevocableSource
                    ? t("systemAdmin.objectGrants.deleteGrantUnavailable")
                    : undefined
              }
            >
              <span>
                <AppButton
                  danger
                  disabled={deleteDisabled}
                  onClick={() => deleteBaseGrant(grant)}
                  size="small"
                  type="link"
                >
                  {t("systemAdmin.objectGrants.deleteGrant")}
                </AppButton>
              </span>
            </Tooltip>
          </div>
        );
      },
      title: t("common.actions"),
      width: 156,
    },
  ];

  const renderBaseOperationFields = () => (
    <div className={styles.baseGrantOperationsField}>
      <Segmented
        aria-label={t("systemAdmin.objectGrants.effectLabel")}
        disabled={!canEditBaseDraft}
        onChange={selectCandidateEffect}
        options={[
          { label: t("systemAdmin.objectGrants.effectAllow"), value: "allow" },
          { label: t("systemAdmin.objectGrants.effectDeny"), value: "deny" },
        ]}
        value={candidateEffect}
      />
      <div className={styles.baseGrantFieldHead}>
        <div className={styles.baseGrantStepTitle} id="base-grant-operations-label">
          <span aria-hidden className={styles.baseGrantStepIndex}>
            2
          </span>
          <span>
            {t(
              candidateEffect === "deny"
                ? "systemAdmin.objectGrants.grantDeniedOperationsLabel"
                : "systemAdmin.objectGrants.grantOperationsLabel",
            )}
          </span>
          <small className={styles.baseGrantOperationCount}>
            {t("systemAdmin.objectGrants.selectedOperationCount", {
              selected: candidateOperations.length,
              total: baseOps.length,
            })}
          </small>
        </div>
        <div>
          <AppButton
            disabled={
              !canEditBaseDraft || catalogLoading || candidateOperations.length === baseOps.length
            }
            onClick={() => setCandidateOperations(baseOps.map((operation) => operation.key))}
            size="small"
            type="link"
          >
            {t("systemAdmin.objectGrants.selectAllOperations")}
          </AppButton>
          <AppButton
            disabled={!canEditBaseDraft || catalogLoading || !candidateOperations.length}
            onClick={() => setCandidateOperations([])}
            size="small"
            type="link"
          >
            {t("systemAdmin.objectGrants.clearOperations")}
          </AppButton>
        </div>
      </div>
      <div
        aria-labelledby="base-grant-operations-label"
        className={styles.baseGrantOperations}
        role="group"
      >
        {baseOps.map((operation) => {
          const selected = candidateOperations.includes(operation.key);
          const required = candidateRequirements.some(
            ({ requirement }) => requirement.key === operation.key,
          );
          return (
            <Tooltip key={operation.key} title={operation.description ?? operation.key}>
              <button
                aria-label={operation.key}
                aria-pressed={selected}
                className={selected ? styles.baseGrantOperationSelected : styles.baseGrantOperation}
                disabled={!canEditBaseDraft || catalogLoading}
                onClick={() => toggleCandidateOperation(operation.key)}
                type="button"
              >
                {operation.label}
                {required ? <LockOutlined /> : null}
              </button>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
  const baseGrantNotice = (
    <>
      {candidateRequirements.length ? (
        <div className={styles.baseGrantNotice}>
          <InfoCircleOutlined />
          {candidateRequirements.map(({ dependents, requirement }) => (
            <span key={requirement.key}>
              {t("systemAdmin.objectGrants.requiredSelectionNotice", {
                dependents: dependents.map((operation) => operation.label).join("、"),
                requirement: requirement.label,
              })}
            </span>
          ))}
        </div>
      ) : null}
    </>
  );
  const baseComposer = (
    <section className={styles.baseGrantComposer}>
      {!unified && (
        <header className={styles.baseGrantComposerHead}>
          <strong>{t("systemAdmin.objectGrants.newGrantTitle")}</strong>
        </header>
      )}
      <div className={styles.baseGrantForm}>
        <div className={styles.baseGrantUserField}>
          <label
            className={styles.baseGrantStepTitle}
            htmlFor="object-type-grant-user"
            id="base-grant-subject-label"
          >
            <span aria-hidden className={styles.baseGrantStepIndex}>
              1
            </span>
            <span>{t("systemAdmin.objectGrants.grantUserLabel")}</span>
          </label>
          <Segmented
            block
            disabled={
              !canEditBaseDraft || (manualEditorOpen && manualSubject?.type === "department")
            }
            onChange={(value) => {
              setCandidateSubjectType(value as GrantRecipient["type"]);
              setCandidateDescendants(false);
              setCandidateUserId(undefined);
              setCandidateOperations([]);
            }}
            options={[
              {
                icon: <UserOutlined />,
                label: t("knowledgeNetwork.propertyAuthorizationUser"),
                value: "user",
              },
              {
                icon: <TeamOutlined />,
                label: t("knowledgeNetwork.dataPermissionSubjects.department"),
                value: "department",
              },
              {
                icon: <TeamOutlined />,
                label: t("knowledgeNetwork.propertyAuthorizationRole"),
                value: "role",
              },
            ]}
            value={candidateSubjectType}
          />
          {candidateSubjectType === "user" ? (
            <GrantableUserPicker
              ariaLabel={t("systemAdmin.objectGrants.grantUserLabel")}
              disabled={!canEditBaseDraft}
              id="object-type-grant-user"
              initialUsers={users}
              onChange={selectCandidateSubject}
              placeholder={t("systemAdmin.objectGrants.addGranteePlaceholder")}
              resourceId={objectTypeRef}
              resourceType="object_type"
              value={candidateUserId}
            />
          ) : candidateSubjectType === "department" ? (
            <>
              <PermissionDirectoryPicker
                namespace={{ source: "local" }}
                kind="department"
                platformTree
                departmentOnly
                grantObjectTypeRef={objectTypeRef}
                value={candidateUserId ?? ""}
                disabled={
                  !canEditBaseDraft || (manualEditorOpen && manualSubject?.type === "department")
                }
                onChange={selectCandidateSubject}
              />
              <Checkbox
                checked={candidateDescendants}
                disabled={
                  !canEditBaseDraft || (manualEditorOpen && manualSubject?.type === "department")
                }
                onChange={(event) => {
                  if (candidateUserId) {
                    initializeBaseCandidate({
                      type: "department",
                      id: candidateUserId,
                      descendants: event.target.checked,
                    });
                  } else {
                    setCandidateDescendants(event.target.checked);
                  }
                }}
              >
                {t("knowledgeNetwork.dataPermissionDescendants")}
              </Checkbox>
            </>
          ) : (
            <GrantableRolePicker
              ariaLabel={t("knowledgeNetwork.propertyAuthorizationSearchRole")}
              disabled={!canEditBaseDraft}
              id="object-type-grant-user"
              initialRoles={roles}
              onChange={selectCandidateSubject}
              placeholder={t("knowledgeNetwork.propertyAuthorizationSearchRole")}
              resourceId={objectTypeRef}
              resourceType="object_type"
              value={candidateUserId}
            />
          )}
        </div>
        {renderBaseOperationFields()}
        <footer className={styles.baseGrantFooter}>
          <div className={styles.baseGrantSubmitSummary}>
            <span aria-hidden className={styles.baseGrantStepIndex}>
              3
            </span>
            <span aria-live="polite">
              {t(
                !candidateUserId
                  ? "systemAdmin.objectGrants.grantNeedsSubject"
                  : candidateWriteLocked
                    ? "systemAdmin.objectGrants.delegateLocked"
                    : !candidateOperations.length
                      ? canClearCandidate
                        ? "systemAdmin.objectGrants.grantClearReady"
                        : candidateEffect === "deny"
                          ? "systemAdmin.objectGrants.grantNeedsDeniedOperation"
                          : "systemAdmin.objectGrants.grantNeedsOperation"
                      : !candidateHasChanges
                        ? "systemAdmin.objectGrants.grantNoChanges"
                        : candidateEffect === "deny"
                          ? "systemAdmin.objectGrants.grantSetReady"
                          : "systemAdmin.objectGrants.grantReady",
                {
                  count: candidateOperations.length,
                  effect: t(`systemAdmin.objectGrants.effect.${candidateEffect}`),
                },
              )}
            </span>
          </div>
          <AppButton
            disabled={
              !candidateUserId ||
              (!candidateOperations.length && !canClearCandidate) ||
              !candidateHasChanges ||
              !canEditBaseDraft ||
              candidateWriteLocked ||
              catalogLoading
            }
            icon={<PlusOutlined />}
            loading={baseBusy}
            onClick={() => void handleAddBaseUser()}
            type="primary"
          >
            {t("systemAdmin.objectGrants.saveGrant")}
          </AppButton>
        </footer>
      </div>
      {baseGrantNotice}
    </section>
  );
  const departmentScope = (grant: ObjectGrant) =>
    [
      t("knowledgeNetwork.dataPermissionLocal"),
      t(
        grant.includeDescendants
          ? "knowledgeNetwork.dataPermissionDescendants"
          : "knowledgeNetwork.dataPermissionDirectMembers",
      ),
    ].join(" · ");
  const sourceScope =
    bindingDetails?.row.subjectDetail ??
    (sourceGrant?.accessorType === "department" ? departmentScope(sourceGrant) : undefined);
  const baseSourceDrawer = (
    <GrantSourceDrawer
      onClose={() => {
        setSourceTarget(undefined);
        setSourceOperation(undefined);
        setBindingDetails(undefined);
      }}
      open={Boolean(sourceGrant || bindingDetails)}
      subject={
        bindingDetails ? bindingDetails.row.subject : sourceGrantee || sourceGrant?.accessorId
      }
      summary={
        <>
          {sourceScope && (
            <span>
              {sourceScope}
              {bindingDetails?.row.subjectLimit && <> · {bindingDetails.row.subjectLimit}</>}
            </span>
          )}
          <Typography.Text type="secondary">
            {t(
              bindingDetails
                ? "knowledgeNetwork.dataPermissionBindingSourceHint"
                : "systemAdmin.objectGrants.sourceDrawerDescription",
            )}
          </Typography.Text>
        </>
      }
    >
      <Table<SourceRow>
        className={styles.sourceTable}
        columns={sourceColumns}
        dataSource={sourceRows}
        locale={{ emptyText: t("systemAdmin.objectGrants.sourceEmpty") }}
        pagination={false}
        rowKey={(source) =>
          "bindingId" in source
            ? `${source.bindingId}:${source.operation}`
            : source.grantIds.join("|")
        }
        size="small"
        tableLayout="fixed"
      />
    </GrantSourceDrawer>
  );
  const basePanel = (
    <div className={[styles.panel, styles.basePanel].join(" ")}>
      <div className={styles.panelIntro}>
        <div>
          <h2>{t("knowledgeNetwork.propertyAuthorizationTabBase")}</h2>
          <p>{t("knowledgeNetwork.propertyAuthorizationBaseDescription")}</p>
        </div>
      </div>

      {baseLoadError ? (
        <Alert
          action={<AppButton onClick={() => void loadBase()}>{t("common.retry")}</AppButton>}
          description={baseLoadError}
          message={t("common.requestFailed")}
          showIcon
          type="error"
        />
      ) : null}

      {baseComposer}

      <section className={styles.baseGrantMatrix}>
        <header className={styles.baseGrantMatrixHead}>
          <strong>{t("systemAdmin.objectGrants.grantDetails")}</strong>
          <span>
            {t("systemAdmin.objectGrants.grantUserCount", { count: objectGrants.length })}
          </span>
        </header>
        <Table<ObjectGrant>
          className={styles.baseGrantTable}
          columns={baseGrantColumns}
          dataSource={objectGrants}
          loading={baseLoading}
          locale={{
            emptyText: (
              <div className={styles.baseGrantEmpty}>
                <Empty
                  description={t("systemAdmin.objectGrants.drawerEmpty")}
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                />
                <span>{t("systemAdmin.objectGrants.drawerEmptyHelp")}</span>
              </div>
            ),
          }}
          pagination={false}
          rowKey={(grant) =>
            JSON.stringify([grant.accessorType, grant.accessorId, grant.includeDescendants])
          }
          size="small"
          tableLayout="fixed"
        />
      </section>

      {baseSourceDrawer}
    </div>
  );
  const propertyPanel = (propertyEditable: boolean) => {
    const rows = propertyEditable ? propertyRows : savedPropertyRows;
    return (
      <div
        className={`${styles.propertyWorkspace} ${embeddedProperty ? styles.embeddedPropertyWorkspace : ""}`}
      >
        {!embeddedProperty && (
          <aside className={styles.subjectRail}>
            <div className={styles.subjectRailHead}>
              <h2>
                {t("knowledgeNetwork.propertyAuthorizationSubjectTitle")}
                <Tooltip title={t("knowledgeNetwork.propertyAuthorizationSubjectHelp")}>
                  <InfoCircleOutlined
                    aria-label={t("knowledgeNetwork.propertyAuthorizationSubjectHelp")}
                    tabIndex={0}
                  />
                </Tooltip>
              </h2>
              <p>{t("knowledgeNetwork.propertyAuthorizationSubjectDescription")}</p>
            </div>
            <Segmented
              block
              onChange={(value) =>
                confirmManualDiscard(() => {
                  setSubjectType(value as PropertyGrantSubjectType);
                  setSubjectId(undefined);
                  setDraft(new Map());
                })
              }
              options={[
                {
                  icon: <UserOutlined />,
                  label: t("knowledgeNetwork.propertyAuthorizationUser"),
                  value: "user",
                },
                ...(canUseRoleSubjects
                  ? [
                      {
                        icon: <TeamOutlined />,
                        label: t("knowledgeNetwork.propertyAuthorizationRole"),
                        value: "role",
                      },
                    ]
                  : []),
              ]}
              value={subjectType}
            />
            {subjectType === "user" ? (
              <div className={styles.subjectUserPickerSection}>
                <span>{t("knowledgeNetwork.propertyAuthorizationUserOrganizationFilter")}</span>
                <GrantableUserPicker
                  ariaLabel={t("knowledgeNetwork.propertyAuthorizationSelectUser")}
                  className={styles.subjectUserPicker}
                  initialUsers={users}
                  onChange={(nextUserId) => confirmManualDiscard(() => setSubjectId(nextUserId))}
                  onUsersChange={(selectedUsers) => {
                    if (selectedUsers.length) {
                      setUsers((current) => mergeUsers(current, selectedUsers));
                    }
                  }}
                  presentation="inline"
                  resourceId={objectTypeRef}
                  resourceType="object_type"
                  value={subjectId}
                />
              </div>
            ) : (
              <GrantableRolePicker
                ariaLabel={t("knowledgeNetwork.propertyAuthorizationSearchRole")}
                className={styles.subjectUserPicker}
                initialRoles={roles}
                onChange={(nextRoleId) => confirmManualDiscard(() => setSubjectId(nextRoleId))}
                onRolesChange={(selectedRoles) => {
                  if (!selectedRoles.length) return;
                  setRoles((current) => {
                    const byId = new Map(current.map((role) => [role.id, role]));
                    selectedRoles.forEach((role) => byId.set(role.id, role));
                    return [...byId.values()];
                  });
                }}
                presentation="inline"
                resourceId={objectTypeRef}
                resourceType="object_type"
                value={subjectId}
              />
            )}
          </aside>
        )}

        <section className={styles.matrixArea}>
          {!selectedSubject ? (
            <div className={styles.subjectEmpty}>
              <SafetyCertificateOutlined />
              <h3>{t("knowledgeNetwork.propertyAuthorizationSelectSubject")}</h3>
              <p>{t("knowledgeNetwork.propertyAuthorizationSelectSubjectDescription")}</p>
            </div>
          ) : (
            <>
              {!embeddedProperty && (
                <div className={styles.subjectSummary}>
                  <div className={styles.subjectSummaryIdentity}>
                    <Avatar
                      icon={subjectType === "role" ? <TeamOutlined /> : <UserOutlined />}
                      size={42}
                    />
                    <span>
                      <strong>{currentSubjectRecord?.name || selectedSubject.id}</strong>
                      <span className={styles.subjectSummaryMeta}>
                        <small>
                          {subjectType === "role"
                            ? t("knowledgeNetwork.propertyAuthorizationRole")
                            : (currentSubjectRecord as AdminUser | undefined)?.account}
                        </small>
                      </span>
                    </span>
                  </div>
                  <div className={styles.summaryStat}>
                    <span>{t("knowledgeNetwork.propertyAuthorizationBasePermission")}</span>
                    {levelTag(baseLevel)}
                  </div>
                  <div className={styles.summaryStat}>
                    <span>
                      {t("knowledgeNetwork.propertyAuthorizationPropertyCount", {
                        count: propertyFields.length,
                      })}
                    </span>
                  </div>
                  <div className={styles.summaryStat}>
                    <span>
                      {t("knowledgeNetwork.propertyAuthorizationExplicitCount", {
                        count: explicitCount,
                      })}
                    </span>
                  </div>
                </div>
              )}
              {embeddedProperty && !propertyLoading && (!grantSnapshot || projectionFailed) && (
                <Alert
                  type="error"
                  message={t(
                    grantSnapshot
                      ? "knowledgeNetwork.propertyAuthorizationProjectionFailed"
                      : "knowledgeNetwork.propertyAuthorizationSnapshotFailed",
                  )}
                  action={
                    <AppButton
                      disabled={!!draft.size}
                      onClick={() => setPropertyRetry((current) => current + 1)}
                    >
                      {t("common.retry")}
                    </AppButton>
                  }
                />
              )}
              <div className={styles.matrixToolbar}>
                <div className={styles.matrixFilters}>
                  <Input
                    allowClear
                    onChange={(event) => {
                      setPropertyKeyword(event.target.value);
                      if (embeddedProperty) setSelectedProperties([]);
                    }}
                    placeholder={t("knowledgeNetwork.propertyAuthorizationSearchProperty")}
                    prefix={<SearchOutlined />}
                    value={propertyKeyword}
                  />
                  <Select
                    onChange={(filter) => {
                      setPropertyFilter(filter);
                      if (embeddedProperty) setSelectedProperties([]);
                    }}
                    options={(["all", "explicit", "inherit", "invalid"] as PropertyFilter[]).map(
                      (value) => ({
                        label: t(
                          `knowledgeNetwork.propertyAuthorizationFilter${value[0].toUpperCase()}${value.slice(1)}`,
                        ),
                        value,
                      }),
                    )}
                    value={propertyFilter}
                  />
                </div>
                {propertyEditable && selectedProperties.length ? (
                  <div className={styles.matrixToolbarActions}>
                    <div className={styles.batchBar}>
                      <strong>
                        {t("knowledgeNetwork.propertyAuthorizationSelected", {
                          count: selectedProperties.length,
                        })}
                      </strong>
                      <Select
                        aria-label={t("knowledgeNetwork.propertyAuthorizationBatchSet")}
                        onChange={applyBatch}
                        options={LEVELS.filter((level) => level !== "inherit").map((level) => ({
                          label: t(`knowledgeNetwork.propertyAuthorizationLevel.${level}`),
                          value: level,
                          disabled: level === "masked" && !canMaskSelection,
                        }))}
                        placeholder={t("knowledgeNetwork.propertyAuthorizationBatchSet")}
                      />
                      <AppButton onClick={() => applyBatch("inherit")}>
                        {t("knowledgeNetwork.propertyAuthorizationRestoreInheritance")}
                      </AppButton>
                    </div>
                  </div>
                ) : null}
              </div>

              {propertyEditable && invalidMaskedProperties.length ? (
                <Alert
                  className={styles.validationAlert}
                  message={t("knowledgeNetwork.propertyAuthorizationMaskedMissing")}
                  showIcon
                  type="error"
                />
              ) : null}
              {propertyEditable && tooManyChanges ? (
                <Alert
                  className={styles.validationAlert}
                  message={t("knowledgeNetwork.propertyAuthorizationBatchLimit", {
                    count: MAX_PROPERTY_GRANT_CHANGES,
                  })}
                  showIcon
                  type="error"
                />
              ) : null}

              <Table<PropertyRow>
                columns={propertyColumns(propertyEditable)}
                dataSource={embeddedProperty && !grantSnapshot ? [] : rows}
                loading={propertyLoading}
                locale={{
                  emptyText: t(
                    propertyFields.length
                      ? "knowledgeNetwork.propertyAuthorizationNoProperty"
                      : "knowledgeNetwork.propertyAuthorizationEmptyModel",
                  ),
                }}
                pagination={
                  rows.length > PROPERTY_PAGE_SIZE
                    ? {
                        defaultPageSize: PROPERTY_PAGE_SIZE,
                        pageSizeOptions: [50, 100, 200],
                        showSizeChanger: true,
                      }
                    : false
                }
                rowKey="name"
                rowSelection={
                  propertyEditable
                    ? {
                        columnWidth: embeddedProperty ? 36 : undefined,
                        getCheckboxProps: () => ({
                          disabled:
                            !canManageSelectedPropertySubject ||
                            !grantSnapshot ||
                            propertySaving ||
                            propertyLoading,
                        }),
                        onChange: setSelectedProperties,
                        preserveSelectedRowKeys: true,
                        selectedRowKeys: selectedProperties,
                      }
                    : undefined
                }
                scroll={{ x: embeddedProperty ? 840 : 930 }}
                tableLayout={embeddedProperty ? "fixed" : undefined}
                size="middle"
              />
            </>
          )}
        </section>
      </div>
    );
  };
  const propertySaveActions = draft.size ? (
    <div className={styles.saveActions}>
      <span>{t("knowledgeNetwork.propertyAuthorizationUnsaved", { count: draft.size })}</span>
      <AppButton onClick={() => setDraft(new Map())}>{t("common.cancel")}</AppButton>
      <Tooltip
        title={
          tooManyChanges
            ? t("knowledgeNetwork.propertyAuthorizationBatchLimit", {
                count: MAX_PROPERTY_GRANT_CHANGES,
              })
            : invalidMaskedProperties.length
              ? t("knowledgeNetwork.propertyAuthorizationMaskedMissing")
              : undefined
        }
      >
        <span>
          <AppButton
            disabled={
              !canManageSelectedPropertySubject ||
              Boolean(invalidMaskedProperties.length) ||
              tooManyChanges
            }
            loading={propertySaving}
            onClick={savePropertyChanges}
            type="primary"
          >
            {t("knowledgeNetwork.propertyAuthorizationSave", { count: draft.size })}
          </AppButton>
        </span>
      </Tooltip>
    </div>
  ) : null;
  const initializeBaseCandidate = (recipient?: GrantRecipient) => {
    const descendants = recipient?.type === "department" && recipient.descendants;
    setCandidateDescendants(descendants);
    const type = recipient?.type ?? "user";
    setCandidateSubjectType(type);
    setCandidateUserId(recipient?.id);
    const grant = objectGrants.find((row) =>
      objectGrantMatchesSubject(row, recipient?.id, type, descendants),
    );
    if (
      !inline &&
      !grant &&
      !candidateGrant &&
      type === "department" &&
      candidateSubjectType === type &&
      candidateUserId === recipient?.id
    )
      return;
    const source = {
      authoritySource: candidateAuthoritySource,
      createdBy: runtimeConfig.currentUser.id,
      grant,
    };
    const allowed = managedObjectGrantOperations(source);
    const denied = managedObjectGrantOperations({ ...source, effect: "deny" });
    const showDenied = !allowed.length && denied.length > 0;
    setCandidateEffect(showDenied ? "deny" : "allow");
    setCandidateOperations(showDenied ? denied : allowed);
  };
  const selectManualDataSubject = (recipient?: RowFilterSubject) => {
    if (inline) return;
    setManualSubject(recipient);
    if (activeTab === "property") {
      setSubjectType(recipient?.type ?? "user");
      setSubjectId(recipient?.id);
      setDraft(new Map());
      setSelectedProperties([]);
      setPropertyKeyword("");
      setPropertyFilter("all");
    }
  };
  const openManualEditor = (recipient?: GrantRecipient) => {
    setManualSubject(recipient);
    if (activeTab === "base") {
      initializeBaseCandidate(recipient);
    } else if (activeTab === "property" && recipient?.type !== "department") {
      setSubjectType(recipient?.type ?? "user");
      setSubjectId(recipient?.id);
      setDraft(new Map());
    }
    setManualEditorOpen(true);
  };
  const closeManualEditor = () => {
    const close = () => {
      setDraft(new Map());
      setRowFilterDirty(false);
      setManualEditorOpen(false);
      setManualRevision((current) => current + 1);
    };
    confirmManualDiscard(close);
  };
  const baseManualRows: PermissionListRow[] = objectGrants.flatMap((grant) => {
    const sources = grant.grants?.filter(
      (source) => source.active && source.policySource !== "automatic_template",
    );
    if (grant.grants?.length && !sources?.length) return [];
    const subjectType = grant.accessorType ?? (isRoleGrantSubject(grant) ? "role" : "user");
    const subject = resolveGrantSubject(grant);
    const baseRules = sources?.length
      ? [
          ...new Map(
            sources.map((source) => [`${source.operation}:${source.effect}`, source]),
          ).values(),
        ]
      : [
          ...grant.operations.map((operation) => ({ operation, effect: "allow" as const })),
          ...(grant.deniedOperations ?? []).map((operation) => ({
            operation,
            effect: "deny" as const,
          })),
        ];
    return [
      {
        id: `manual:${subjectType === "department" && grant.includeDescendants ? "department-tree" : subjectType}:${grant.accessorId}`,
        departmentDirectory: subjectType === "department" ? { source: "local" } : undefined,
        includeDescendants: grant.includeDescendants,
        subjectType,
        subjectId: grant.accessorId,
        subject:
          subjectType === "department" && !grant.accessorName ? (
            <PermissionRecipientLabel
              subject={{ type: "department", id: grant.accessorId }}
              source="local"
              showType={false}
            />
          ) : (
            subject.name
          ),
        subjectDetail:
          subjectType === "department"
            ? departmentScope(grant)
            : subjectType === "user" && subject.account !== subject.name
              ? subject.account
              : undefined,
        baseRules,
        actions: (edit) => (
          <Space>
            <AppButton type="link" onClick={() => setSourceTarget(grant)}>
              {t("common.viewDetails")}
            </AppButton>
            {subjectType !== "public" && (
              <AppButton
                type="link"
                disabled={!canEditBaseDraft || isProtectedBaseGrant(grant)}
                onClick={() =>
                  edit(
                    subjectType === "department"
                      ? {
                          type: subjectType,
                          id: grant.accessorId,
                          descendants: !!grant.includeDescendants,
                        }
                      : { type: subjectType, id: grant.accessorId },
                  )
                }
              >
                {t("common.edit")}
              </AppButton>
            )}
            <AppButton
              danger
              type="link"
              disabled={
                !baseReady ||
                baseBusy ||
                !canRevoke ||
                isProtectedBaseGrant(grant) ||
                !revocableSourcesForGrant(grant).length
              }
              onClick={() => deleteBaseGrant(grant)}
            >
              {t("common.delete")}
            </AppButton>
          </Space>
        ),
      },
    ];
  });
  const manualRowEditor = (recipientName?: string, resultOnly = false, emptyState?: ReactNode) => (
    <RowFilterAuthorizationPanel
      allowRoleSubjects={canReadRoleRowFilters}
      allowUserSubjects={canReadUserRowFilters}
      canWriteRole={canWriteRoleRowFilters}
      canWriteUser={canWriteUserRowFilters}
      discardNonce={rowFilterDiscardNonce}
      initialSubjectId={manualSubject?.id}
      recipientName={recipientName}
      initialSubjectType={manualSubject?.type === "department" ? undefined : manualSubject?.type}
      objectTypeRef={objectTypeRef}
      onBeforeSubjectChange={confirmManualDiscard}
      onDirtyChange={setRowFilterDirty}
      embedded={unified && !manualEditorOpen}
      key={resultOnly ? manualRevision : "editor"}
      resultOnly={resultOnly}
      emptyState={emptyState}
      onSavingChange={resultOnly ? undefined : setRowEditorBusy}
      onCanSubmitChange={resultOnly ? undefined : setRowEditorCanSubmit}
      submitRef={resultOnly ? undefined : rowEditorRef}
      onSaved={() => {
        setWorkspaceEditing(false);
        setRowFilterDirty(false);
        setManualRevision((current) => current + 1);
        if (grantEditorRequest && !inline) changeGrantEditorRequest();
        else setManualEditorOpen(false);
      }}
      roles={roles}
      users={users}
    />
  );
  if (loading) {
    return (
      <KnowledgeNetworkResourceConfigShell
        loading
        onBack={() => {
          void returnToWorkspace();
        }}
        subtitle={`${networkId} / ${objectTypeId}`}
        title={t("knowledgeNetwork.propertyAuthorizationAction")}
      />
    );
  }
  if (!detail) {
    return <Empty description={t("knowledgeNetwork.propertyAuthorizationLoadFailed")} />;
  }

  const operationChoices = [...baseOps]
    .sort((left, right) => {
      const order = ["view_detail", "query_data", "modify", "delete", "authorize"];
      return order.indexOf(left.key) - order.indexOf(right.key);
    })
    .map((operation) => ({
      value: operation.key,
      label: t(`knowledgeNetwork.dataPermissionBaseOperations.${operation.key}`, {
        defaultValue: operation.label,
      }),
      requires: operation.requires,
      description: operation.description,
    }));
  const workspaceBusy = baseBusy || grantEditorBusy || rowEditorBusy || propertySaving;
  const selectWorkspaceSubject = (
    recipient?: GrantRecipient,
    kind = recipient?.type ?? subjectKind,
  ) => {
    if (workspaceBusy) return;
    confirmDiscard(() => {
      setSubjectKind(kind);
      setWorkspaceEditing(false);
      setManualSubject(recipient);
      setSubjectId(undefined);
      if (recipient?.id !== manualSubject?.id || recipient?.type !== manualSubject?.type)
        setGrantSnapshot(null);
      setDraft(new Map());
      setSelectedProperties([]);
      setPropertyKeyword("");
      setPropertyFilter("all");
      setDataPermissionDirty(false);
      setRowFilterDirty(false);
      setRowEditorCanSubmit(false);
      if (kind !== "user") setFilterDepartment("");
      if (recipient && window.matchMedia("(max-width: 760px)").matches) setRailCollapsed(true);
    });
  };
  const selectedDepartment = manualSubject?.type === "department" ? manualSubject : undefined;
  const departmentScopeControl = workspaceEditing && selectedDepartment && (
    <Checkbox
      checked={selectedDepartment.descendants}
      disabled={workspaceBusy}
      onChange={(event) => {
        const descendants = event.target.checked;
        confirmDiscard(() => setManualSubject({ ...selectedDepartment, descendants }));
      }}
    >
      {t("knowledgeNetwork.dataPermissionDescendants")}
    </Checkbox>
  );
  const selectedUser = manualSubject?.type === "user" ? userMap.get(manualSubject.id) : undefined;
  const selectedRole = manualSubject?.type === "role" ? roleMap.get(manualSubject.id) : undefined;
  const selectedBaseGrant =
    manualSubject &&
    objectGrants.find((grant) =>
      objectGrantMatchesSubject(
        grant,
        manualSubject.id,
        manualSubject.type,
        selectedDepartment?.descendants,
      ),
    );
  const subjectRail = (grantedSubjects: ReactNode) => (
    <aside className={styles.subjectRail}>
      <div className={styles.railHeading}>
        {!railCollapsed && (
          <>
            <h2>{t("knowledgeNetwork.propertyAuthorizationSubjectTitle")}</h2>
            <Checkbox
              checked={onlyGranted}
              disabled={workspaceBusy}
              onChange={(event) => setOnlyGranted(event.target.checked)}
            >
              {t("knowledgeNetwork.dataPermissionOnlyGranted")}
            </Checkbox>
          </>
        )}
        <AppButton
          type="text"
          size="small"
          icon={railCollapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
          aria-expanded={!railCollapsed}
          aria-label={t(
            railCollapsed
              ? "knowledgeNetwork.dataPermissionExpandSubjects"
              : "knowledgeNetwork.dataPermissionCollapseSubjects",
          )}
          onClick={() => setRailCollapsed(!railCollapsed)}
        />
      </div>
      {!railCollapsed && (
        <>
          <Segmented
            block
            size="small"
            value={subjectKind}
            disabled={workspaceBusy}
            onChange={(type) => selectWorkspaceSubject(undefined, type as GrantRecipient["type"])}
            options={[
              {
                value: "department",
                label: t("knowledgeNetwork.dataPermissionSubjects.department"),
                icon: <ApartmentOutlined />,
              },
              {
                value: "user",
                label: t("knowledgeNetwork.dataPermissionSubjects.user"),
                icon: <UserOutlined />,
              },
              {
                value: "role",
                label: t("knowledgeNetwork.dataPermissionSubjects.role"),
                icon: <TeamOutlined />,
                disabled: !canReadRoleRowFilters && !canGrant,
              },
            ]}
          />
          {onlyGranted ? (
            grantedSubjects
          ) : subjectKind === "department" ? (
            <PermissionDirectoryPicker
              inline
              kind="department"
              platformTree
              departmentOnly
              namespace={{ source: "local" }}
              grantObjectTypeRef={objectTypeRef}
              disabled={workspaceBusy}
              value={selectedDepartment?.id ?? ""}
              onChange={(id) => {
                const scopes =
                  activeTab === "property" && id ? columnDepartmentScopes.get(id) : undefined;
                selectWorkspaceSubject(
                  id
                    ? {
                        type: "department",
                        id,
                        descendants: !!scopes?.has(true) && !scopes.has(false),
                      }
                    : undefined,
                );
              }}
            />
          ) : subjectKind === "user" ? (
            <div className={styles.subjectUserPickerSection}>
              <PermissionDirectoryPicker
                kind="department"
                platformTree
                departmentOnly
                namespace={{ source: "local" }}
                grantObjectTypeRef={objectTypeRef}
                placeholder={t("knowledgeNetwork.dataPermissionUserFilter")}
                value={filterDepartment}
                disabled={workspaceBusy}
                onChange={setFilterDepartment}
              />
              {filterFailed ? (
                <Alert
                  type="warning"
                  message={t("knowledgeNetwork.dataPermissionDirectoryLookupFailed")}
                />
              ) : filterDepartment && !departmentMembers ? (
                <Spin />
              ) : (
                <GrantableUserPicker
                  ariaLabel={t("knowledgeNetwork.dataPermissionSubjectId")}
                  className={styles.subjectUserPicker}
                  compact
                  initialUsers={users}
                  departmentMemberIds={filterDepartment ? departmentMembers : undefined}
                  disabled={workspaceBusy}
                  onChange={(id) => selectWorkspaceSubject(id ? { type: "user", id } : undefined)}
                  onUsersChange={(picked) => setUsers((current) => mergeUsers(current, picked))}
                  presentation="inline"
                  resourceId={objectTypeRef}
                  resourceType="object_type"
                  value={manualSubject?.type === "user" ? manualSubject.id : undefined}
                />
              )}
            </div>
          ) : (
            <GrantableRolePicker
              ariaLabel={t("knowledgeNetwork.propertyAuthorizationSearchRole")}
              className={styles.subjectUserPicker}
              compact
              initialRoles={roles}
              disabled={workspaceBusy}
              onChange={(id) => selectWorkspaceSubject(id ? { type: "role", id } : undefined)}
              onRolesChange={(picked) =>
                setRoles((current) => [
                  ...new Map([...current, ...picked].map((role) => [role.id, role])).values(),
                ])
              }
              presentation="inline"
              resourceId={objectTypeRef}
              resourceType="object_type"
              value={manualSubject?.type === "role" ? manualSubject.id : undefined}
            />
          )}
        </>
      )}
    </aside>
  );
  const resultRows = operationChoices.map(({ value: key, label }) => {
    const decision = operationSources.find((item) => item.operation === key);
    const matched = (decision?.steps ?? []).flatMap((step) =>
      step.matched_grants.map((grant) => {
        const kind = t(`knowledgeNetwork.dataPermissionSubjects.${grant.subject_kind}`, {
          defaultValue: grant.subject_kind,
        });
        const name =
          grant.subject_id === manualSubject?.id && step.resource_type === "object_type"
            ? t("knowledgeNetwork.dataPermissionDirectBase")
            : grant.subject_name || t("knowledgeNetwork.permissionMatrix.sourceByServer");
        const scope =
          step.resource_type === "knowledge_network"
            ? t("knowledgeNetwork.dataPermissionNetworkSource")
            : "";
        return {
          key: grant.grant_id,
          label: [scope, kind, name].filter(Boolean).join(" · "),
          effect: grant.effect,
          operation: grant.operation,
        };
      }),
    );
    const direct = (selectedBaseGrant?.grants ?? []).filter(
      (grant) => grant.active && grant.operation === key,
    );
    const sources = matched.length
      ? matched
      : direct.map((grant) => ({
          key: grant.grantId,
          label: sourceLabel({ ...grant, grantIds: [grant.grantId] }),
          effect: grant.effect,
          operation: grant.operation,
        }));
    const effective = selectedBaseGrant?.effectiveDecisions?.find((item) => item.operation === key);
    const effect =
      decision?.decision ??
      effective?.decision ??
      (sources.some((source) => source.effect === "deny")
        ? "deny"
        : subjectOperations.includes(key)
          ? "allow"
          : undefined);
    const basis = decision?.basis ?? effective?.basis;
    const status =
      effect === "allow"
        ? "allow"
        : effect === "deny" && (basis !== "default" || sources.length)
          ? "deny"
          : "none";
    return {
      key,
      label,
      direct: direct.length > 0,
      sources,
      status,
      basis,
    };
  });
  const baseResults = (
    <div className={styles.baseResults}>
      {sourcesFailed && (
        <Alert type="warning" message={t("knowledgeNetwork.permissionMatrix.effectiveLoadError")} />
      )}
      <Table
        rowKey="key"
        loading={sourcesLoading || baseLoading || catalogLoading}
        pagination={false}
        dataSource={resultRows}
        columns={[
          {
            title: t("knowledgeNetwork.dataPermissionOperation"),
            dataIndex: "label",
            width: "30%",
          },
          {
            title: t("knowledgeNetwork.permissionMatrix.effectivePermissions"),
            width: "25%",
            render: (_, row) => (
              <Tag
                color={row.status === "allow" ? "green" : row.status === "deny" ? "red" : undefined}
              >
                {t(
                  row.status === "none"
                    ? "knowledgeNetwork.dataPermissionNoGrant"
                    : `knowledgeNetwork.permissionMatrix.${row.status}`,
                )}
              </Tag>
            ),
          },
          {
            title: t("knowledgeNetwork.propertyAuthorizationColumnSource"),
            render: (_, row) => {
              if (!row.sources.length)
                return row.basis && row.basis !== "default"
                  ? t(`knowledgeNetwork.permissionMatrix.basis.${row.basis}`, {
                      defaultValue: row.basis,
                    })
                  : "—";
              const lines = row.sources.map((source, index) => (
                <div key={source.key + ":" + index} className={styles.operationSource}>
                  <span>{source.label}</span>
                  {source.operation !== row.key && (
                    <span>
                      {t(`knowledgeNetwork.dataPermissionBaseOperations.${source.operation}`, {
                        defaultValue: source.operation,
                      })}
                    </span>
                  )}
                  {(row.sources.length > 1 || row.status !== source.effect) && (
                    <span>{t(`knowledgeNetwork.permissionMatrix.${source.effect}`)}</span>
                  )}
                </div>
              ));
              return lines.length === 1 ? (
                <div className={styles.operationSource}>
                  {lines}
                  {row.direct && selectedBaseGrant && (
                    <AppButton
                      type="link"
                      onClick={() => {
                        setSourceOperation(row.key);
                        setSourceTarget(selectedBaseGrant);
                      }}
                    >
                      {t("knowledgeNetwork.permissionMatrix.viewSources")}
                    </AppButton>
                  )}
                </div>
              ) : (
                <details>
                  <summary>
                    {t("knowledgeNetwork.dataPermissionSourceCount", { count: lines.length })}
                  </summary>
                  {lines}
                  {row.direct && selectedBaseGrant && (
                    <AppButton
                      type="link"
                      onClick={() => {
                        setSourceOperation(row.key);
                        setSourceTarget(selectedBaseGrant);
                      }}
                    >
                      {t("knowledgeNetwork.permissionMatrix.viewSources")}
                    </AppButton>
                  )}
                </details>
              );
            },
          },
        ]}
      />
    </div>
  );
  const workspaceSubjectName =
    manualSubject &&
    (selectedUser?.name ||
      selectedRole?.name ||
      selectedBaseGrant?.accessorName ||
      (manualSubject.id === fromMatrix?.subject.id && manualSubject.type === fromMatrix.subject.type
        ? fromMatrix.subject.name
        : undefined) || (
        <PermissionRecipientLabel subject={manualSubject} source="local" showType={false} />
      ));
  const workspaceSummary = manualSubject && (
    <div className={styles.subjectSummary}>
      <div className={styles.subjectSummaryIdentity}>
        <Avatar
          icon={
            selectedDepartment ? (
              <ApartmentOutlined />
            ) : selectedRole ? (
              <TeamOutlined />
            ) : (
              <UserOutlined />
            )
          }
          size={30}
        />
        <span>
          <strong>{workspaceSubjectName}</strong>
          <small className={styles.subjectSummaryMeta}>
            <span>{t(`knowledgeNetwork.dataPermissionSubjects.${manualSubject.type}`)}</span>
            {selectedDepartment
              ? t(
                  selectedDepartment.descendants
                    ? "knowledgeNetwork.dataPermissionDescendants"
                    : "knowledgeNetwork.dataPermissionDirectMembers",
                )
              : selectedUser?.account ||
                (manualSubject.type === "role"
                  ? t("knowledgeNetwork.dataPermissionRoleScope")
                  : selectedBaseGrant?.accessorAccount)}
          </small>
        </span>
      </div>
      {activeTab !== "base" && (
        <div className={styles.summaryStat}>
          <span>
            {t(
              manualSubject.type === "department"
                ? "knowledgeNetwork.propertyAuthorizationBasePermission"
                : "knowledgeNetwork.dataPermissionEffectiveBase",
            )}
          </span>
          {baseReady ? levelTag(baseLevel) : <span>—</span>}
        </div>
      )}
      {activeTab === "property" && !selectedDepartment && (
        <>
          <div className={styles.summaryStat}>
            <span>
              {t("knowledgeNetwork.propertyAuthorizationPropertyCount", {
                count: propertyFields.length,
              })}
            </span>
          </div>
          <div className={styles.summaryStat}>
            <span>
              {t("knowledgeNetwork.propertyAuthorizationExplicitCount", { count: explicitCount })}
            </span>
          </div>
        </>
      )}
    </div>
  );
  const changePermissionTab = (tab: AuthorizationTab) => {
    if (workspaceBusy) return;
    confirmDiscard(() => {
      if (grantEditorRequest) changeGrantEditorRequest();
      setActiveTab(tab);
      setWorkspaceEditing(false);
      setSelectedProperties([]);
      setPropertyFilter("all");
      setPropertyKeyword("");
      setDataPermissionDirty(false);
      setRowEditorCanSubmit(false);
    });
  };
  const fallbackDrawerOpen = unified && manualEditorOpen;
  const grantDrawerOpen = unified && (!!grantEditorRequest || fallbackDrawerOpen);
  const returnFromGrantEditor = () => {
    if (baseBusy || grantEditorBusy || rowEditorBusy || propertySaving) return;
    if (fallbackDrawerOpen) closeManualEditor();
    if (grantEditorRequest) confirmDiscard(() => changeGrantEditorRequest());
  };
  const editingGrant = grantEditorRequest ? grantEditorRequest !== "new" : !!manualSubject;
  const tabTitle =
    activeTab === "base"
      ? "knowledgeNetwork.propertyAuthorizationTabBase"
      : activeTab === "row-filter"
        ? "knowledgeNetwork.rowFilterTab"
        : "knowledgeNetwork.propertyAuthorizationTabProperty";
  const grantTitle = `${t(tabTitle)} · ${t(editingGrant ? "knowledgeNetwork.dataPermissionEditAuthorization" : "knowledgeNetwork.dataPermissionAddAuthorization")}`;

  return (
    <KnowledgeNetworkResourceConfigShell
      actions={unified ? null : propertySaveActions}
      onBack={
        grantDrawerOpen
          ? returnFromGrantEditor
          : () => confirmDiscard(() => void returnToWorkspace())
      }
      subtitle={`${networkId} / ${detail.id}`}
      title={t("knowledgeNetwork.propertyAuthorizationTitle", { name: detail.name })}
    >
      <div className={styles.page}>
        <AuthorizationRegistryFailureAlert
          error={catalogError}
          onRetry={retryAuthorizationRegistry}
        />
        <Tabs
          className={unified ? styles.workspaceTabs : undefined}
          activeKey={activeTab}
          items={[
            {
              children: (
                <RequireEdition
                  capability={CAPABILITIES.PERM_FINE_GRAINED}
                  minEdition="professional"
                  mountLockedContent={false}
                >
                  {!unified ? basePanel : null}
                </RequireEdition>
              ),
              key: "base",
              label: (
                <span className="console-tab-with-tier">
                  {t("knowledgeNetwork.propertyAuthorizationTabBase")}
                  <EditionBadge
                    capability={CAPABILITIES.PERM_FINE_GRAINED}
                    edition="professional"
                  />
                </span>
              ),
            },
            ...(canReadAnyRowFilters || canReadDataPermissions
              ? [
                  {
                    children: (
                      <RequireEdition
                        capability={CAPABILITIES.PERM_OBJECT_LEVEL}
                        minEdition="enterprise"
                      >
                        {!unified && canReadAnyRowFilters ? (
                          <RowFilterAuthorizationPanel
                            allowRoleSubjects={canReadRoleRowFilters}
                            allowUserSubjects={canReadUserRowFilters}
                            canWriteRole={canWriteRoleRowFilters}
                            canWriteUser={canWriteUserRowFilters}
                            discardNonce={rowFilterDiscardNonce}
                            initialSubjectId={configurationRequesterID}
                            objectTypeRef={objectTypeRef}
                            onBeforeSubjectChange={confirmDiscard}
                            onDirtyChange={setRowFilterDirty}
                            roles={roles}
                            users={users}
                          />
                        ) : null}
                      </RequireEdition>
                    ),
                    key: "row-filter",
                    label: (
                      <span className="console-tab-with-tier">
                        {t("knowledgeNetwork.rowFilterTab")}
                        <Tooltip title={t("knowledgeNetwork.rowFilterBoundary")}>
                          <InfoCircleOutlined
                            aria-label={t("knowledgeNetwork.rowFilterBoundary")}
                            className={styles.columnHelpIcon}
                            tabIndex={0}
                          />
                        </Tooltip>
                        <EditionBadge
                          alwaysShow
                          capability={CAPABILITIES.PERM_OBJECT_LEVEL}
                          edition="enterprise"
                        />
                      </span>
                    ),
                  },
                ]
              : []),
            {
              children: (
                <RequireEdition capability={CAPABILITIES.PERM_OBJECT_LEVEL} minEdition="enterprise">
                  {!unified ? propertyPanel(true) : null}
                </RequireEdition>
              ),
              key: "property",
              label: (
                <span className="console-tab-with-tier">
                  {t("knowledgeNetwork.propertyAuthorizationTabProperty")}
                  <Tooltip title={t("knowledgeNetwork.propertyAuthorizationBoundaryHint")}>
                    <InfoCircleOutlined
                      aria-label={t("knowledgeNetwork.propertyAuthorizationBoundaryHint")}
                      className={styles.columnHelpIcon}
                      tabIndex={0}
                    />
                  </Tooltip>
                  <EditionBadge
                    alwaysShow
                    capability={CAPABILITIES.PERM_OBJECT_LEVEL}
                    edition="enterprise"
                  />
                </span>
              ),
            },
          ]}
          onChange={(key) => changePermissionTab(key as AuthorizationTab)}
        />
        {unified && baseLoadError && (
          <Alert
            type="error"
            message={baseLoadError}
            action={<AppButton onClick={() => void loadBase()}>{t("common.retry")}</AppButton>}
          />
        )}
        <Drawer
          open={fallbackDrawerOpen}
          destroyOnHidden
          title={grantTitle}
          width={activeTab === "base" ? "min(760px, 100vw)" : "min(960px, 100vw)"}
          maskClosable={false}
          closable={!baseBusy && !rowEditorBusy && !propertySaving}
          keyboard={!baseBusy && !rowEditorBusy && !propertySaving}
          onClose={returnFromGrantEditor}
        >
          {activeTab === "base" ? (
            baseComposer
          ) : activeTab === "row-filter" ? (
            manualRowEditor()
          ) : (
            <>
              {propertyPanel(true)}
              {propertySaveActions}
            </>
          )}
        </Drawer>
        {unified && (
          <RequireEdition capability={CAPABILITIES.PERM_OBJECT_LEVEL} minEdition="enterprise">
            <DataPermissionPanel
              key={JSON.stringify([objectTypeRef, activeTab, inline])}
              workspace={
                inline
                  ? {
                      recipient: manualSubject,
                      subjectName: workspaceSubjectName,
                      editing: workspaceEditing,
                      departmentScope: departmentScopeControl,
                      onEdit: () => setWorkspaceEditing(true),
                      onFinish: () => setWorkspaceEditing(false),
                      subjectKind,
                      onlyGranted,
                      renderLayout: (grants, content) => (
                        <div
                          className={`${styles.propertyWorkspace} ${styles.sharedWorkspace} ${railCollapsed ? styles.railCollapsed : ""}`}
                        >
                          {subjectRail(grants)}
                          <section className={styles.workspaceContent}>
                            {workspaceSummary}
                            {content}
                          </section>
                        </div>
                      ),
                      beforeChange: confirmDiscard,
                      baseLevel,
                      decisions: decisionMap,
                      onReset: () => {
                        setWorkspaceEditing(false);
                        setDraft(new Map());
                        setSelectedProperties([]);
                        setRowEditorCanSubmit(false);
                        setRowFilterDiscardNonce((current) => current + 1);
                        setDataPermissionDirty(false);
                        setRowFilterDirty(false);
                      },
                      onBaseSaved: loadBase,
                      onColumnSaved: () => setPropertyRetry((current) => current + 1),
                    }
                  : undefined
              }
              section={
                activeTab === "base" ? "base" : activeTab === "row-filter" ? "row" : "column"
              }
              objectTypeRef={objectTypeRef}
              maskRevision={maskRevision}
              onColumnModelChange={setColumnModel}
              onColumnDepartmentScopesChange={setColumnDepartmentScopes}
              renderMaskAction={renderMaskAction}
              canWrite={isAdminGrantor && isAdminRevoker}
              users={users}
              roles={roles}
              onDirtyChange={setDataPermissionDirty}
              discardNonce={dataPermissionDiscardNonce}
              manualRows={activeTab === "base" ? baseManualRows : []}
              manualRevision={manualRevision}
              canWriteManualUser={
                activeTab === "base"
                  ? canGrant
                  : activeTab === "row-filter"
                    ? canWriteUserRowFilters
                    : canManageUserPropertyGrants
              }
              canWriteManualRole={
                activeTab === "base"
                  ? canGrant
                  : activeTab === "row-filter"
                    ? canWriteRoleRowFilters
                    : canUseRoleSubjects
              }
              onEditManual={inline ? selectWorkspaceSubject : openManualEditor}
              onAddManual={() => openManualEditor()}
              grantEditorRequest={inline ? undefined : grantEditorRequest}
              grantTitle={grantTitle}
              onGrantEditorRequestChange={changeGrantEditorRequest}
              manualData={
                activeTab !== "base"
                  ? {
                      canEdit:
                        activeTab === "row-filter"
                          ? manualSubject?.type === "role"
                            ? canWriteRoleRowFilters
                            : canWriteUserRowFilters
                          : canManageSelectedPropertySubject && !!grantSnapshot && !propertyLoading,
                      selectSubject: selectManualDataSubject,
                      beforeChange: confirmManualDiscard,
                      controls: (name, resultOnly, emptyState) =>
                        activeTab === "row-filter"
                          ? manualRowEditor(name, resultOnly, emptyState)
                          : propertyPanel(!resultOnly),
                      changes: activeTab === "property" ? draft.size : undefined,
                      hint:
                        activeTab === "property" && !propertyLoading && grantSnapshot && !draft.size
                          ? t("knowledgeNetwork.propertyAuthorizationNoChanges")
                          : undefined,
                      busy: activeTab === "row-filter" ? rowEditorBusy : propertySaving,
                      canSubmit:
                        activeTab === "row-filter"
                          ? rowEditorCanSubmit
                          : !!selectedSubject &&
                            !!grantSnapshot &&
                            !propertyLoading &&
                            Boolean(draft.size) &&
                            canManageSelectedPropertySubject &&
                            !invalidMaskedProperties.length &&
                            !tooManyChanges,
                      submit:
                        activeTab === "property"
                          ? savePropertyChanges
                          : () => void rowEditorRef.current?.submit(),
                    }
                  : undefined
              }
              onGrantEditorBusyChange={setGrantEditorBusy}
              manualBase={
                activeTab === "base"
                  ? {
                      selectSubject: initializeBaseCandidate,
                      results: baseResults,
                      canEdit: canEditBaseDraft && !candidateWriteLocked && !catalogLoading,
                      ready: baseReady,
                      dirty: Boolean(candidateUserId && candidateHasChanges),
                      viewBinding: (bindingId, row, removeOperation) =>
                        setBindingDetails({ bindingId, row, removeOperation }),
                      operationLabel: (key) =>
                        baseOps.find((operation) => operation.key === key)?.label ??
                        t(`knowledgeNetwork.dataPermissionBaseOperations.${key}`, {
                          defaultValue: key,
                        }),
                      controls: (
                        <BaseOperationPermissionEditor
                          choices={operationChoices}
                          directOnly={inline}
                          scopeControl={inline && departmentScopeControl}
                          effect={candidateEffect}
                          selected={candidateOperations}
                          disabled={!canEditBaseDraft || catalogLoading || candidateWriteLocked}
                          onEffectChange={selectCandidateEffect}
                          onChange={setCandidateOperations}
                        />
                      ),
                      canSubmit:
                        Boolean(candidateUserId) &&
                        (candidateOperations.length > 0 || canClearCandidate) &&
                        candidateHasChanges &&
                        canEditBaseDraft &&
                        !candidateWriteLocked &&
                        !catalogLoading,
                      busy: baseBusy,
                      submit: handleAddBaseUser,
                    }
                  : undefined
              }
            />
          </RequireEdition>
        )}
      </div>

      {unified && baseSourceDrawer}
      <ObjectTypeDataAttributeFormDrawer
        mode="mask-rule"
        onClose={() => setEditingMask(undefined)}
        onSubmit={saveMaskRule}
        open={Boolean(editingMask)}
        property={editingMask?.property}
      />
    </KnowledgeNetworkResourceConfigShell>
  );
}
