/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  CheckCircleOutlined,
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
  Drawer,
  Empty,
  Input,
  Modal,
  Space,
  Segmented,
  Select,
  Table,
  Tabs,
  Tag,
  Tooltip,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import type { RowFilterSubject } from "../types/row-filter-authorization";
import type { PermissionListRow } from "../components/object-type/data-permission/PermissionRuleList";
import { useCallback, useEffect, useMemo, useRef, useState, type Key } from "react";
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
import { GrantableRolePicker, GrantableUserPicker } from "@/modules/system-admin";
import { AuthorizationRegistryFailureAlert } from "@/modules/system-admin/components/AuthorizationRegistryFailureAlert";
import { ObjectTypeDataAttributeFormDrawer } from "@/modules/knowledge-network/components/object-type/data-attribute/ObjectTypeDataAttributeFormDrawer";
import { DataPermissionPanel } from "@/modules/knowledge-network/components/object-type/data-permission/DataPermissionPanel";
import { RowFilterAuthorizationPanel } from "@/modules/knowledge-network/components/object-type/row-filter/RowFilterAuthorizationPanel";
import { KnowledgeNetworkResourceConfigShell } from "@/modules/knowledge-network/components/shared/KnowledgeNetworkResourceConfigShell";
import { useKnowledgeNetworkCanOperate } from "@/modules/knowledge-network/hooks/useKnowledgeNetworkCanModify";
import { knowledgeNetworkReturnPath } from "@/modules/knowledge-network/lib/knowledge-network-navigation";
import {
  getKnowledgeNetworkObjectTypeDetail,
  updateKnowledgeNetworkObjectType,
} from "@/modules/knowledge-network/services/object-type.service";
import {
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
import { isMaskRuleValid } from "@/modules/knowledge-network/utils/mask-rule";
import {
  applyPropertySelectionBatch,
  basePropertyAccessLevel,
  propertyAccessRowState,
  summarizePropertyGrantChanges,
} from "@/modules/knowledge-network/utils/property-authorization";
import { authzPoints } from "@/modules/system-admin/permissions";
import {
  type GrantableRole,
  listGrantableRolesForObject,
  listObjectGrantsForObject,
  revokeObjectGrantsForObject,
  upsertObjectGrantForObject,
} from "@/modules/system-admin/services/authz.service";
import type { AdminUser } from "@/modules/system-admin/types/admin";
import type { GrantEffect, GrantRecord, ObjectGrant } from "@/modules/system-admin/types/authz";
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

type PropertyRow = ObjectTypeDataProperty & {
  effective: PropertyAccessLevel;
  explicit: PropertyAccessSelection;
  maskState: "configured" | "missing" | "invalid" | "unsupported";
  source: string;
};

type GrantSourceRow = GrantRecord & {
  grantIds: string[];
};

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
  const configurationSearch = useMemo(() => new URLSearchParams(window.location.search), []);
  const configurationRequesterID = configurationSearch.get("requester_id") ?? undefined;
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
  const [candidateSubjectType, setCandidateSubjectType] = useState<"user" | "role">("user");
  const [candidateEffect, setCandidateEffect] = useState<GrantEffect>("allow");
  const [candidateOperations, setCandidateOperations] = useState<string[]>([]);
  const [sourceAccessorId, setSourceAccessorId] = useState<string>();
  const [activeTab, setActiveTab] = useState<AuthorizationTab>(
    configurationRequesterID && canReadUserRowFilters ? "row-filter" : "base",
  );
  const unified = canReadDataPermissions && propertyAvailable;
  const [manualEditorOpen, setManualEditorOpen] = useState(
    Boolean(unified && configurationRequesterID && canReadAnyRowFilters),
  );
  const [manualSubject, setManualSubject] = useState<RowFilterSubject | undefined>(
    configurationRequesterID ? { type: "user", id: configurationRequesterID } : undefined,
  );
  const [manualRevision, setManualRevision] = useState(0);
  const [subjectType, setSubjectType] = useState<PropertyGrantSubjectType>("user");
  const [subjectId, setSubjectId] = useState<string>();
  const [propertyKeyword, setPropertyKeyword] = useState("");
  const [propertyFilter, setPropertyFilter] = useState<PropertyFilter>("all");
  const [selectedProperties, setSelectedProperties] = useState<Key[]>([]);
  const [grantSnapshot, setGrantSnapshot] = useState<PropertyGrantSnapshot | null>(null);
  const [propertyLoading, setPropertyLoading] = useState(false);
  const [propertySaving, setPropertySaving] = useState(false);
  const [draft, setDraft] = useState<Map<string, PropertyAccessSelection>>(new Map());
  const [editingMaskProperty, setEditingMaskProperty] = useState<ObjectTypeDataProperty>();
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
        setUsers(grantResult.accounts);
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
  }, [loadBase, message, networkId, objectTypeId, objectTypeRef]);

  const selectedSubject = useMemo<PropertyGrantSubject | null>(
    () => (subjectId ? { id: subjectId, type: subjectType } : null),
    [subjectId, subjectType],
  );

  useEffect(() => {
    if (!selectedSubject || !propertyAvailable) {
      setGrantSnapshot(null);
      setPropertyLoading(false);
      return;
    }

    let cancelled = false;
    setPropertyLoading(true);
    void listPropertyGrantSnapshot(selectedSubject, objectTypeRef)
      .then((snapshot) => {
        if (!cancelled) {
          setGrantSnapshot(snapshot);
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
    };
  }, [message, objectTypeRef, propertyAvailable, selectedSubject]);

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
      const user = directoryUser(id);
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
    if (!subjectId) {
      return [];
    }
    return (
      objectGrants.find((grant) => objectGrantMatchesSubject(grant, subjectId, subjectType))
        ?.effectiveDecisions ?? []
    )
      .filter((decision) => decision.decision === "allow")
      .map((decision) => decision.operation);
  }, [objectGrants, subjectId, subjectType]);
  const baseLevel = basePropertyAccessLevel(subjectOperations);

  const entryMap = useMemo(
    () => new Map((grantSnapshot?.entries ?? []).map((entry) => [entry.propertyName, entry])),
    [grantSnapshot],
  );
  const decisionMap = useMemo(
    () => new Map((grantSnapshot?.decisions ?? []).map((entry) => [entry.name, entry])),
    [grantSnapshot],
  );

  const propertyRows = useMemo<PropertyRow[]>(() => {
    const keyword = propertyKeyword.trim().toLowerCase();
    return (detail?.dataProperties ?? [])
      .map((property) => ({
        ...property,
        ...propertyAccessRowState(property, baseLevel, entryMap, decisionMap, draft),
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
  }, [
    baseLevel,
    decisionMap,
    detail?.dataProperties,
    draft,
    entryMap,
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

  const applyBatch = (next: PropertyAccessSelection) => {
    setDraft((current) =>
      applyPropertySelectionBatch(
        (detail?.dataProperties ?? []).map((property) => property.name),
        selectedProperties.map(String),
        next,
        entryMap,
        current,
      ),
    );
  };

  const invalidMaskedProperties = useMemo(
    () =>
      [...draft]
        .filter(([, level]) => level === "masked")
        .map(([name]) => detail?.dataProperties.find((property) => property.name === name))
        .filter(
          (property): property is ObjectTypeDataProperty =>
            property !== undefined && !isMaskRuleValid(property.type, property.maskRule),
        ),
    [detail?.dataProperties, draft],
  );
  const tooManyChanges = draft.size > MAX_PROPERTY_GRANT_CHANGES;

  const savePropertyChanges = () => {
    if (
      !canManageSelectedPropertySubject ||
      !selectedSubject ||
      !draft.size ||
      invalidMaskedProperties.length ||
      tooManyChanges
    ) {
      return;
    }
    const summary = summarizePropertyGrantChanges(baseLevel, entryMap, draft);
    void modal.confirm({
      cancelText: t("common.cancel"),
      content: (
        <div className={styles.confirmContent}>
          <p>{t("knowledgeNetwork.propertyAuthorizationConfirmSummary", summary)}</p>
          {subjectType === "role" ? (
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
      onOk: async () => {
        setPropertySaving(true);
        try {
          const result = await patchPropertyGrants({
            accessor: selectedSubject,
            changes: [...draft].map(([propertyName, level]) => ({ level, propertyName })),
            objectTypeRef,
            reason: PROPERTY_GRANT_AUDIT_REASON,
          });
          setGrantSnapshot(result);
          setDraft(new Map());
          setSelectedProperties([]);
          void message.success(
            t("knowledgeNetwork.propertyAuthorizationSaveSuccess", { count: result.changed }),
          );
        } catch (error) {
          void message.error(extractRequestErrorMessage(error));
          throw error;
        } finally {
          setPropertySaving(false);
        }
      },
      title: t("knowledgeNetwork.propertyAuthorizationConfirmTitle"),
      width: 520,
    });
  };

  const saveMaskRule = async (nextProperty: ObjectTypeDataProperty) => {
    if (!detail) {
      return;
    }
    const dataProperties = detail.dataProperties.map((property) =>
      property.name === nextProperty.name ? nextProperty : property,
    );
    await updateKnowledgeNetworkObjectType(networkId, objectTypeId, {
      color: detail.color,
      conceptGroupIds: detail.conceptGroupIds,
      dataProperties,
      dataSource: detail.dataSource,
      description: detail.description,
      icon: detail.icon,
      id: detail.id,
      incrementalKey: detail.incrementalKey,
      logicProperties: detail.logicProperties,
      name: detail.name,
      tags: detail.tags,
    });
    setDetail((current) => (current ? { ...current, dataProperties } : current));
    void message.success(t("common.success"));
  };

  const levelTag = (level: PropertyAccessLevel | PropertyAccessSelection) => (
    <Tag className={`${styles.levelTag} ${styles[`level_${level}`]}`}>
      {t(`knowledgeNetwork.propertyAuthorizationLevel.${level}`)}
    </Tag>
  );

  const propertyColumns: ColumnsType<PropertyRow> = [
    {
      dataIndex: "name",
      fixed: "left",
      key: "property",
      render: (_name, row) => (
        <div className={styles.propertyIdentity}>
          <strong>{row.displayName || row.name}</strong>
          <span>{row.name}</span>
        </div>
      ),
      title: t("knowledgeNetwork.propertyAuthorizationColumnProperty"),
      width: 185,
    },
    {
      dataIndex: "type",
      key: "type",
      title: t("knowledgeNetwork.propertyAuthorizationColumnType"),
      width: 85,
    },
    {
      key: "base",
      render: () => levelTag(baseLevel),
      title: t("knowledgeNetwork.propertyAuthorizationBasePermission"),
      width: 105,
    },
    {
      dataIndex: "explicit",
      key: "explicit",
      render: (value: PropertyAccessSelection, row) => (
        <Select
          className={styles.levelSelect}
          onChange={(next) => setPropertySelection(row.name, next)}
          options={LEVELS.map((level) => ({
            label: t(`knowledgeNetwork.propertyAuthorizationLevel.${level}`),
            value: level,
          }))}
          value={value}
        />
      ),
      title: t("knowledgeNetwork.propertyAuthorizationColumnExplicit"),
      width: 125,
    },
    {
      dataIndex: "effective",
      key: "effective",
      render: levelTag,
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
      width: 105,
    },
    {
      dataIndex: "source",
      key: "source",
      render: (value: string) =>
        t(`knowledgeNetwork.propertyAuthorizationSource.${value}`, { defaultValue: value }),
      title: t("knowledgeNetwork.propertyAuthorizationColumnSource"),
      width: 125,
    },
    {
      dataIndex: "maskState",
      key: "mask",
      render: (value: PropertyRow["maskState"], row) => (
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
          {value !== "unsupported" && detail?.operations?.includes("modify") ? (
            <button onClick={() => setEditingMaskProperty(row)} type="button">
              {t("knowledgeNetwork.propertyAuthorizationConfigureMask")}
            </button>
          ) : null}
        </div>
      ),
      title: t("knowledgeNetwork.propertyAuthorizationColumnMaskRule"),
      width: 150,
    },
  ];

  const canGrant = networkAuthorized || isAdminGrantor;
  const canRevoke = networkAuthorized || isAdminRevoker;
  const canEditBaseDraft = baseReady && !baseBusy && canGrant;
  const canManageUserPropertyGrants = networkAuthorized || canWriteUserRowFilters;
  const canManageSelectedPropertySubject =
    subjectType === "user" ? canManageUserPropertyGrants : canUseRoleSubjects;
  const isPlatformAuthzRevoker = isAdminRevoker;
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
    objectGrantMatchesSubject(grant, candidateUserId, candidateSubjectType),
  );
  // `POST /me/object-grants` replaces one professional-rule source slice. The server derives the
  // authority source from the current grantor, so an owner must not submit an administrator's
  // operations (and vice versa) as part of its own replacement set.
  const candidateAuthoritySource = isAdminGrantor ? "admin_authz" : "owner_delegate";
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
      objectGrantMatchesSubject(candidate, accessorId, candidateSubjectType),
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
      return;
    }
    setBaseBusy(true);
    try {
      if (candidateOperations.length) {
        await upsertObjectGrantForObject({
          accessorId: candidateUserId,
          accessorType: candidateSubjectType,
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
    } catch (error) {
      void message.error(
        isDelegatedSelfViewDeny(readErrorDetails(error))
          ? t("systemAdmin.objectGrants.selfViewDenyBlocked")
          : extractRequestErrorMessage(error),
      );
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
    const grantee = grantGranteeLabel(grant, directoryUser(grant.accessorId));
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
          setSourceAccessorId(undefined);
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

  const sourceGrant = objectGrants.find((grant) => grant.accessorId === sourceAccessorId);
  const sourceGrantee = sourceGrant ? resolveGrantSubject(sourceGrant).name : undefined;
  const sourceRows = collapseGrantSources(
    (sourceGrant?.grants ?? []).filter((source) => source.active),
  );

  const resolveGrantCreator = (source: GrantRecord) => {
    const id = grantCreatorUserId(source);
    if (!id) {
      return {
        name: source.createdBy
          ? t(`systemAdmin.objectGrants.authority.${source.authoritySource}`)
          : t("systemAdmin.objectGrants.creatorNotRecorded"),
      };
    }
    if (source.createdByName || source.createdByAccount) {
      return {
        name: source.createdByName || source.createdByAccount,
        sub: source.createdByAccount,
      };
    }
    const user = directoryUser(id);
    if (user) {
      return { name: user.name, sub: user.account };
    }
    return { name: id };
  };

  const allowedOperationsForGrant = (grant: ObjectGrant) =>
    new Set(
      grant.effectiveDecisions?.length
        ? grant.effectiveDecisions
            .filter((decision) => decision.decision === "allow")
            .map((decision) => decision.operation)
        : grant.operations,
    );
  const blockingDependentsForSource = (source: GrantSourceRow) => {
    if (!sourceGrant || source.effect !== "allow") {
      return [];
    }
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

  const handleDeleteSource = (source: GrantSourceRow) => {
    if (!baseReady || !sourceGrant || !canRevoke || isProtectedBaseGrant(sourceGrant)) {
      return;
    }
    const blockingDependents = blockingDependentsForSource(source);
    if (
      !source.active ||
      source.inherited ||
      source.policySource === "role_permission" ||
      !canManageGrantSource({
        allowDelegatedDeny: true,
        currentUserId: runtimeConfig.currentUser.id,
        isPlatformAuthzAdmin: isPlatformAuthzRevoker,
        source,
      }) ||
      isSelfAuthorizeSourceLocked(sourceGrant, source.operation) ||
      !source.grantIds.length ||
      blockingDependents.length
    ) {
      return;
    }
    void modal.confirm({
      cancelText: t("common.cancel"),
      content: t("systemAdmin.objectGrants.deleteSourceConfirm", {
        effect: t(`systemAdmin.objectGrants.effect.${source.effect}`),
        grantId: source.grantIds.join("、"),
        name: sourceGrantee || t("systemAdmin.objectGrants.granteeUnresolved"),
        operation:
          baseOps.find((operation) => operation.key === source.operation)?.label ??
          source.operation,
        source: t(`systemAdmin.objectGrants.source.${source.policySource}`),
      }),
      okButtonProps: { danger: true },
      okText: t("systemAdmin.objectGrants.deleteGrant"),
      onOk: async () => {
        setBaseBusy(true);
        try {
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

  const sourceColumns: ColumnsType<GrantSourceRow> = [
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
      width: 140,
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
      width: 84,
    },
    {
      dataIndex: "policySource",
      key: "source",
      render: (policySource: GrantRecord["policySource"]) =>
        t(`systemAdmin.objectGrants.source.${policySource}`),
      title: t("systemAdmin.objectGrants.grantSource"),
      width: 128,
    },
    {
      dataIndex: "createdBy",
      key: "createdBy",
      render: (_createdBy: string | undefined, source) => {
        const creator = resolveGrantCreator(source);
        return (
          <span className={styles.sourceOperationCell}>
            <strong>{creator.name}</strong>
            {creator.sub ? <small>{creator.sub}</small> : null}
          </span>
        );
      },
      title: t("systemAdmin.objectGrants.actualGrantor"),
      width: 140,
    },
    {
      dataIndex: "grantId",
      ellipsis: true,
      key: "grantId",
      render: (_grantId: string, source) => (
        <div className={styles.sourceGrantIds}>
          <code>{source.grantIds[0]}</code>
          {source.grantIds.length > 1 ? (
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
        const protectedGrant = sourceGrant ? isProtectedBaseGrant(sourceGrant) : true;
        const deleteDisabled =
          !baseReady ||
          baseBusy ||
          !canRevoke ||
          protectedGrant ||
          !source.active ||
          source.inherited ||
          source.policySource === "role_permission" ||
          !canManageGrantSource({
            allowDelegatedDeny: true,
            currentUserId: runtimeConfig.currentUser.id,
            isPlatformAuthzAdmin: isPlatformAuthzRevoker,
            source,
          }) ||
          (sourceGrant ? isSelfAuthorizeSourceLocked(sourceGrant, source.operation) : true) ||
          !source.grantIds.length ||
          blockingDependents.length > 0;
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
                  : source.inherited ||
                      source.policySource === "role_permission" ||
                      source.policySource === "automatic_template"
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
      width: 104,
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
              {account ? <small>{account}</small> : null}
            </span>
          </div>
        );
      },
      title: t("knowledgeNetwork.propertyAuthorizationUser"),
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
            decision?.decision ?? (grant.operations.includes(operation.key) ? "allow" : "unset");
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
            onClick={() => setSourceAccessorId(grant.accessorId)}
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
            <AppButton
              onClick={() => setSourceAccessorId(grant.accessorId)}
              size="small"
              type="link"
            >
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

  const baseComposer = (
    <section className={styles.baseGrantComposer}>
      <header className={styles.baseGrantComposerHead}>
        <strong>{t("systemAdmin.objectGrants.newGrantTitle")}</strong>
      </header>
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
            disabled={!canEditBaseDraft}
            onChange={(value) => {
              setCandidateSubjectType(value as "user" | "role");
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
                  !canEditBaseDraft ||
                  catalogLoading ||
                  candidateOperations.length === baseOps.length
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
                    className={
                      selected ? styles.baseGrantOperationSelected : styles.baseGrantOperation
                    }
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
        <footer className={styles.baseGrantFooter}>
          <div className={styles.baseGrantSubmitSummary}>
            <span aria-hidden className={styles.baseGrantStepIndex}>
              3
            </span>
            <span aria-live="polite">
              {t(
                !candidateUserId
                  ? "systemAdmin.objectGrants.grantNeedsUser"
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
    </section>
  );
  const baseSourceDrawer = (
    <Drawer
      destroyOnHidden
      onClose={() => setSourceAccessorId(undefined)}
      open={Boolean(sourceGrant)}
      rootClassName={styles.baseSourceDrawer}
      title={
        sourceGrant
          ? `${sourceGrantee || sourceGrant.accessorId} / ${t("systemAdmin.objectGrants.grantSource")}`
          : t("systemAdmin.objectGrants.grantSource")
      }
      width="min(760px, 100vw)"
    >
      <div className={styles.sourceDrawerIntro}>
        <InfoCircleOutlined />
        <span>{t("systemAdmin.objectGrants.sourceDrawerDescription")}</span>
      </div>
      <Table<GrantSourceRow>
        className={styles.sourceTable}
        columns={sourceColumns}
        dataSource={sourceRows}
        locale={{ emptyText: t("systemAdmin.objectGrants.sourceEmpty") }}
        pagination={false}
        rowKey={(source) => source.grantIds.join("|")}
        scroll={{ x: 820 }}
        size="small"
        tableLayout="fixed"
      />
    </Drawer>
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
          rowKey="accessorId"
          size="small"
          tableLayout="fixed"
        />
      </section>

      {baseSourceDrawer}
    </div>
  );
  const propertyPanel = (
    <div className={styles.propertyWorkspace}>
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

      <section className={styles.matrixArea}>
        {!selectedSubject ? (
          <div className={styles.subjectEmpty}>
            <SafetyCertificateOutlined />
            <h3>{t("knowledgeNetwork.propertyAuthorizationSelectSubject")}</h3>
            <p>{t("knowledgeNetwork.propertyAuthorizationSelectSubjectDescription")}</p>
          </div>
        ) : (
          <>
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
                    count: detail?.dataProperties.length ?? 0,
                  })}
                </span>
                <strong>{detail?.dataProperties.length ?? 0}</strong>
              </div>
              <div className={styles.summaryStat}>
                <span>
                  {t("knowledgeNetwork.propertyAuthorizationExplicitCount", {
                    count: entryMap.size,
                  })}
                </span>
                <strong>{entryMap.size}</strong>
              </div>
            </div>
            <div className={styles.matrixToolbar}>
              <div className={styles.matrixFilters}>
                <Input
                  allowClear
                  onChange={(event) => setPropertyKeyword(event.target.value)}
                  placeholder={t("knowledgeNetwork.propertyAuthorizationSearchProperty")}
                  prefix={<SearchOutlined />}
                  value={propertyKeyword}
                />
                <Select
                  onChange={setPropertyFilter}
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
              {selectedProperties.length ? (
                <div className={styles.matrixToolbarActions}>
                  <div className={styles.batchBar}>
                    <strong>
                      {t("knowledgeNetwork.propertyAuthorizationSelected", {
                        count: selectedProperties.length,
                      })}
                    </strong>
                    <Select
                      onChange={applyBatch}
                      options={LEVELS.filter((level) => level !== "inherit").map((level) => ({
                        label: t(`knowledgeNetwork.propertyAuthorizationLevel.${level}`),
                        value: level,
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

            {invalidMaskedProperties.length ? (
              <Alert
                className={styles.validationAlert}
                message={t("knowledgeNetwork.propertyAuthorizationMaskedMissing")}
                showIcon
                type="error"
              />
            ) : null}
            {tooManyChanges ? (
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
              columns={propertyColumns}
              dataSource={propertyRows}
              loading={propertyLoading}
              locale={{ emptyText: t("knowledgeNetwork.propertyAuthorizationNoProperty") }}
              pagination={
                propertyRows.length > PROPERTY_PAGE_SIZE
                  ? {
                      defaultPageSize: PROPERTY_PAGE_SIZE,
                      pageSizeOptions: [50, 100, 200],
                      showSizeChanger: true,
                    }
                  : false
              }
              rowKey="name"
              rowSelection={{
                onChange: setSelectedProperties,
                preserveSelectedRowKeys: true,
                selectedRowKeys: selectedProperties,
              }}
              scroll={{ x: 930 }}
              size="middle"
            />
          </>
        )}
      </section>
    </div>
  );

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
  const openManualEditor = (recipient?: RowFilterSubject) => {
    setManualSubject(recipient);
    if (activeTab === "base") {
      const type = recipient?.type ?? "user";
      setCandidateSubjectType(type);
      setCandidateEffect("allow");
      setCandidateUserId(recipient?.id);
      const grant = objectGrants.find((row) => objectGrantMatchesSubject(row, recipient?.id, type));
      setCandidateOperations(
        managedObjectGrantOperations({
          authoritySource: candidateAuthoritySource,
          createdBy: runtimeConfig.currentUser.id,
          effect: "allow",
          grant,
        }),
      );
    } else if (activeTab === "property") {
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
    if (draft.size || rowFilterDirty) {
      void modal.confirm({
        title: t("knowledgeNetwork.rowFilterDiscardTitle"),
        content: t("knowledgeNetwork.rowFilterDiscardDescription"),
        onOk: close,
      });
    } else close();
  };
  const baseManualRows: PermissionListRow[] = objectGrants.flatMap((grant) => {
    const sources = grant.grants?.filter(
      (source) => source.active && source.policySource !== "automatic_template",
    );
    if (grant.grants?.length && !sources?.length) return [];
    const subjectType = grant.accessorType ?? (isRoleGrantSubject(grant) ? "role" : "user");
    const subject = resolveGrantSubject(grant);
    const rules = sources?.length
      ? [
          ...new Map(
            sources.map((source) => [`${source.operation}:${source.effect}`, source]),
          ).values(),
        ].map((source) => (
          <Tag
            key={`${source.operation}:${source.effect}`}
            color={source.effect === "deny" ? "red" : undefined}
          >
            {baseOps.find((op) => op.key === source.operation)?.label ?? source.operation} ·{" "}
            {t(`systemAdmin.objectGrants.effect.${source.effect}`)}
            {source.inherited ? ` · ${t("knowledgeNetwork.dataPermissionInherited")}` : ""}
          </Tag>
        ))
      : [
          ...grant.operations.map((operation) => ({ operation, effect: "allow" })),
          ...(grant.deniedOperations ?? []).map((operation) => ({ operation, effect: "deny" })),
        ].map(({ operation, effect }) => (
          <Tag key={operation + ":" + effect} color={effect === "deny" ? "red" : undefined}>
            {baseOps.find((op) => op.key === operation)?.label ?? operation} ·{" "}
            {t("systemAdmin.objectGrants.effect." + effect)}
          </Tag>
        ));
    return [
      {
        id: `manual:${subjectType}:${grant.accessorId}`,
        subjectType,
        subjectId: grant.accessorId,
        mode: "manual",
        subject: subject.name,
        rule: <Space wrap>{rules}</Space>,
        actions: (
          <Space>
            <AppButton type="link" onClick={() => setSourceAccessorId(grant.accessorId)}>
              {t("common.viewDetails")}
            </AppButton>
            {subjectType !== "public" && (
              <AppButton
                type="link"
                disabled={!canEditBaseDraft || isProtectedBaseGrant(grant)}
                onClick={() => openManualEditor({ type: subjectType, id: grant.accessorId })}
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
  const manualRowEditor = (
    <RowFilterAuthorizationPanel
      allowRoleSubjects={canReadRoleRowFilters}
      allowUserSubjects={canReadUserRowFilters}
      canWriteRole={canWriteRoleRowFilters}
      canWriteUser={canWriteUserRowFilters}
      discardNonce={rowFilterDiscardNonce}
      initialSubjectId={manualSubject?.id}
      initialSubjectType={manualSubject?.type}
      objectTypeRef={objectTypeRef}
      onBeforeSubjectChange={confirmManualDiscard}
      onDirtyChange={setRowFilterDirty}
      onSaved={() => setManualRevision((current) => current + 1)}
      roles={roles}
      users={users}
    />
  );
  if (loading) {
    return (
      <KnowledgeNetworkResourceConfigShell
        loading
        onBack={() => {
          void navigate(returnPath);
        }}
        subtitle={`${networkId} / ${objectTypeId}`}
        title={t("knowledgeNetwork.propertyAuthorizationAction")}
      />
    );
  }
  if (!detail) {
    return <Empty description={t("knowledgeNetwork.propertyAuthorizationLoadFailed")} />;
  }

  return (
    <KnowledgeNetworkResourceConfigShell
      actions={unified ? null : propertySaveActions}
      onBack={() => confirmDiscard(() => void navigate(returnPath))}
      subtitle={`${networkId} / ${detail.id}`}
      title={t("knowledgeNetwork.propertyAuthorizationTitle", { name: detail.name })}
    >
      <div className={styles.page}>
        <AuthorizationRegistryFailureAlert
          error={catalogError}
          onRetry={retryAuthorizationRegistry}
        />
        <Tabs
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
                  {!unified ? propertyPanel : null}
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
          onChange={(key) =>
            confirmDiscard(() => {
              setActiveTab(key as AuthorizationTab);
              setDataPermissionDirty(false);
            })
          }
        />
        {unified && activeTab === "base" && baseLoadError && (
          <Alert
            type="error"
            message={baseLoadError}
            action={<AppButton onClick={() => void loadBase()}>{t("common.retry")}</AppButton>}
          />
        )}
        {unified && (
          <RequireEdition capability={CAPABILITIES.PERM_OBJECT_LEVEL} minEdition="enterprise">
            <DataPermissionPanel
              key={activeTab}
              section={
                activeTab === "base" ? "base" : activeTab === "row-filter" ? "row" : "column"
              }
              objectTypeRef={objectTypeRef}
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
              onEditManual={openManualEditor}
              onAddManual={() => openManualEditor()}
            />
          </RequireEdition>
        )}
      </div>

      {unified && baseSourceDrawer}
      {unified && (
        <Modal
          open={manualEditorOpen}
          title={t("knowledgeNetwork.dataPermissionManualRule")}
          width={activeTab === "base" ? 1000 : 1180}
          centered
          destroyOnHidden
          maskClosable={false}
          onCancel={closeManualEditor}
          footer={activeTab === "property" ? propertySaveActions : null}
        >
          {manualEditorOpen &&
            (activeTab === "base"
              ? baseComposer
              : activeTab === "row-filter"
                ? manualRowEditor
                : propertyPanel)}
        </Modal>
      )}
      <ObjectTypeDataAttributeFormDrawer
        mode="mask-rule"
        onClose={() => setEditingMaskProperty(undefined)}
        onSubmit={saveMaskRule}
        open={Boolean(editingMaskProperty)}
        property={editingMaskProperty}
      />
    </KnowledgeNetworkResourceConfigShell>
  );
}
