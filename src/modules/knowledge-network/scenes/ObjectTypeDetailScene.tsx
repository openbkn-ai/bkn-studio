/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { logicPropertySourceSummary } from "@/modules/knowledge-network/lib/logic-property-source-summary";
import { ArrowRightOutlined } from "@ant-design/icons";
import { Alert, Button, Empty, Input, Segmented, Spin, Table, Tabs, Tag, Tooltip } from "antd";
import type { TableProps } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { useAppServices } from "@/framework/context/use-app-services";
import { getRuntimeConfig } from "@/framework/runtime/config";
import { CAPABILITIES } from "@/framework/entitlement/capabilities";
import { isCommunityBuild } from "@/framework/entitlement/types";
import { useCapability, useEntitlement } from "@/framework/entitlement/use-entitlement";
import { useDebouncedValue } from "@/framework/hooks/use-debounced-value";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { TablePaginationBar } from "@/framework/ui/common/TablePaginationBar";
import modalStyles from "@/modules/knowledge-network/components/network/KnowledgeNetworkFormModal.module.css";
import { formatKnowledgeNetworkObjectTypeIndexStateLabel } from "@/modules/knowledge-network/utils/resource-index-state";
import {
  classifyObjectTypeProxyReadFailure,
  getObjectTypeProxyReadFailureTranslationKeys,
  type ObjectTypeProxyReadFailure,
} from "@/modules/knowledge-network/utils/object-type-proxy-read-error";
import { KnowledgeNetworkResourceConfigShell } from "@/modules/knowledge-network/components/shared/KnowledgeNetworkResourceConfigShell";
import { DefinitionAliases } from "@/modules/knowledge-network/components/definition-declarations/DefinitionAliases";
import { DeprecatedBanner } from "@/modules/knowledge-network/components/definition-declarations/DeprecatedBanner";
import { useDefinitionDeleteRefusal } from "@/modules/knowledge-network/components/definition-declarations/definition-delete-refusal";
import { KnowledgeNetworkResourceDetailActions } from "@/modules/knowledge-network/components/shared/KnowledgeNetworkResourceDetailActions";
import { ResourcePermissionRequestAction } from "@/modules/knowledge-network/components/shared/ResourcePermissionRequestAction";
import { renderResourceIcon } from "@/modules/knowledge-network/components/shared/ResourceIconSelect";
import {
  canRequestResourcePermission,
  canPreviewObjectTypePolicyScope,
  getMissingResourcePermissionOperations,
  hasRequestableObjectTypePolicyScope,
} from "@/modules/knowledge-network/components/shared/resource-permission-request";
import { getPermissionRequestProposalPreview } from "@/modules/account/services/permission-requests.service";
import {
  ObjectTypePropertyTable,
  ObjectTypePropertyTableColumnSettings,
  ObjectTypePropertyDescriptionCell,
} from "@/modules/knowledge-network/components/object-type/ObjectTypePropertyTable";
import { useObjectTypePropertyTableState } from "@/modules/knowledge-network/components/object-type/useObjectTypePropertyTableState";
import { ObjectTypeDetailLogicPropertyTrialPanel } from "@/modules/knowledge-network/components/object-type/detail/ObjectTypeDetailLogicPropertyTrialPanel";
import { ObjectTypeMetricParticipantPanel } from "@/modules/knowledge-network/components/object-type/detail/ObjectTypeMetricParticipantPanel";
import { buildSampleRowKey } from "@/modules/knowledge-network/lib/object-type-instance-identity";
import {
  clearKnowledgeNetworkGraphSelectionFromPath,
  knowledgeNetworkReturnPath,
  knowledgeNetworkReturnState,
} from "@/modules/knowledge-network/lib/knowledge-network-navigation";
import { formatTimestamp } from "@/modules/knowledge-network/services/shared/runtime";
import { buildActionTypeKindSelectOptions } from "@/modules/knowledge-network/constants/action-type-kinds";
import {
  deleteKnowledgeNetworkObjectType,
  getKnowledgeNetwork,
  getKnowledgeNetworkActionType,
  getKnowledgeNetworkObjectTypeDetail,
  getObjectTypeSampleData,
  listKnowledgeNetworkActionTypePage,
  listKnowledgeNetworkRelationTypePage,
  listKnowledgeNetworkValueTypes,
  listObjectMetricsV1,
} from "@/modules/knowledge-network/services/knowledge-network.service";
import type {
  KnowledgeNetworkActionTypeRecord,
  KnowledgeNetworkRelationTypeRecord,
  ObjectTypeDetail,
  ObjectTypeLogicProperty,
  ObjectTypeResourcePreview,
  ValueType,
} from "@/modules/knowledge-network/types/knowledge-network";
import { hasDeclarations } from "@/modules/knowledge-network/utils/property-declarations";
import type { ObjectMetricRecordV1 } from "@/modules/knowledge-network/types/object-metric";
import { hasKnowledgeNetworkRecordOperation } from "@/modules/knowledge-network/utils/record-operations";
import { EventClassFormDrawer } from "@/modules/knowledge-network/components/event-class/EventClassFormDrawer";
import { EventClassTag } from "@/modules/knowledge-network/components/event-class/EventClassTag";
import { EventRecognitionCard } from "@/modules/knowledge-network/components/event-class/EventRecognitionCard";
import { SubjectEventClassesPanel } from "@/modules/knowledge-network/components/event-class/SubjectEventClassesPanel";
import { useEventClassDelete } from "@/modules/knowledge-network/components/event-class/useEventClassDelete";
import { useKnEventTypes } from "@/modules/knowledge-network/hooks/useKnEventTypes";
import { useKnowledgeNetworkCanOperate } from "@/modules/knowledge-network/hooks/useKnowledgeNetworkCanModify";
import {
  useKnVersioned,
  useKnVersionView,
} from "@/modules/knowledge-network/hooks/useKnVersionView";
import { getKnowledgeNetworkObjectType } from "@/modules/knowledge-network/services/object-type.service";
import type { KnEventType } from "@/modules/knowledge-network/types/event-type";

import styles from "./ObjectTypeDetailScene.module.css";

function normalizedSearchText(value: unknown) {
  if (typeof value === "string") {
    return value.toLowerCase();
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return String(value).toLowerCase();
  }

  return "";
}

function getLogicTypeLabel(type: ObjectTypeLogicProperty["type"], t: (key: string) => string) {
  return type === "tool"
    ? t("knowledgeNetwork.objectTypeLogicAttributeTypeTool")
    : t("knowledgeNetwork.objectTypeLogicAttributeTypeCypher");
}

type ObjectTypeDetailTabKey = "overview" | "properties" | "data" | "related";
type ObjectTypeDataSectionKey = "instance" | "logic";
type ObjectTypeRelatedSectionKey = "relations" | "metrics" | "actions" | "events";

const OBJECT_TYPE_DETAIL_TABS: ObjectTypeDetailTabKey[] = [
  "overview",
  "properties",
  "data",
  "related",
];

function parseObjectTypeDetailTab(value: string | null): ObjectTypeDetailTabKey {
  if (value && OBJECT_TYPE_DETAIL_TABS.includes(value as ObjectTypeDetailTabKey)) {
    return value as ObjectTypeDetailTabKey;
  }

  return "overview";
}

function parseObjectTypeDataSection(value: string | null): ObjectTypeDataSectionKey {
  if (value === "logic") {
    return "logic";
  }

  if (value === "trial") {
    return "logic";
  }

  return "instance";
}

function parseObjectTypeRelatedSection(value: string | null): ObjectTypeRelatedSectionKey {
  if (value === "metrics" || value === "actions" || value === "events") {
    return value;
  }

  return "relations";
}

function getActionKindLabel(
  actionKind: KnowledgeNetworkActionTypeRecord["actionKind"],
  t: (key: string) => string,
) {
  const option = buildActionTypeKindSelectOptions(t).find((item) => item.value === actionKind);
  return option?.label ?? actionKind;
}

type RelatedRelationRole = "source" | "target";

type RelatedRelationRow = KnowledgeNetworkRelationTypeRecord & {
  oppositeObjectTypeId: string;
  oppositeObjectTypeName: string;
  role: RelatedRelationRole;
};

const PREVIEW_COLUMN_MIN_WIDTH = 120;
const PREVIEW_COLUMN_MAX_WIDTH = 260;
const PREVIEW_COLUMN_PADDING_WIDTH = 44;

function clampPreviewColumnWidth(width: number) {
  return Math.max(PREVIEW_COLUMN_MIN_WIDTH, Math.min(PREVIEW_COLUMN_MAX_WIDTH, width));
}

function estimatePreviewTextWidth(value: string | number | undefined) {
  const text = String(value ?? "");
  const textWidth = Array.from(text).reduce((width, char) => {
    return width + (char.charCodeAt(0) > 255 ? 16 : 8);
  }, 0);

  return textWidth + PREVIEW_COLUMN_PADDING_WIDTH;
}

function parsePermissionRequestValues(value: string | null) {
  return [
    ...new Set(
      (value ?? "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
}

/** An action an event class uses, with what it does for the class; null when it is not there. */
type EventActionRow = {
  id: string;
  record: KnowledgeNetworkActionTypeRecord | null;
  role: "handling" | "recognition";
};

export function ObjectTypeDetailScene() {
  const entitlement = useEntitlement();
  const policyScopeCapability = useCapability(CAPABILITIES.PERM_OBJECT_LEVEL);
  const objectMetricsAvailable =
    useCapability(CAPABILITIES.OBJECT_METRICS, "professional") === "available";
  const permissionRequestsEnabled = !isCommunityBuild(entitlement);
  const policyScopePreviewsEnabled =
    canPreviewObjectTypePolicyScope(policyScopeCapability) &&
    !getRuntimeConfig().currentUser.isSuperAdmin;
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { message, modal } = useAppServices();
  const { networkId = "", objectTypeId = "" } = useParams<{
    networkId: string;
    objectTypeId: string;
  }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestPermissionTarget = searchParams.get("requestPermission");
  const requestPermissionFromURL = ["1", "2", "3"].includes(requestPermissionTarget ?? "");
  const initialPermissionRequestKind =
    requestPermissionTarget === "2"
      ? "row_filter"
      : requestPermissionTarget === "3"
        ? "property_grants"
        : "grant";
  const initialPermissionRequestOperations = requestPermissionFromURL
    ? parsePermissionRequestValues(searchParams.get("operations"))
    : [];
  const initialPermissionRequestProperties = requestPermissionFromURL
    ? parsePermissionRequestValues(searchParams.get("properties"))
    : [];
  const initialPermissionRequestReason = requestPermissionFromURL
    ? (searchParams.get("reason") ?? "").slice(0, 512)
    : "";
  const activeTab = parseObjectTypeDetailTab(searchParams.get("tab"));
  const selectedLogicPropertyName = searchParams.get("logicProperty");
  const selectedSampleRowKey = searchParams.get("sampleRow");
  const metricInstanceParam = searchParams.get("metricInstance");
  const selectedLogicTrialRowKeys = useMemo(
    () => (selectedSampleRowKey ? [selectedSampleRowKey] : []),
    [selectedSampleRowKey],
  );
  const dataSection =
    activeTab === "data" ? parseObjectTypeDataSection(searchParams.get("section")) : "instance";
  const eventTypes = useKnEventTypes(networkId);
  // This object type is an event class: its data source and properties are the platform's.
  const eventType = eventTypes.byClassId.get(objectTypeId);
  const subjectEventTypes = useMemo(
    () => eventTypes.types.filter((type) => type.subject === objectTypeId),
    [eventTypes.types, objectTypeId],
  );
  const eventClassIds = useMemo(() => new Set(eventTypes.byClassId.keys()), [eventTypes.byClassId]);
  const showEventsSection = eventTypes.available && !eventType;
  // The actions an event class uses act on its subject, not on the class: its recognition action
  // and its handling action.
  const eventActionRoles = useMemo(() => {
    const roles: { id: string; role: "handling" | "recognition" }[] = [];
    if (eventType?.recognition_action_id) {
      roles.push({ id: eventType.recognition_action_id, role: "recognition" });
    }
    const handlingId = eventType?.handling_action?.action_type_id;
    if (handlingId && !roles.some((item) => item.id === handlingId)) {
      roles.push({ id: handlingId, role: "handling" });
    }
    return roles;
  }, [eventType?.handling_action?.action_type_id, eventType?.recognition_action_id]);
  const [eventActions, setEventActions] = useState<EventActionRow[]>([]);
  const versioned = useKnVersioned(networkId);
  const [versionView] = useKnVersionView(networkId);
  const canModifyNetwork = useKnowledgeNetworkCanOperate(networkId, "modify");
  // Only the draft of a versioned network is edited, as on the workspace pages.
  const canEditEvents = canModifyNetwork && (!versioned || versionView === "draft");
  // An event class changes through its event type, so edit and delete wait until the event types
  // are read, and an event class offers them only where event types are written.
  const definitionWritable = !eventTypes.loading && (!eventType || canEditEvents);
  const [eventForm, setEventForm] = useState<{
    eventType?: KnEventType;
    open: boolean;
    subject?: string;
  }>({ open: false });
  const [subjectName, setSubjectName] = useState<string>();
  const deleteEventClass = useEventClassDelete();
  const requestedRelatedSection =
    activeTab === "related"
      ? parseObjectTypeRelatedSection(searchParams.get("relatedSection"))
      : "relations";
  const relatedSection =
    (requestedRelatedSection === "metrics" && !objectMetricsAvailable) ||
    (requestedRelatedSection === "events" && !showEventsSection)
      ? "relations"
      : requestedRelatedSection;
  const [detail, setDetail] = useState<ObjectTypeDetail | null>(null);
  const showDeleteError = useDefinitionDeleteRefusal();
  const [knowledgeNetworkName, setKnowledgeNetworkName] = useState(networkId);
  const [permissionRequestOpen, setPermissionRequestOpen] = useState(false);
  const [policyScopeRequestable, setPolicyScopeRequestable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [propertyType, setPropertyType] = useState<"data" | "logic">("data");
  const [keyword, setKeyword] = useState("");
  const [preview, setPreview] = useState<ObjectTypeResourcePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<ObjectTypeProxyReadFailure | null>(null);
  const [previewReloadToken, setPreviewReloadToken] = useState(0);
  const [previewKeyword, setPreviewKeyword] = useState("");
  const [previewLoadedObjectTypeId, setPreviewLoadedObjectTypeId] = useState<string | null>(null);
  const [relatedRelations, setRelatedRelations] = useState<RelatedRelationRow[]>([]);
  const [relatedRelationsTotalCount, setRelatedRelationsTotalCount] = useState(0);
  const [relatedRelationsLoading, setRelatedRelationsLoading] = useState(false);
  const [relatedRelationsError, setRelatedRelationsError] = useState<string | null>(null);
  const [relatedRelationsLoadedObjectTypeId, setRelatedRelationsLoadedObjectTypeId] = useState<
    string | null
  >(null);
  const [relatedRelationsPage, setRelatedRelationsPage] = useState(1);
  const [relatedRelationsPageSize, setRelatedRelationsPageSize] = useState(10);
  const [relatedMetrics, setRelatedMetrics] = useState<ObjectMetricRecordV1[]>([]);
  const [relatedMetricsTotalCount, setRelatedMetricsTotalCount] = useState(0);
  const [relatedMetricsLoading, setRelatedMetricsLoading] = useState(false);
  const [relatedMetricsError, setRelatedMetricsError] = useState<string | null>(null);
  const [relatedMetricsLoadedObjectTypeId, setRelatedMetricsLoadedObjectTypeId] = useState<
    string | null
  >(null);
  const [relatedMetricsPage, setRelatedMetricsPage] = useState(1);
  const [relatedMetricsPageSize, setRelatedMetricsPageSize] = useState(10);
  const [relatedActions, setRelatedActions] = useState<KnowledgeNetworkActionTypeRecord[]>([]);
  const [relatedActionsTotalCount, setRelatedActionsTotalCount] = useState(0);
  const [relatedActionsLoading, setRelatedActionsLoading] = useState(false);
  const [relatedActionsError, setRelatedActionsError] = useState<string | null>(null);
  const [relatedActionsLoadedObjectTypeId, setRelatedActionsLoadedObjectTypeId] = useState<
    string | null
  >(null);
  const [relatedActionsPage, setRelatedActionsPage] = useState(1);
  const [relatedActionsPageSize, setRelatedActionsPageSize] = useState(10);
  const [dataPage, setDataPage] = useState(1);
  const [dataPageSize, setDataPageSize] = useState(10);
  const [logicPage, setLogicPage] = useState(1);
  const [logicPageSize, setLogicPageSize] = useState(10);
  const [previewPage, setPreviewPage] = useState(1);
  const [previewPageSize, setPreviewPageSize] = useState(10);
  const [relatedKeyword, setRelatedKeyword] = useState("");
  const debouncedRelatedKeyword = useDebouncedValue(relatedKeyword.trim(), 300);
  const relatedRequestKeyword = activeTab === "related" ? debouncedRelatedKeyword : "";
  const relatedRelationsRequestPage = activeTab === "overview" ? 1 : relatedRelationsPage;
  const relatedMetricsRequestPage = activeTab === "overview" ? 1 : relatedMetricsPage;
  const relatedActionsRequestPage = activeTab === "overview" ? 1 : relatedActionsPage;
  const propertyTableState = useObjectTypePropertyTableState();
  const loadedObjectTypeKeyRef = useRef<string | null>(null);
  const listPath = `/knowledge-network/workspace/${networkId}/object-types`;
  const detailPath = `/knowledge-network/workspace/${networkId}/object-types/${objectTypeId}/detail`;
  const returnPath = knowledgeNetworkReturnPath(networkId, location.state, listPath);

  const confirmDelete = () => {
    if (!detail) {
      return;
    }

    if (eventType) {
      // An event class goes with its event type.
      void deleteEventClass(networkId, eventType, { versioned }).then((deleted) => {
        if (deleted) {
          void navigate(clearKnowledgeNetworkGraphSelectionFromPath(returnPath));
        }
      });
      return;
    }

    void modal.confirm({
      cancelText: t("common.cancel"),
      centered: true,
      className: `${modalStyles.businessModal} ${modalStyles.resourceDeleteConfirmModal}`,
      content: t("knowledgeNetwork.objectTypeDeleteDescription", { name: detail.name }),
      okButtonProps: { danger: true, type: "primary" },
      okText: t("common.delete"),
      onOk: async () => {
        try {
          await deleteKnowledgeNetworkObjectType(networkId, objectTypeId);
        } catch (deleteError) {
          showDeleteError(deleteError, [detail]);
          return;
        }
        void message.success(t("common.success"));
        void navigate(clearKnowledgeNetworkGraphSelectionFromPath(returnPath));
      },
      title: t("knowledgeNetwork.objectTypeDeleteTitle"),
      width: 520,
    });
  };

  const openLogicPropertyTrial = useCallback(
    (logicPropertyName: string, sampleRowKey?: string | null) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set("tab", "data");
          next.set("section", "logic");
          next.set("logicProperty", logicPropertyName);
          next.delete("metricId");

          if (sampleRowKey) {
            next.set("sampleRow", sampleRowKey);
          } else {
            next.delete("sampleRow");
          }

          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const openTab = useCallback(
    (tab: ObjectTypeDetailTabKey, params?: Record<string, string>) => {
      if (tab !== "related") {
        setRelatedKeyword("");
        setRelatedRelationsPage(1);
        setRelatedMetricsPage(1);
        setRelatedActionsPage(1);
      }
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);

          if (tab === "overview") {
            next.delete("tab");
            next.delete("section");
            next.delete("relatedSection");
            next.delete("metricId");
            next.delete("logicProperty");
            next.delete("sampleRow");
          } else {
            next.set("tab", tab);
          }

          if (tab !== "data") {
            next.delete("section");
            next.delete("metricId");
            next.delete("logicProperty");
            next.delete("sampleRow");
          }

          if (tab !== "related") {
            next.delete("relatedSection");
          }

          if (params) {
            Object.entries(params).forEach(([key, value]) => {
              if (value) {
                next.set(key, value);
              } else {
                next.delete(key);
              }
            });
          }

          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const openPropertiesTab = useCallback(
    (propertySegment: "data" | "logic" = "data") => {
      setPropertyType(propertySegment);
      openTab("properties");
    },
    [openTab],
  );

  const loadData = useCallback(async () => {
    if (!networkId || !objectTypeId) {
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const [result, network] = await Promise.all([
        getKnowledgeNetworkObjectTypeDetail(networkId, objectTypeId),
        getKnowledgeNetwork(networkId).catch(() => null),
      ]);
      setDetail(result);
      setKnowledgeNetworkName(network?.name || networkId);
    } catch (nextError) {
      setError(extractRequestErrorMessage(nextError));
    } finally {
      setLoading(false);
    }
  }, [networkId, objectTypeId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const eventSubject = eventType?.subject;
  useEffect(() => {
    if (!eventSubject) {
      setSubjectName(undefined);
      return;
    }
    let cancelled = false;
    void getKnowledgeNetworkObjectType(networkId, eventSubject, { skipErrorToast: true })
      .then((record) => {
        if (!cancelled) setSubjectName(record?.name);
      })
      .catch(() => {
        if (!cancelled) setSubjectName(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [eventSubject, networkId]);

  const handleEventClassSaved = () => {
    setEventForm({ open: false });
    eventTypes.reload();
    if (eventType) {
      // The class takes the type's name, so this page shows it again.
      void loadData();
    }
  };

  const missingRequestableOperations = getMissingResourcePermissionOperations(
    "object_type",
    detail?.operations,
  );
  useEffect(() => {
    if (!detail || !policyScopePreviewsEnabled || missingRequestableOperations.length > 0) {
      setPolicyScopeRequestable(false);
      return;
    }
    let active = true;
    void getPermissionRequestProposalPreview(`${networkId}/${detail.id}`)
      .then((preview) => {
        if (active) setPolicyScopeRequestable(hasRequestableObjectTypePolicyScope(preview));
      })
      .catch(() => {
        if (active) setPolicyScopeRequestable(false);
      });
    return () => {
      active = false;
    };
  }, [detail, missingRequestableOperations.length, networkId, policyScopePreviewsEnabled]);

  const canRequestPermission =
    Boolean(detail) &&
    canRequestResourcePermission("object_type", detail?.operations, permissionRequestsEnabled) &&
    (missingRequestableOperations.length > 0 || policyScopeRequestable);

  useEffect(() => {
    if (requestPermissionFromURL && canRequestPermission) {
      setPermissionRequestOpen(true);
    }
  }, [canRequestPermission, requestPermissionFromURL]);

  const handlePermissionRequestOpenChange = useCallback(
    (open: boolean) => {
      setPermissionRequestOpen(open);
      if (!open && requestPermissionFromURL) {
        setSearchParams(
          (current) => {
            const next = new URLSearchParams(current);
            ["requestPermission", "operations", "properties", "reason"].forEach((key) =>
              next.delete(key),
            );
            return next;
          },
          { replace: true },
        );
      }
    },
    [requestPermissionFromURL, setSearchParams],
  );

  const canQueryData = hasKnowledgeNetworkRecordOperation(detail, "query_data");
  const shouldLoadPreview =
    activeTab === "data" &&
    (dataSection === "instance" || dataSection === "logic") &&
    canQueryData &&
    Boolean(detail?.dataSource?.id);
  const shouldLoadRelatedRelations = Boolean(
    networkId &&
    objectTypeId &&
    detail &&
    (activeTab === "overview" || (activeTab === "related" && relatedSection === "relations")),
  );
  const shouldLoadRelatedMetrics = Boolean(
    objectMetricsAvailable &&
    networkId &&
    objectTypeId &&
    detail &&
    (activeTab === "overview" || (activeTab === "related" && relatedSection === "metrics")),
  );
  const shouldLoadRelatedActions = Boolean(
    networkId &&
    objectTypeId &&
    detail &&
    (activeTab === "overview" || (activeTab === "related" && relatedSection === "actions")),
  );

  useEffect(() => {
    if (!shouldLoadPreview || !networkId || !objectTypeId) {
      if (!objectTypeId || !detail?.dataSource?.id) {
        setPreview(null);
        setPreviewError(null);
        setPreviewLoadedObjectTypeId(null);
      }
      setPreviewLoading(false);
      setPreviewKeyword("");
      return;
    }

    if (previewLoadedObjectTypeId === objectTypeId && preview) {
      return;
    }

    if (previewLoadedObjectTypeId && previewLoadedObjectTypeId !== objectTypeId) {
      setPreview(null);
      setPreviewError(null);
      setPreviewLoadedObjectTypeId(null);
      setPreviewKeyword("");
    }

    let cancelled = false;

    const loadPreview = async () => {
      setPreviewLoading(true);
      setPreviewError(null);

      try {
        const result = await getObjectTypeSampleData(networkId, objectTypeId);
        if (!cancelled) {
          setPreview(result);
          setPreviewLoadedObjectTypeId(objectTypeId);
        }
      } catch (nextError) {
        if (!cancelled) {
          setPreview(null);
          setPreviewError(classifyObjectTypeProxyReadFailure(nextError));
          setPreviewLoadedObjectTypeId(null);
        }
      } finally {
        if (!cancelled) {
          setPreviewLoading(false);
        }
      }
    };

    void loadPreview();

    return () => {
      cancelled = true;
    };
  }, [
    detail?.dataSource?.id,
    networkId,
    objectTypeId,
    preview,
    previewLoadedObjectTypeId,
    previewReloadToken,
    shouldLoadPreview,
  ]);

  useEffect(() => {
    const nextObjectTypeKey = `${networkId ?? ""}:${objectTypeId ?? ""}`;

    if (loadedObjectTypeKeyRef.current === null) {
      loadedObjectTypeKeyRef.current = nextObjectTypeKey;
      return;
    }

    if (loadedObjectTypeKeyRef.current === nextObjectTypeKey) {
      return;
    }

    loadedObjectTypeKeyRef.current = nextObjectTypeKey;
    setPreview(null);
    setPreviewError(null);
    setPreviewKeyword("");
    setPreviewLoadedObjectTypeId(null);
    setPreviewPage(1);
    setRelatedRelations([]);
    setRelatedRelationsTotalCount(0);
    setRelatedRelationsError(null);
    setRelatedRelationsLoadedObjectTypeId(null);
    setRelatedRelationsPage(1);
    setRelatedMetrics([]);
    setRelatedMetricsTotalCount(0);
    setRelatedMetricsError(null);
    setRelatedMetricsLoadedObjectTypeId(null);
    setRelatedMetricsPage(1);
    setRelatedActions([]);
    setRelatedActionsTotalCount(0);
    setRelatedActionsError(null);
    setRelatedActionsLoadedObjectTypeId(null);
    setRelatedActionsPage(1);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("tab");
        next.delete("section");
        next.delete("relatedSection");
        next.delete("metricId");
        next.delete("logicProperty");
        next.delete("sampleRow");
        next.delete("metricInstance");
        return next;
      },
      { replace: true },
    );
  }, [networkId, objectTypeId, setSearchParams]);

  useEffect(() => {
    if (!shouldLoadRelatedMetrics || !networkId || !objectTypeId) {
      setRelatedMetricsLoading(false);
      return;
    }

    let cancelled = false;
    setRelatedMetricsLoading(true);
    setRelatedMetricsError(null);

    void listObjectMetricsV1(networkId, {
      keyword: relatedRequestKeyword || undefined,
      limit: relatedMetricsPageSize,
      offset: (relatedMetricsRequestPage - 1) * relatedMetricsPageSize,
      ownerObjectTypeId: objectTypeId,
    })
      .then((result) => {
        if (!cancelled) {
          setRelatedMetrics(result.entries);
          setRelatedMetricsTotalCount(result.total_count);
          setRelatedMetricsLoadedObjectTypeId(objectTypeId);
        }
      })
      .catch((nextError) => {
        if (!cancelled) {
          setRelatedMetrics([]);
          setRelatedMetricsTotalCount(0);
          setRelatedMetricsError(extractRequestErrorMessage(nextError));
          setRelatedMetricsLoadedObjectTypeId(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRelatedMetricsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    networkId,
    objectTypeId,
    relatedMetricsRequestPage,
    relatedMetricsPageSize,
    relatedRequestKeyword,
    shouldLoadRelatedMetrics,
  ]);

  useEffect(() => {
    if (!networkId || !eventActionRoles.length) {
      setEventActions([]);
      return;
    }
    let cancelled = false;
    void Promise.all(
      eventActionRoles.map(({ id, role }) =>
        getKnowledgeNetworkActionType(networkId, id, { skipErrorToast: true })
          .catch(() => null)
          .then((record): EventActionRow => ({ id, record: record ?? null, role })),
      ),
    ).then((rows) => {
      if (!cancelled) setEventActions(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [eventActionRoles, networkId]);

  useEffect(() => {
    if (!shouldLoadRelatedActions || !networkId || !objectTypeId) {
      setRelatedActionsLoading(false);
      return;
    }

    let cancelled = false;
    setRelatedActionsLoading(true);
    setRelatedActionsError(null);

    void listKnowledgeNetworkActionTypePage(networkId, {
      direction: "desc",
      limit: relatedActionsPageSize,
      namePattern: relatedRequestKeyword,
      objectTypeId,
      offset: (relatedActionsRequestPage - 1) * relatedActionsPageSize,
      sort: "update_time",
    })
      .then((result) => {
        if (!cancelled) {
          setRelatedActions(result.entries);
          setRelatedActionsTotalCount(result.totalCount);
          setRelatedActionsLoadedObjectTypeId(objectTypeId);
        }
      })
      .catch((nextError) => {
        if (!cancelled) {
          setRelatedActions([]);
          setRelatedActionsTotalCount(0);
          setRelatedActionsError(extractRequestErrorMessage(nextError));
          setRelatedActionsLoadedObjectTypeId(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRelatedActionsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    networkId,
    objectTypeId,
    relatedActionsRequestPage,
    relatedActionsPageSize,
    relatedRequestKeyword,
    shouldLoadRelatedActions,
  ]);

  useEffect(() => {
    if (!shouldLoadRelatedRelations || !networkId || !objectTypeId) {
      setRelatedRelationsLoading(false);
      return;
    }

    let cancelled = false;
    setRelatedRelationsLoading(true);
    setRelatedRelationsError(null);

    void listKnowledgeNetworkRelationTypePage(networkId, {
      boundObjectTypeId: objectTypeId,
      direction: "desc",
      limit: relatedRelationsPageSize,
      namePattern: relatedRequestKeyword,
      offset: (relatedRelationsRequestPage - 1) * relatedRelationsPageSize,
      sort: "update_time",
    })
      .then((result) => {
        if (cancelled) {
          return;
        }

        const rows = result.entries.flatMap<RelatedRelationRow>((item) => {
          if (item.sourceObjectTypeId === objectTypeId) {
            return [
              {
                ...item,
                oppositeObjectTypeId: item.targetObjectTypeId,
                oppositeObjectTypeName: item.targetObjectTypeName,
                role: "source" as const,
              },
            ];
          }

          if (item.targetObjectTypeId === objectTypeId) {
            return [
              {
                ...item,
                oppositeObjectTypeId: item.sourceObjectTypeId,
                oppositeObjectTypeName: item.sourceObjectTypeName,
                role: "target" as const,
              },
            ];
          }

          return [];
        });

        setRelatedRelations(rows);
        setRelatedRelationsTotalCount(result.totalCount);
        setRelatedRelationsLoadedObjectTypeId(objectTypeId);
      })
      .catch((nextError) => {
        if (!cancelled) {
          setRelatedRelations([]);
          setRelatedRelationsTotalCount(0);
          setRelatedRelationsError(extractRequestErrorMessage(nextError));
          setRelatedRelationsLoadedObjectTypeId(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRelatedRelationsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    networkId,
    objectTypeId,
    relatedRelationsRequestPage,
    relatedRelationsPageSize,
    relatedRequestKeyword,
    shouldLoadRelatedRelations,
  ]);

  const declarationsShown = useMemo(
    () => detail?.dataProperties.some((item) => hasDeclarations(item.declarations)) ?? false,
    [detail],
  );
  const referencesValueTypes = useMemo(
    () => detail?.dataProperties.some((item) => item.declarations?.constraints?.valueType) ?? false,
    [detail],
  );
  const [valueTypes, setValueTypes] = useState<ValueType[]>([]);

  // Read only for an object type whose properties name value types; without them a property
  // shows the value type by its ID.
  useEffect(() => {
    if (!referencesValueTypes) {
      return;
    }
    let current = true;
    listKnowledgeNetworkValueTypes(networkId)
      .then((list) => {
        if (current) setValueTypes(list);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [networkId, referencesValueTypes]);

  const filteredDataProperties = useMemo(() => {
    const normalized = keyword.trim().toLowerCase();
    const items = detail?.dataProperties ?? [];

    if (!normalized) {
      return items;
    }

    return items.filter(
      (item) =>
        normalizedSearchText(item.name).includes(normalized) ||
        normalizedSearchText(item.displayName).includes(normalized),
    );
  }, [detail?.dataProperties, keyword]);

  const filteredLogicProperties = useMemo(() => {
    const normalized = keyword.trim().toLowerCase();
    const items = detail?.logicProperties ?? [];

    if (!normalized) {
      return items;
    }

    return items.filter(
      (item) =>
        normalizedSearchText(item.name).includes(normalized) ||
        normalizedSearchText(item.displayName).includes(normalized),
    );
  }, [detail?.logicProperties, keyword]);

  const filteredPreviewRows = useMemo(() => {
    const rows = preview?.rows ?? [];
    const normalized = previewKeyword.trim().toLowerCase();

    if (!normalized) {
      return rows;
    }

    return rows.filter((row) =>
      Object.values(row).some((value) =>
        String(value ?? "")
          .toLowerCase()
          .includes(normalized),
      ),
    );
  }, [preview?.rows, previewKeyword]);

  const pagedDataProperties = useMemo(() => {
    const start = (dataPage - 1) * dataPageSize;
    return filteredDataProperties.slice(start, start + dataPageSize);
  }, [dataPage, dataPageSize, filteredDataProperties]);

  const pagedLogicProperties = useMemo(() => {
    const start = (logicPage - 1) * logicPageSize;
    return filteredLogicProperties.slice(start, start + logicPageSize);
  }, [filteredLogicProperties, logicPage, logicPageSize]);

  const pagedPreviewRows = useMemo(() => {
    const start = (previewPage - 1) * previewPageSize;
    return filteredPreviewRows.slice(start, start + previewPageSize);
  }, [filteredPreviewRows, previewPage, previewPageSize]);

  const pagedRelatedRelations = relatedRelations;
  const pagedRelatedMetrics = relatedMetrics;
  const pagedRelatedActions = relatedActions;

  const propertyTableVisibleColumnKeys = useMemo(
    () => ["index", ...propertyTableState.tableColumns.map((column) => column.key)],
    [propertyTableState.tableColumns],
  );

  const previewColumns: TableProps<Record<string, string | number>>["columns"] = useMemo(
    () =>
      (preview?.columns ?? []).map((column) => {
        const width = clampPreviewColumnWidth(
          Math.max(
            estimatePreviewTextWidth(column.title),
            estimatePreviewTextWidth(column.dataIndex),
            ...pagedPreviewRows.map((row) => estimatePreviewTextWidth(row[column.dataIndex])),
          ),
        );

        return {
          dataIndex: column.dataIndex,
          ellipsis: true,
          key: column.dataIndex,
          render: (value: string | number) => {
            const displayValue = value === "" || value == null ? "--" : String(value);

            return (
              <span className={styles.previewCellText} title={displayValue}>
                {displayValue}
              </span>
            );
          },
          title: (
            <span className={styles.previewHeaderText} title={column.title || column.dataIndex}>
              {column.title || column.dataIndex}
            </span>
          ),
          width,
        };
      }),
    [pagedPreviewRows, preview?.columns],
  );

  const previewTableScrollX = useMemo(
    () =>
      previewColumns.reduce((total, column) => {
        const width = typeof column.width === "number" ? column.width : PREVIEW_COLUMN_MIN_WIDTH;
        return total + width;
      }, 0),
    [previewColumns],
  );

  const logicColumns: TableProps<ObjectTypeLogicProperty>["columns"] = useMemo(
    () => [
      {
        dataIndex: "name",
        ellipsis: true,
        key: "name",
        title: t("common.name"),
        width: 220,
      },
      {
        dataIndex: "displayName",
        ellipsis: true,
        key: "displayName",
        title: t("knowledgeNetwork.objectTypePropertyDisplayName"),
        render: (value: string) => value || "--",
        width: 220,
      },
      {
        dataIndex: "dataSource",
        key: "bindResource",
        render: (_value, record) => {
          if (!record.dataSource) {
            return "--";
          }

          const source = logicPropertySourceSummary(record.dataSource);
          return (
            <div className={styles.bindResourceCell}>
              <div className={styles.dataResource}>
                <span className={styles.resourceIconOperator}>{source.badge}</span>
                <span className={styles.resourceName} title={source.title}>
                  {source.text}
                </span>
              </div>
            </div>
          );
        },
        title: t("knowledgeNetwork.objectTypeBoundResource"),
        width: 320,
      },
      {
        dataIndex: "type",
        key: "type",
        render: (value: ObjectTypeLogicProperty["type"]) => getLogicTypeLabel(value, t),
        title: t("knowledgeNetwork.objectTypePropertyType"),
        width: 120,
      },
      {
        dataIndex: "comment",
        key: "comment",
        title: t("knowledgeNetwork.objectTypePropertyDescription"),
        render: (value?: string) => <ObjectTypePropertyDescriptionCell value={value} />,
        width: 240,
      },
      {
        key: "actions",
        render: (_value, record) => (
          <button
            className={styles.tableLink}
            onClick={() => {
              openLogicPropertyTrial(record.name);
            }}
            type="button"
          >
            {t("knowledgeNetwork.objectTypeDetailTrialAction")}
          </button>
        ),
        title: t("common.actions"),
        width: 100,
      },
    ],
    [openLogicPropertyTrial, t],
  );

  const relatedRelationColumns: TableProps<RelatedRelationRow>["columns"] = [
    {
      dataIndex: "name",
      key: "name",
      title: t("knowledgeNetwork.objectTypeRelatedRelationName"),
      width: 260,
      render: (value: string, record) => (
        <button
          className={styles.tableLink}
          onClick={() => {
            void navigate(
              `/knowledge-network/workspace/${networkId}/relation-types/${record.id}/detail`,
              {
                state: {
                  knowledgeNetworkReturnTo: detailPath,
                },
              },
            );
          }}
          title={value}
          type="button"
        >
          {value || "--"}
        </button>
      ),
    },
    {
      dataIndex: "role",
      key: "role",
      title: t("knowledgeNetwork.objectTypeRelatedRelationRole"),
      width: 120,
      render: (value: RelatedRelationRole) =>
        value === "source"
          ? t("knowledgeNetwork.objectTypeRelatedRelationRoleSource")
          : t("knowledgeNetwork.objectTypeRelatedRelationRoleTarget"),
    },
    {
      dataIndex: "oppositeObjectTypeName",
      key: "oppositeObjectTypeName",
      title: t("knowledgeNetwork.objectTypeRelatedRelationOppositeObject"),
      width: 220,
      render: (value: string, record) =>
        record.oppositeObjectTypeId ? (
          <button
            className={styles.tableLink}
            onClick={() => {
              void navigate(
                `/knowledge-network/workspace/${networkId}/object-types/${record.oppositeObjectTypeId}/detail`,
                {
                  state: {
                    knowledgeNetworkReturnTo: detailPath,
                  },
                },
              );
            }}
            title={value || record.oppositeObjectTypeId}
            type="button"
          >
            {value || record.oppositeObjectTypeId}
          </button>
        ) : (
          value || "--"
        ),
    },
    {
      dataIndex: "mappingMode",
      key: "mappingMode",
      title: t("knowledgeNetwork.relationTypeMappingMode"),
      width: 140,
      render: (value: KnowledgeNetworkRelationTypeRecord["mappingMode"]) =>
        value === "direct"
          ? t("knowledgeNetwork.relationTypeDirectMapping")
          : t("knowledgeNetwork.relationTypeResourceMapping"),
    },
    {
      dataIndex: "updateTime",
      key: "updateTime",
      title: t("common.updateTime"),
      width: 180,
      render: (value: string) => value || "--",
    },
  ];

  if (loading) {
    return (
      <KnowledgeNetworkResourceConfigShell
        loading
        onBack={() => {
          void navigate(returnPath);
        }}
        subtitle={t("knowledgeNetwork.objectTypeDetailDescription")}
        title={t("knowledgeNetwork.objectTypeDetailTitle")}
      />
    );
  }

  if (error || !detail) {
    return <Alert message={error ?? t("common.notFound")} showIcon type="error" />;
  }

  const boundDataView = detail.dataSource;
  const dataPropertyCount = detail.dataProperties.length;
  const logicPropertyCount = detail.logicProperties.length;
  const objectTypePrimaryKeys = detail.primaryKeys;
  const objectTypeDisplayKey = detail.displayKey;
  // An object type bound to a table of events: what it declares makes it an event class.
  const declaresEventTime = detail.dataProperties.some(
    (property) => property.declarations?.semantic === "event_time",
  );
  const handleTabChange = (nextTab: string) => {
    openTab(nextTab as ObjectTypeDetailTabKey);
  };

  const renderOverviewStatValue = (options: {
    error: string | null;
    loaded: boolean;
    loading: boolean;
    value: number;
  }) => {
    if (options.loaded) {
      return options.value;
    }

    if (options.error) {
      return (
        <Tooltip title={options.error}>
          <span className={styles.quickStatError}>
            {t("knowledgeNetwork.objectTypeDetailQuickStatsLoadFailed")}
          </span>
        </Tooltip>
      );
    }

    return <Spin size="small" />;
  };

  const overviewPanel = (
    <div
      className={
        eventType
          ? `${styles.tabPanelOverview} ${styles.eventClassOverview}`
          : styles.tabPanelOverview
      }
    >
      <div className={styles.overviewHero}>
        <section className={styles.overviewIdentity}>
          <div className={styles.summaryHead}>
            <span className={styles.objectIconSquare} style={{ backgroundColor: detail.color }}>
              {renderResourceIcon(detail.icon)}
            </span>
            <div className={styles.overviewIdentityMain}>
              <h3 className={styles.overviewSectionTitle}>
                {t("knowledgeNetwork.objectTypeDetailOverviewIdentityTitle")}
              </h3>
            </div>
            {eventType ? (
              <EventClassTag />
            ) : declaresEventTime ? (
              <EventClassTag managed={false} />
            ) : null}
          </div>
          <div className={styles.overviewMetaSections}>
            <dl className={styles.overviewMetaList}>
              <div className={`${styles.overviewMetaItem} ${styles.overviewMetaItemWide}`}>
                <dt>{t("knowledgeNetwork.descriptionField")}</dt>
                <dd className={styles.overviewDescriptionValue}>
                  {detail.description || t("knowledgeNetwork.noDescription")}
                </dd>
              </div>
              <div className={`${styles.overviewMetaItem} ${styles.overviewMetaItemWide}`}>
                <dt>{t("knowledgeNetwork.tags")}</dt>
                <dd>
                  {detail.tags.length > 0 ? (
                    <div className={styles.tagRow}>
                      {detail.tags.map((tag) => (
                        <Tag key={tag}>{tag}</Tag>
                      ))}
                    </div>
                  ) : (
                    <span className={styles.placeholder}>{t("knowledgeNetwork.noTags")}</span>
                  )}
                </dd>
              </div>
              <div className={`${styles.overviewMetaItem} ${styles.overviewMetaItemWide}`}>
                <dt>{t("knowledgeNetwork.definitionDeclarations.aliases")}</dt>
                <dd>
                  <DefinitionAliases
                    aliases={detail.declarations?.aliases}
                    emptyClassName={styles.placeholder}
                    rowClassName={styles.tagRow}
                  />
                </dd>
              </div>
            </dl>
            <dl className={styles.overviewMetaList}>
              <div className={styles.overviewMetaItem}>
                <dt>{t("common.id")}</dt>
                <dd>{detail.id}</dd>
              </div>
              <div className={styles.overviewMetaItem}>
                <dt>{t("knowledgeNetwork.objectTypeConceptGroups")}</dt>
                <dd>
                  {detail.conceptGroupIds.length > 0 ? (
                    <div className={styles.tagRow}>
                      {detail.conceptGroupIds.map((conceptGroupId, index) => (
                        <button
                          className={styles.conceptGroupLink}
                          key={conceptGroupId}
                          onClick={() => {
                            void navigate(
                              `/knowledge-network/workspace/${networkId}/concept-groups/${conceptGroupId}/detail`,
                              {
                                state: {
                                  knowledgeNetworkReturnTo: detailPath,
                                },
                              },
                            );
                          }}
                          type="button"
                        >
                          {detail.conceptGroupNames[index] || conceptGroupId}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className={styles.placeholder}>
                      {t("knowledgeNetwork.objectTypeNoConceptGroups")}
                    </span>
                  )}
                </dd>
              </div>
            </dl>
            <dl className={`${styles.overviewMetaList} ${styles.overviewMetaListAudit}`}>
              <div className={`${styles.overviewMetaItem} ${styles.overviewMetaItemAudit}`}>
                <dt>{t("knowledgeNetwork.modifier")}</dt>
                <dd>{detail.updaterName || "--"}</dd>
              </div>
              <div className={`${styles.overviewMetaItem} ${styles.overviewMetaItemAudit}`}>
                <dt>{t("common.updateTime")}</dt>
                <dd>{detail.updateTime || "--"}</dd>
              </div>
            </dl>
          </div>
        </section>

        <section className={styles.summaryDataSource}>
          <div className={styles.overviewCardHeader}>
            <h3 className={styles.overviewSectionTitle}>
              {t("knowledgeNetwork.objectTypeDataSource")}
            </h3>
            {boundDataView ? (
              <button
                className={styles.cardHeaderLink}
                onClick={() => {
                  void navigate(`/data-catalog/resource/${boundDataView.id}`);
                }}
                type="button"
              >
                {t("knowledgeNetwork.objectTypeViewDataResource")}
                <ArrowRightOutlined />
              </button>
            ) : null}
          </div>
          {boundDataView ? (
            <div className={styles.dataViewFields}>
              <div className={styles.dataViewField}>
                <span className={styles.dataViewLabel}>
                  {t("knowledgeNetwork.objectTypeResourceName")}
                </span>
                <span className={styles.dataViewValue}>{boundDataView.name || "--"}</span>
              </div>
              <div className={styles.dataViewField}>
                <span className={styles.dataViewLabel}>
                  {t("knowledgeNetwork.objectTypeResourceId")}
                </span>
                <span className={styles.dataViewCode}>{boundDataView.id || "--"}</span>
              </div>
              <div className={styles.dataViewField}>
                <span className={styles.dataViewLabel}>
                  {t("knowledgeNetwork.objectTypeResourceIndexState")}
                </span>
                <span className={styles.dataViewStatus}>
                  {formatKnowledgeNetworkObjectTypeIndexStateLabel(
                    detail.indexStatus ?? detail.hasIndex,
                    t,
                  )}
                </span>
              </div>
            </div>
          ) : (
            <span className={styles.placeholder}>
              {t("knowledgeNetwork.objectTypeDataSourceEmpty")}
            </span>
          )}
        </section>
      </div>

      {eventType ? (
        <EventRecognitionCard
          canModify={canEditEvents}
          canQueryData={hasKnowledgeNetworkRecordOperation(detail, "query_data")}
          eventType={eventType}
          networkId={networkId}
          onOpenExecutions={(actionTypeId) => {
            void navigate(
              `/knowledge-network/workspace/${networkId}/action-types/${encodeURIComponent(actionTypeId)}/execution?tab=tasks`,
              { state: knowledgeNetworkReturnState(`${location.pathname}${location.search}`) },
            );
          }}
          onOpenSubject={(subjectId) => {
            void navigate(
              `/knowledge-network/workspace/${networkId}/object-types/${subjectId}/detail`,
              { state: { knowledgeNetworkReturnTo: detailPath } },
            );
          }}
          onShowEvents={() => openTab("data")}
          subjectName={subjectName}
        />
      ) : null}

      <section className={styles.overviewStatsSection}>
        <h3 className={styles.overviewSectionTitle}>
          {t("knowledgeNetwork.objectTypeDetailQuickStatsTitle")}
        </h3>
        <div className={styles.quickStatsGrid}>
          <button
            className={styles.quickStatButton}
            onClick={() => {
              openPropertiesTab("data");
            }}
            type="button"
          >
            <span className={styles.quickStatHeader}>
              <span className={styles.quickStatLabel}>
                {t("knowledgeNetwork.objectTypeDataProperty")}
              </span>
              <ArrowRightOutlined className={styles.quickStatArrow} />
            </span>
            <span className={styles.quickStatValue}>{dataPropertyCount}</span>
          </button>
          <button
            className={styles.quickStatButton}
            onClick={() => {
              openPropertiesTab("logic");
            }}
            type="button"
          >
            <span className={styles.quickStatHeader}>
              <span className={styles.quickStatLabel}>
                {t("knowledgeNetwork.objectTypeLogicProperty")}
              </span>
              <ArrowRightOutlined className={styles.quickStatArrow} />
            </span>
            <span className={styles.quickStatValue}>{logicPropertyCount}</span>
          </button>
          {objectMetricsAvailable ? (
            <button
              className={styles.quickStatButton}
              onClick={() => {
                openTab("related", { relatedSection: "metrics" });
              }}
              type="button"
            >
              <span className={styles.quickStatHeader}>
                <span className={styles.quickStatLabel}>
                  {t("knowledgeNetwork.objectTypeDetailRelatedSectionMetrics")}
                </span>
                <ArrowRightOutlined className={styles.quickStatArrow} />
              </span>
              <span className={styles.quickStatValue}>
                {renderOverviewStatValue({
                  error: relatedMetricsError,
                  loaded: relatedMetricsLoadedObjectTypeId === objectTypeId,
                  loading: relatedMetricsLoading,
                  value: relatedMetricsTotalCount,
                })}
              </span>
            </button>
          ) : null}
          <button
            className={styles.quickStatButton}
            disabled={
              relatedActionsLoadedObjectTypeId === objectTypeId &&
              !relatedActionsLoading &&
              relatedActionsTotalCount + eventActionRoles.length === 0
            }
            onClick={() => {
              openTab("related", { relatedSection: "actions" });
            }}
            type="button"
          >
            <span className={styles.quickStatHeader}>
              <span className={styles.quickStatLabel}>
                {t("knowledgeNetwork.objectTypeDetailRelatedSectionActions")}
              </span>
              <ArrowRightOutlined className={styles.quickStatArrow} />
            </span>
            <span className={styles.quickStatValue}>
              {renderOverviewStatValue({
                error: relatedActionsError,
                loaded: relatedActionsLoadedObjectTypeId === objectTypeId,
                loading: relatedActionsLoading,
                value: relatedActionsTotalCount + eventActionRoles.length,
              })}
            </span>
          </button>
          <button
            className={styles.quickStatButton}
            onClick={() => {
              openTab("related", { relatedSection: "relations" });
            }}
            type="button"
          >
            <span className={styles.quickStatHeader}>
              <span className={styles.quickStatLabel}>
                {t("knowledgeNetwork.objectTypeDetailRelatedSectionRelations")}
              </span>
              <ArrowRightOutlined className={styles.quickStatArrow} />
            </span>
            <span className={styles.quickStatValue}>
              {renderOverviewStatValue({
                error: relatedRelationsError,
                loaded: relatedRelationsLoadedObjectTypeId === objectTypeId,
                loading: relatedRelationsLoading,
                value: relatedRelationsTotalCount,
              })}
            </span>
          </button>
          {showEventsSection ? (
            <button
              className={styles.quickStatButton}
              onClick={() => {
                openTab("related", { relatedSection: "events" });
              }}
              type="button"
            >
              <span className={styles.quickStatHeader}>
                <span className={styles.quickStatLabel}>
                  {t("knowledgeNetwork.eventClasses.subject.section")}
                </span>
                <ArrowRightOutlined className={styles.quickStatArrow} />
              </span>
              <span className={styles.quickStatValue}>{subjectEventTypes.length}</span>
            </button>
          ) : null}
        </div>
      </section>
    </div>
  );

  const relatedMetricColumns: TableProps<ObjectMetricRecordV1>["columns"] = [
    {
      dataIndex: ["definition", "name"],
      key: "name",
      title: t("common.name"),
      width: 260,
      render: (value: string, record) => (
        <button
          className={styles.tableLink}
          onClick={() => {
            void navigate(
              `/knowledge-network/workspace/${networkId}/metrics/${record.definition.id}/detail`,
              {
                state: {
                  knowledgeNetworkReturnTo: detailPath,
                },
              },
            );
          }}
          title={value}
          type="button"
        >
          {value || "--"}
        </button>
      ),
    },
    {
      dataIndex: "update_time",
      key: "updateTime",
      title: t("common.updateTime"),
      width: 180,
      render: (value: number) => formatTimestamp(value),
    },
    {
      key: "actions",
      title: t("common.actions"),
      width: 100,
      render: (_value, record) => (
        <div className={styles.rowActions}>
          <button
            className={styles.tableLink}
            onClick={() => {
              void navigate(
                `/knowledge-network/workspace/${networkId}/metrics/${record.definition.id}/detail`,
                {
                  state: {
                    knowledgeNetworkReturnTo: detailPath,
                  },
                },
              );
            }}
            type="button"
          >
            {t("knowledgeNetwork.objectTypeDetailViewDetail")}
          </button>
        </div>
      ),
    },
  ];

  const openActionType = (actionTypeId: string) => {
    void navigate(`/knowledge-network/workspace/${networkId}/action-types/${actionTypeId}/detail`, {
      state: { knowledgeNetworkReturnTo: detailPath },
    });
  };
  const eventActionColumns: TableProps<EventActionRow>["columns"] = [
    {
      key: "name",
      title: t("common.name"),
      width: 260,
      render: (_value, row) =>
        row.record ? (
          <button
            className={styles.tableLink}
            onClick={() => openActionType(row.id)}
            title={row.record.name}
            type="button"
          >
            {row.record.name || row.id}
          </button>
        ) : (
          <>
            <code>{row.id}</code>{" "}
            <Tag color="error">{t("knowledgeNetwork.objectTypeDetailEventActionMissing")}</Tag>
          </>
        ),
    },
    {
      key: "role",
      title: t("knowledgeNetwork.objectTypeDetailEventActionRole"),
      width: 140,
      render: (_value, row) => (
        <Tag color={row.role === "recognition" ? "blue" : "green"}>
          {t(`knowledgeNetwork.objectTypeDetailEventActionRoles.${row.role}`)}
        </Tag>
      ),
    },
    {
      key: "subject",
      title: t("knowledgeNetwork.objectTypeDetailEventActionObject"),
      width: 180,
      render: (_value, row) => row.record?.objectTypeName || row.record?.objectTypeId || "--",
    },
    {
      key: "actions",
      title: t("common.actions"),
      width: 120,
      render: (_value, row) =>
        row.record ? (
          <button className={styles.tableLink} onClick={() => openActionType(row.id)} type="button">
            {t("knowledgeNetwork.objectTypeDetailViewDetail")}
          </button>
        ) : null,
    },
  ];
  const relatedActionColumns: TableProps<KnowledgeNetworkActionTypeRecord>["columns"] = [
    {
      dataIndex: "name",
      key: "name",
      title: t("common.name"),
      width: 260,
      render: (value: string, record) => (
        <button
          className={styles.tableLink}
          onClick={() => {
            void navigate(
              `/knowledge-network/workspace/${networkId}/action-types/${record.id}/detail`,
              {
                state: {
                  knowledgeNetworkReturnTo: detailPath,
                },
              },
            );
          }}
          title={value}
          type="button"
        >
          {value || "--"}
        </button>
      ),
    },
    {
      dataIndex: "actionKind",
      key: "actionKind",
      title: t("knowledgeNetwork.actionTypeKind"),
      width: 140,
      render: (value: KnowledgeNetworkActionTypeRecord["actionKind"]) =>
        getActionKindLabel(value, t),
    },
    {
      dataIndex: "updateTime",
      key: "updateTime",
      title: t("common.updateTime"),
      width: 180,
      render: (value: string) => value || "--",
    },
    {
      key: "actions",
      title: t("common.actions"),
      width: 120,
      render: (_value, record) => (
        <button
          className={styles.tableLink}
          onClick={() => {
            void navigate(
              `/knowledge-network/workspace/${networkId}/action-types/${record.id}/detail`,
              {
                state: {
                  knowledgeNetworkReturnTo: detailPath,
                },
              },
            );
          }}
          type="button"
        >
          {t("knowledgeNetwork.objectTypeDetailViewDetail")}
        </button>
      ),
    },
  ];

  const propertiesPanel = (
    <div className={styles.tabPanel}>
      <div className={styles.subSectionHeader}>
        <div className={styles.subSectionToolbarRow}>
          <Segmented
            onChange={(value) => {
              setPropertyType(value as "data" | "logic");
              setKeyword("");
              setDataPage(1);
              setLogicPage(1);
            }}
            options={[
              { label: t("knowledgeNetwork.objectTypeDataProperty"), value: "data" },
              { label: t("knowledgeNetwork.objectTypeLogicProperty"), value: "logic" },
            ]}
            size="small"
            value={propertyType}
          />
          <div className={styles.subSectionToolbarActions}>
            <Input.Search
              allowClear
              onChange={(event) => {
                setKeyword(event.target.value);
                setDataPage(1);
                setLogicPage(1);
              }}
              onSearch={() => {
                setDataPage(1);
                setLogicPage(1);
              }}
              placeholder={t("knowledgeNetwork.objectTypeSearchProperty")}
              style={{ width: 280 }}
              value={keyword}
            />
            {propertyType === "data" ? (
              <ObjectTypePropertyTableColumnSettings
                tableState={propertyTableState}
                visibleColumnKeys={propertyTableVisibleColumnKeys}
              />
            ) : null}
          </div>
        </div>
      </div>

      <div className={styles.tabPanelContent}>
        {propertyType === "data" ? (
          <>
            {filteredDataProperties.length === 0 ? (
              <Empty description={t("knowledgeNetwork.objectTypePropertyEmpty")} />
            ) : (
              <>
                <ObjectTypePropertyTable
                  declarationsShown={declarationsShown}
                  properties={pagedDataProperties}
                  rowIndexOffset={(dataPage - 1) * dataPageSize}
                  showToolbar={false}
                  tableState={propertyTableState}
                  valueTypes={valueTypes}
                />
                <div className={styles.paginationBar}>
                  <TablePaginationBar
                    current={dataPage}
                    onChange={(nextPage, nextPageSize) => {
                      setDataPage(nextPage);
                      setDataPageSize(nextPageSize);
                    }}
                    pageSize={dataPageSize}
                    showSizeChanger
                    showTotal={(total) => t("common.total", { total })}
                    total={filteredDataProperties.length}
                  />
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <Table<ObjectTypeLogicProperty>
              columns={logicColumns}
              dataSource={pagedLogicProperties}
              locale={{
                emptyText: (
                  <Empty description={t("knowledgeNetwork.objectTypeLogicPropertyEmpty")} />
                ),
              }}
              pagination={false}
              rowKey="name"
              size="small"
            />
            {filteredLogicProperties.length > 0 ? (
              <div className={styles.paginationBar}>
                <TablePaginationBar
                  current={logicPage}
                  onChange={(nextPage, nextPageSize) => {
                    setLogicPage(nextPage);
                    setLogicPageSize(nextPageSize);
                  }}
                  pageSize={logicPageSize}
                  showSizeChanger
                  showTotal={(total) => t("common.total", { total })}
                  total={filteredLogicProperties.length}
                />
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );

  const dataSectionSubtitle =
    dataSection === "instance"
      ? t("knowledgeNetwork.objectTypeDataQueryMetaSummary", {
          count: filteredPreviewRows.length,
          name: preview?.name || detail.name,
        })
      : null;

  const relatedSectionSubtitle =
    relatedSection === "relations"
      ? t("knowledgeNetwork.objectTypeRelatedRelationsDescription")
      : relatedSection === "metrics"
        ? t("knowledgeNetwork.objectTypeDetailRelatedMetricsDescription")
        : relatedSection === "events"
          ? t("knowledgeNetwork.eventClasses.subject.description")
          : t("knowledgeNetwork.objectTypeDetailRelatedActionsDescription");

  const dataPanel = (
    <div className={styles.tabPanel}>
      <div className={styles.subSectionHeader}>
        <div className={styles.subSectionToolbarRow}>
          <Segmented
            onChange={(value) => {
              const nextSection = value as ObjectTypeDataSectionKey;
              setPreviewPage(1);
              setSearchParams(
                (current) => {
                  const next = new URLSearchParams(current);
                  next.set("tab", "data");

                  if (nextSection === "instance") {
                    next.delete("section");
                    next.delete("metricId");
                    next.delete("logicProperty");
                    next.delete("sampleRow");
                  } else {
                    next.set("section", nextSection);
                    next.delete("metricId");
                  }

                  return next;
                },
                { replace: true },
              );
            }}
            options={[
              {
                label: t("knowledgeNetwork.objectTypeDetailDataSectionInstance"),
                value: "instance",
              },
              {
                label: t("knowledgeNetwork.objectTypeDetailDataSectionLogic"),
                value: "logic",
              },
            ]}
            size="small"
            value={dataSection}
          />
          <div className={styles.subSectionToolbarActions}>
            {dataSection === "instance" ? (
              <>
                <Input.Search
                  allowClear
                  disabled={!preview || previewLoading}
                  onChange={(event) => {
                    setPreviewKeyword(event.target.value);
                    setPreviewPage(1);
                  }}
                  placeholder={t("knowledgeNetwork.objectTypeDataQuerySearchPlaceholder")}
                  style={{ width: 280 }}
                  value={previewKeyword}
                />
                {selectedSampleRowKey ? (
                  <button
                    className={styles.cardHeaderLink}
                    onClick={() => {
                      setSearchParams(
                        (current) => {
                          const next = new URLSearchParams(current);
                          next.set("tab", "data");
                          next.set("section", "logic");
                          next.set("sampleRow", selectedSampleRowKey);

                          if (selectedLogicPropertyName) {
                            next.set("logicProperty", selectedLogicPropertyName);
                          }

                          return next;
                        },
                        { replace: true },
                      );
                    }}
                    type="button"
                  >
                    {t("knowledgeNetwork.objectTypeDetailUseSampleForLogicTrial")}
                    <ArrowRightOutlined />
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
        {dataSectionSubtitle ? (
          <p className={styles.subSectionSubtitle}>{dataSectionSubtitle}</p>
        ) : null}
      </div>

      <div className={styles.tabPanelContent}>
        {dataSection === "instance" && metricInstanceParam && canQueryData ? (
          <ObjectTypeMetricParticipantPanel
            identityParam={metricInstanceParam}
            networkId={networkId}
            objectTypeId={objectTypeId}
            primaryKeys={objectTypePrimaryKeys}
            properties={detail.dataProperties}
          />
        ) : null}
        {dataSection === "instance" ? (
          <>
            {!boundDataView ? (
              <Empty description={t("knowledgeNetwork.objectTypeDataSourceEmpty")} />
            ) : !canQueryData ? (
              <Alert
                description={t("knowledgeNetwork.objectTypeProxyReadForbiddenDescription")}
                message={t("knowledgeNetwork.objectTypeProxyReadForbidden")}
                showIcon
                type="warning"
              />
            ) : previewError ? (
              <Alert
                action={
                  <Button
                    onClick={() => setPreviewReloadToken((current) => current + 1)}
                    size="small"
                  >
                    {t("common.retry")}
                  </Button>
                }
                description={
                  previewError.kind === "unknown" && previewError.description
                    ? previewError.description
                    : t(getObjectTypeProxyReadFailureTranslationKeys(previewError).description)
                }
                message={t(getObjectTypeProxyReadFailureTranslationKeys(previewError).message)}
                showIcon
                type={
                  previewError.kind === "caller-forbidden" ||
                  previewError.kind === "proxy-permission-denied" ||
                  previewError.kind === "binding-invalid"
                    ? "warning"
                    : "error"
                }
              />
            ) : previewLoading ? (
              <div className={styles.loadingState}>
                <Spin />
              </div>
            ) : preview && previewColumns.length > 0 ? (
              <>
                <Table<Record<string, string | number>>
                  className={styles.previewTable}
                  columns={previewColumns}
                  dataSource={pagedPreviewRows.map((row, index) => {
                    const rowIndex = (previewPage - 1) * previewPageSize + index;
                    return {
                      ...row,
                      key: buildSampleRowKey(row, objectTypePrimaryKeys, rowIndex),
                    };
                  })}
                  locale={{
                    emptyText: (
                      <Empty description={t("knowledgeNetwork.objectTypeDataQueryEmpty")} />
                    ),
                  }}
                  pagination={false}
                  rowSelection={{
                    onChange: (selectedRowKeys) => {
                      const nextKey = selectedRowKeys[0];
                      setSearchParams(
                        (current) => {
                          const next = new URLSearchParams(current);
                          next.set("tab", "data");

                          if (typeof nextKey === "string" && nextKey) {
                            next.set("sampleRow", nextKey);
                          } else {
                            next.delete("sampleRow");
                          }

                          return next;
                        },
                        { replace: true },
                      );
                    },
                    selectedRowKeys: selectedSampleRowKey ? [selectedSampleRowKey] : [],
                    type: "radio",
                  }}
                  scroll={{ x: previewTableScrollX }}
                  size="small"
                  tableLayout="fixed"
                />
                {filteredPreviewRows.length > 0 ? (
                  <div className={styles.paginationBar}>
                    <TablePaginationBar
                      current={previewPage}
                      onChange={(nextPage, nextPageSize) => {
                        setPreviewPage(nextPage);
                        setPreviewPageSize(nextPageSize);
                      }}
                      pageSize={previewPageSize}
                      showSizeChanger
                      showTotal={(total) => t("common.total", { total })}
                      total={filteredPreviewRows.length}
                    />
                  </div>
                ) : null}
              </>
            ) : (
              <Empty description={t("knowledgeNetwork.objectTypeDataQueryEmpty")} />
            )}
          </>
        ) : null}

        {dataSection === "logic" ? (
          <ObjectTypeDetailLogicPropertyTrialPanel
            canQueryData={canQueryData}
            dataProperties={detail.dataProperties}
            displayKey={objectTypeDisplayKey}
            highlightedLogicPropertyName={selectedLogicPropertyName}
            initialSelectedRowKeys={selectedLogicTrialRowKeys}
            logicProperties={detail.logicProperties}
            networkId={networkId}
            objectTypeId={objectTypeId}
            preview={preview}
            previewLoading={previewLoading}
            primaryKeys={objectTypePrimaryKeys}
            onSelectedRowKeysChange={(rowKeys) => {
              setSearchParams(
                (current) => {
                  const next = new URLSearchParams(current);
                  next.set("tab", "data");
                  next.set("section", "logic");

                  if (rowKeys.length === 1) {
                    const sampleRow = rowKeys[0];
                    if (sampleRow !== undefined) {
                      next.set("sampleRow", sampleRow);
                    }
                  } else {
                    next.delete("sampleRow");
                  }

                  return next;
                },
                { replace: true },
              );
            }}
          />
        ) : null}
      </div>
    </div>
  );

  const relatedPanel = (
    <div className={styles.tabPanel}>
      <div className={styles.subSectionHeader}>
        <div className={styles.subSectionToolbarRow}>
          <Segmented
            onChange={(value) => {
              const nextSection = value as ObjectTypeRelatedSectionKey;
              setRelatedKeyword("");
              setRelatedRelationsPage(1);
              setRelatedMetricsPage(1);
              setRelatedActionsPage(1);
              setSearchParams(
                (current) => {
                  const next = new URLSearchParams(current);
                  next.set("tab", "related");

                  if (nextSection === "relations") {
                    next.delete("relatedSection");
                  } else {
                    next.set("relatedSection", nextSection);
                  }

                  return next;
                },
                { replace: true },
              );
            }}
            options={[
              {
                label: t("knowledgeNetwork.objectTypeDetailRelatedSectionRelations"),
                value: "relations",
              },
              ...(objectMetricsAvailable
                ? [
                    {
                      label: t("knowledgeNetwork.objectTypeDetailRelatedSectionMetrics"),
                      value: "metrics",
                    },
                  ]
                : []),
              {
                label: t("knowledgeNetwork.objectTypeDetailRelatedSectionActions"),
                value: "actions",
              },
              ...(showEventsSection
                ? [
                    {
                      label: t("knowledgeNetwork.eventClasses.subject.section"),
                      value: "events",
                    },
                  ]
                : []),
            ]}
            size="small"
            value={relatedSection}
          />
          <div className={styles.subSectionToolbarActions}>
            <Input.Search
              allowClear
              onChange={(event) => {
                setRelatedKeyword(event.target.value);
                setRelatedRelationsPage(1);
                setRelatedMetricsPage(1);
                setRelatedActionsPage(1);
              }}
              placeholder={t("knowledgeNetwork.objectTypeDetailSearchRelated")}
              style={{ width: 280 }}
              value={relatedKeyword}
            />
          </div>
        </div>
        <p className={styles.subSectionSubtitle}>{relatedSectionSubtitle}</p>
      </div>

      <div className={styles.tabPanelContent}>
        {relatedSection === "relations" ? (
          <>
            {relatedRelationsError ? (
              <Alert message={relatedRelationsError} showIcon type="error" />
            ) : (
              <>
                <Table<RelatedRelationRow>
                  columns={relatedRelationColumns}
                  dataSource={pagedRelatedRelations}
                  loading={relatedRelationsLoading}
                  locale={{
                    emptyText: (
                      <Empty description={t("knowledgeNetwork.objectTypeRelatedRelationsEmpty")} />
                    ),
                  }}
                  pagination={false}
                  rowKey="id"
                  scroll={{ x: 920 }}
                  size="small"
                />
                {relatedRelationsTotalCount > relatedRelationsPageSize ? (
                  <div className={styles.paginationBar}>
                    <TablePaginationBar
                      current={relatedRelationsPage}
                      onChange={(nextPage, nextPageSize) => {
                        setRelatedRelationsPage(nextPage);
                        setRelatedRelationsPageSize(nextPageSize);
                      }}
                      pageSize={relatedRelationsPageSize}
                      showSizeChanger
                      showTotal={(total) => t("common.total", { total })}
                      total={relatedRelationsTotalCount}
                    />
                  </div>
                ) : null}
              </>
            )}
          </>
        ) : null}

        {relatedSection === "metrics" ? (
          <>
            {relatedMetricsError ? (
              <Alert message={relatedMetricsError} showIcon type="error" />
            ) : (
              <>
                <Table<ObjectMetricRecordV1>
                  columns={relatedMetricColumns}
                  dataSource={pagedRelatedMetrics}
                  loading={relatedMetricsLoading}
                  locale={{
                    emptyText: (
                      <Empty
                        description={t("knowledgeNetwork.objectTypeDetailRelatedMetricsEmpty")}
                      />
                    ),
                  }}
                  pagination={false}
                  rowKey={(record) => `${record.definition.id}@${record.definition.version}`}
                  scroll={{ x: 760 }}
                  size="small"
                />
                {relatedMetricsTotalCount > relatedMetricsPageSize ? (
                  <div className={styles.paginationBar}>
                    <TablePaginationBar
                      current={relatedMetricsPage}
                      onChange={(nextPage, nextPageSize) => {
                        setRelatedMetricsPage(nextPage);
                        setRelatedMetricsPageSize(nextPageSize);
                      }}
                      pageSize={relatedMetricsPageSize}
                      showSizeChanger
                      showTotal={(total) => t("common.total", { total })}
                      total={relatedMetricsTotalCount}
                    />
                  </div>
                ) : null}
              </>
            )}
          </>
        ) : null}

        {relatedSection === "actions" ? (
          <>
            {eventActions.length ? (
              <div className={styles.eventActions}>
                <h3 className={styles.overviewSectionTitle}>
                  {t("knowledgeNetwork.objectTypeDetailEventActions")}
                </h3>
                <Table<EventActionRow>
                  columns={eventActionColumns}
                  dataSource={eventActions}
                  pagination={false}
                  rowKey="id"
                  scroll={{ x: 760 }}
                  size="small"
                />
                {relatedActionsTotalCount ? (
                  <h3 className={styles.overviewSectionTitle}>
                    {t("knowledgeNetwork.objectTypeDetailDirectActions")}
                  </h3>
                ) : null}
              </div>
            ) : null}
            {eventActions.length &&
            !relatedActionsTotalCount &&
            !relatedActionsError ? null : relatedActionsError ? (
              <Alert message={relatedActionsError} showIcon type="error" />
            ) : (
              <>
                <Table<KnowledgeNetworkActionTypeRecord>
                  columns={relatedActionColumns}
                  dataSource={pagedRelatedActions}
                  loading={relatedActionsLoading}
                  locale={{
                    emptyText: (
                      <Empty
                        description={t("knowledgeNetwork.objectTypeDetailRelatedActionsEmpty")}
                      />
                    ),
                  }}
                  pagination={false}
                  rowKey="id"
                  scroll={{ x: 760 }}
                  size="small"
                />
                {relatedActionsTotalCount > relatedActionsPageSize ? (
                  <div className={styles.paginationBar}>
                    <TablePaginationBar
                      current={relatedActionsPage}
                      onChange={(nextPage, nextPageSize) => {
                        setRelatedActionsPage(nextPage);
                        setRelatedActionsPageSize(nextPageSize);
                      }}
                      pageSize={relatedActionsPageSize}
                      showSizeChanger
                      showTotal={(total) => t("common.total", { total })}
                      total={relatedActionsTotalCount}
                    />
                  </div>
                ) : null}
              </>
            )}
          </>
        ) : null}

        {relatedSection === "events" ? (
          <SubjectEventClassesPanel
            canCreate={canEditEvents}
            eventTypes={subjectEventTypes}
            keyword={relatedKeyword}
            loading={eventTypes.loading}
            onCreate={() => setEventForm({ open: true, subject: objectTypeId })}
            onOpen={(item) => {
              if (!item.object_type_id) {
                // No class yet: saving the type creates it.
                if (canEditEvents) {
                  setEventForm({ eventType: item, open: true });
                }
                return;
              }
              void navigate(
                `/knowledge-network/workspace/${networkId}/object-types/${item.object_type_id}/detail`,
                { state: { knowledgeNetworkReturnTo: detailPath } },
              );
            }}
          />
        ) : null}
      </div>
    </div>
  );

  return (
    <>
      <KnowledgeNetworkResourceConfigShell
        actions={
          <>
            {canRequestPermission ? (
              <ResourcePermissionRequestAction
                initialOperations={initialPermissionRequestOperations}
                initialProposalKind={initialPermissionRequestKind}
                initialPropertyNames={initialPermissionRequestProperties}
                initialReason={initialPermissionRequestReason}
                onOpenChange={handlePermissionRequestOpenChange}
                open={permissionRequestOpen}
                operations={detail.operations}
                resourceID={`${networkId}/${detail.id}`}
                resourceName={`${knowledgeNetworkName} / ${detail.name}`}
                resourceType="object_type"
                trigger="button"
              />
            ) : null}
            {definitionWritable && eventType ? (
              <AppButton onClick={() => setEventForm({ eventType, open: true })} type="primary">
                {t("common.edit")}
              </AppButton>
            ) : null}
            <KnowledgeNetworkResourceDetailActions
              actions={[
                ...(definitionWritable && !eventType
                  ? [
                      {
                        key: "edit",
                        label: t("common.edit"),
                        onClick: () => {
                          void navigate(
                            `/knowledge-network/workspace/${networkId}/object-types/${objectTypeId}/edit`,
                            { state: knowledgeNetworkReturnState(returnPath) },
                          );
                        },
                        operation: "modify",
                        type: "primary" as const,
                      },
                    ]
                  : []),
                {
                  key: "authorize",
                  label: t("knowledgeNetwork.propertyAuthorizationAction"),
                  onClick: () => {
                    void navigate(
                      `/knowledge-network/workspace/${networkId}/object-types/${objectTypeId}/authorization`,
                      { state: knowledgeNetworkReturnState(returnPath) },
                    );
                  },
                  operation: "authorize",
                },
                ...(definitionWritable
                  ? [
                      {
                        danger: true,
                        key: "delete",
                        label: t("common.delete"),
                        onClick: confirmDelete,
                        operation: "delete",
                      },
                    ]
                  : []),
              ]}
              record={detail}
            />
          </>
        }
        onBack={() => {
          void navigate(returnPath);
        }}
        subtitle={detail.id}
        title={detail.name}
      >
        <div className={styles.page}>
          <DeprecatedBanner
            declarations={detail.declarations}
            kind="object_type"
            networkId={networkId}
          />
          <section className={styles.tabCard}>
            <Tabs
              activeKey={activeTab}
              items={[
                {
                  children: overviewPanel,
                  key: "overview",
                  label: t("knowledgeNetwork.objectTypeDetailTabOverview"),
                },
                {
                  children: propertiesPanel,
                  key: "properties",
                  label: t("knowledgeNetwork.objectTypeDetailTabProperties"),
                },
                {
                  children: dataPanel,
                  key: "data",
                  label: t("knowledgeNetwork.objectTypeDetailTabData"),
                },
                {
                  children: relatedPanel,
                  key: "related",
                  label: t("knowledgeNetwork.objectTypeDetailTabRelated"),
                },
              ]}
              onChange={handleTabChange}
            />
          </section>
        </div>
      </KnowledgeNetworkResourceConfigShell>
      <EventClassFormDrawer
        eventClassIds={eventClassIds}
        eventType={eventForm.eventType}
        initialSubject={eventForm.subject}
        networkId={networkId}
        onClose={() => setEventForm({ open: false })}
        onSaved={handleEventClassSaved}
        open={eventForm.open}
        versioned={versioned}
      />
    </>
  );
}
