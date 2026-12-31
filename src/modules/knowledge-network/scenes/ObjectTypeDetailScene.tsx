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
import {
  createSearchParams,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
  type SetURLSearchParams,
} from "react-router-dom";

import type { ObjectTypeDetailStat } from "@/framework/extension/slots/object-type";
import { useAppServices } from "@/framework/context/use-app-services";
import { extensionSlot } from "@/framework/extension/registry";
import { getRuntimeConfig } from "@/framework/runtime/config";
import { CAPABILITIES } from "@/framework/entitlement/capabilities";
import { isCommunityBuild } from "@/framework/entitlement/types";
import { useCapability, useEntitlement } from "@/framework/entitlement/use-entitlement";
import { useDebouncedValue } from "@/framework/hooks/use-debounced-value";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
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
  linkedPermissionRequestBlock,
} from "@/modules/knowledge-network/components/shared/resource-permission-request";
import { getPermissionRequestProposalPreview } from "@/modules/account/services/permission-requests.service";
import {
  ObjectTypePropertyTable,
  ObjectTypePropertyTableColumnSettings,
  ObjectTypePropertyDescriptionCell,
} from "@/modules/knowledge-network/components/object-type/ObjectTypePropertyTable";
import { ObjectTypeWritableTag } from "@/modules/knowledge-network/components/object-type/ObjectTypeWritableTag";
import { useObjectTypePropertyTableState } from "@/modules/knowledge-network/components/object-type/useObjectTypePropertyTableState";
import { ObjectTypeDetailLogicPropertyTrialPanel } from "@/modules/knowledge-network/components/object-type/detail/ObjectTypeDetailLogicPropertyTrialPanel";
import {
  isNumericPropertyType,
  likeLiteral,
} from "@/modules/knowledge-network/components/object-type/logic-attribute/logic-builder";
import { buildSampleRowKey } from "@/modules/knowledge-network/lib/object-type-instance-identity";
import {
  clearKnowledgeNetworkGraphSelectionFromPath,
  knowledgeNetworkReturnPath,
  knowledgeNetworkReturnState,
  type EmbeddedDefinitionDetail,
} from "@/modules/knowledge-network/lib/knowledge-network-navigation";
import {
  deleteKnowledgeNetworkObjectType,
  getKnowledgeNetwork,
  getKnowledgeNetworkObjectTypeDetail,
  getObjectTypeSampleData,
  listKnowledgeNetworkRelationTypePage,
  listKnowledgeNetworkValueTypes,
  normalizeSampleRows,
  queryObjectTypeInstances,
} from "@/modules/knowledge-network/services/knowledge-network.service";
import type {
  KnowledgeNetworkRelationTypeRecord,
  ObjectTypeDetail,
  ObjectTypeLogicProperty,
  ObjectTypeResourcePreview,
  ValueType,
} from "@/modules/knowledge-network/types/knowledge-network";
import { hasDeclarations } from "@/modules/knowledge-network/utils/property-declarations";
import { hasKnowledgeNetworkRecordOperation } from "@/modules/knowledge-network/utils/record-operations";
import { useObjectTypeDetailDynamicModel } from "@/modules/knowledge-network/hooks/useObjectTypeExtension";

import styles from "./ObjectTypeDetailScene.module.css";
import { useAssistantPage, useAssistantRefresh } from "@/shared/assistant";
import { switchTabAction } from "@/shared/assistant/actions";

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

/** What the assistant may ask for, as ontology-query names it. */
const PREVIEW_OPERATORS = {
  "=": "==",
  "!=": "!=",
  ">": ">",
  ">=": ">=",
  "<": "<",
  "<=": "<=",
  contains: "like",
} as const;
type PreviewOperator = keyof typeof PREVIEW_OPERATORS;
const TEXT_TYPES = new Set(["string", "text", "keyword"]);
/** How many of the matching instances are read. */
const PREVIEW_MATCHES = 100;
/** A value as typed, as a property of this type holds it. */
function typedValue(text: string, type?: string) {
  if (type === "boolean" && (text === "true" || text === "false")) return text === "true";
  // Only when nothing of it is lost: a long id stays text.
  return isNumericPropertyType(type) && String(Number(text)) === text ? Number(text) : text;
}

type PreviewCondition = {
  property: string;
  label: string;
  operator: PreviewOperator;
  value: string;
  /** The value as the property's type holds it. */
  typed: string | number | boolean;
};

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

export function ObjectTypeDetailScene({ embedded }: { embedded?: EmbeddedDefinitionDetail } = {}) {
  const entitlement = useEntitlement();
  const policyScopeCapability = useCapability(CAPABILITIES.PERM_OBJECT_LEVEL);
  const permissionRequestsEnabled = !isCommunityBuild(entitlement);
  const policyScopePreviewsEnabled =
    canPreviewObjectTypePolicyScope(policyScopeCapability) &&
    !getRuntimeConfig().currentUser.isSuperAdmin;
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { message, modal } = useAppServices();
  const route = useParams<{
    networkId: string;
    objectTypeId: string;
  }>();
  const networkId = embedded?.networkId ?? route.networkId ?? "";
  const objectTypeId = embedded?.definitionId ?? route.objectTypeId ?? "";
  const [routeParams, setRouteParams] = useSearchParams();
  const [localParams, setLocalParams] = useState(() => new URLSearchParams());
  const setEmbeddedParams: SetURLSearchParams = useCallback((next) => {
    setLocalParams((previous) =>
      createSearchParams(typeof next === "function" ? next(previous) : next),
    );
  }, []);
  const [searchParams, setSearchParams] = embedded
    ? [localParams, setEmbeddedParams]
    : [routeParams, setRouteParams];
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
  const MetricParticipantPanel = extensionSlot("ObjectTypeMetricParticipantPanel");
  const selectedLogicTrialRowKeys = useMemo(
    () => (selectedSampleRowKey ? [selectedSampleRowKey] : []),
    [selectedSampleRowKey],
  );
  const dataSection =
    activeTab === "data" ? parseObjectTypeDataSection(searchParams.get("section")) : "instance";
  const [detail, setDetail] = useState<ObjectTypeDetail | null>(null);
  const showDeleteError = useDefinitionDeleteRefusal();
  const [knowledgeNetworkName, setKnowledgeNetworkName] = useState(networkId);
  const [permissionRequestOpen, setPermissionRequestOpen] = useState(false);
  const [policyScopeRequestable, setPolicyScopeRequestable] = useState(false);
  const [policyScopeChecked, setPolicyScopeChecked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [propertyType, setPropertyType] = useState<"data" | "logic">("data");
  const [keyword, setKeyword] = useState("");
  const [preview, setPreview] = useState<ObjectTypeResourcePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<ObjectTypeProxyReadFailure | null>(null);
  const [previewReloadToken, setPreviewReloadToken] = useState(0);
  const [previewKeyword, setPreviewKeyword] = useState("");
  const [previewCondition, setPreviewCondition] = useState<PreviewCondition>();
  /** The instances the assistant has just changed, marked for a moment. */
  const [changedInstances, setChangedInstances] = useState<Record<string, unknown>[]>([]);
  useEffect(() => {
    if (!changedInstances.length) return;
    const timer = window.setTimeout(() => setChangedInstances([]), 3000);
    return () => window.clearTimeout(timer);
  }, [changedInstances]);
  /** What the server answered to the condition. */
  const [matches, setMatches] = useState<{
    condition: PreviewCondition;
    rows: Array<Record<string, string | number>>;
    total?: number;
    error?: ObjectTypeProxyReadFailure;
  }>();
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
  const propertyTableState = useObjectTypePropertyTableState();
  const loadedObjectTypeKeyRef = useRef<string | null>(null);
  const listPath = `/knowledge-network/workspace/${networkId}/object-types`;
  const detailPath = `/knowledge-network/workspace/${networkId}/object-types/${objectTypeId}/detail`;
  const returnPath =
    embedded?.returnTo ?? knowledgeNetworkReturnPath(networkId, location.state, listPath);
  const definitionReturnState = knowledgeNetworkReturnState(returnPath, embedded?.networkId);
  const goBack = () => (embedded ? embedded.onBack() : void navigate(returnPath));
  const onDeleted = () =>
    embedded
      ? embedded.onDeleted()
      : void navigate(clearKnowledgeNetworkGraphSelectionFromPath(returnPath));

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

  const dynamicModel = useObjectTypeDetailDynamicModel({
    activeTab,
    detailReady: Boolean(detail),
    networkId,
    objectTypeId,
    openTab: (tab, params) => openTab(tab as ObjectTypeDetailTabKey, params),
    relatedKeyword,
    relatedRequestKeyword,
    reloadDetail: () => void loadData(),
    requestedRelatedSection: activeTab === "related" ? searchParams.get("relatedSection") : null,
  });
  const relatedSection = dynamicModel.relatedSection;
  useAssistantPage({
    context: { title: detail?.name, selection: [{ type: "object_type", id: objectTypeId }] },
    actions: [
      switchTabAction(OBJECT_TYPE_DETAIL_TABS, (tab) => openTab(tab as ObjectTypeDetailTabKey)),
      {
        id: "filter_instances",
        description:
          "Show the instance preview with only the instances whose property meets a condition. An empty value clears it.",
        params: {
          type: "object",
          properties: {
            property: { type: "string", description: "Name or display name of a property." },
            operator: { type: "string", enum: Object.keys(PREVIEW_OPERATORS) },
            value: { type: "string" },
          },
          required: ["property", "operator", "value"],
        },
        run: ({ property, operator, value }) => {
          const properties = detail?.dataProperties ?? [];
          const found = properties.find(
            (item) => item.name === property || item.displayName === property,
          );
          if (!found) {
            const names = properties.map((item) => item.name).join(", ");
            throw new Error(`No such property. Properties: ${names}.`);
          }
          // The server matches a pattern only against text.
          if (value && operator === "contains" && !TEXT_TYPES.has(found.type)) {
            throw new Error(
              "contains works on text properties only; compare this one with = or <, >.",
            );
          }
          setPreviewCondition(
            value
              ? {
                  property: found.name,
                  label: found.displayName || found.name,
                  operator: operator as PreviewOperator,
                  value: value as string,
                  typed: typedValue(value as string, found.type),
                }
              : undefined,
          );
          setPreviewPage(1);
          setSearchParams(
            (current) => {
              const next = new URLSearchParams(current);
              next.set("tab", "data");
              ["section", "metricId", "logicProperty"].forEach((key) => next.delete(key));
              return next;
            },
            { replace: true },
          );
        },
      },
    ],
  });
  useAssistantRefresh([{ type: "object_type", knId: networkId, id: objectTypeId }], loadData);
  useAssistantRefresh(
    [{ type: "object_instances", knId: networkId, id: objectTypeId }],
    (changes) => {
      setChangedInstances(changes.flatMap(({ instances = [] }) => instances));
      // Loaded rows are kept until they are said to be out of date.
      setPreviewLoadedObjectTypeId(null);
      setPreviewReloadToken((current) => current + 1);
    },
  );

  const confirmDelete = () => {
    if (!detail) {
      return;
    }

    // An event class goes with its event type.
    if (dynamicModel.deleteEventClass(onDeleted)) {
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
        onDeleted();
      },
      title: t("knowledgeNetwork.objectTypeDeleteTitle"),
      width: 520,
    });
  };

  const missingRequestableOperations = getMissingResourcePermissionOperations(
    "object_type",
    detail?.operations,
  );
  useEffect(() => {
    if (!detail || !policyScopePreviewsEnabled || missingRequestableOperations.length > 0) {
      setPolicyScopeRequestable(false);
      setPolicyScopeChecked(true);
      return;
    }
    let active = true;
    setPolicyScopeChecked(false);
    void getPermissionRequestProposalPreview(`${networkId}/${detail.id}`)
      .then((preview) => {
        if (!active) return;
        setPolicyScopeRequestable(hasRequestableObjectTypePolicyScope(preview));
        setPolicyScopeChecked(true);
      })
      .catch(() => {
        // A failed check proves nothing, so a linked request says nothing rather than claim the
        // permissions are already held.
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
  // A link asking to request permission that cannot open the dialog says why.
  const linkedRequestBlock = linkedPermissionRequestBlock({
    canRequest: canRequestPermission,
    checked: policyScopeChecked,
    linked: requestPermissionFromURL,
    loaded: Boolean(detail),
    requestsEnabled: permissionRequestsEnabled,
  });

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
    setPreviewCondition(undefined);
    setPreviewLoadedObjectTypeId(null);
    setPreviewPage(1);
    setRelatedRelations([]);
    setRelatedRelationsTotalCount(0);
    setRelatedRelationsError(null);
    setRelatedRelationsLoadedObjectTypeId(null);
    setRelatedRelationsPage(1);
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

  // The condition is asked of the server: the sample holds only a few of the instances.
  useEffect(() => {
    if (!previewCondition || !shouldLoadPreview || !networkId || !objectTypeId) return;
    const controller = new AbortController();
    const { property, operator, typed } = previewCondition;
    const answered = (found: Omit<NonNullable<typeof matches>, "condition">) => {
      if (!controller.signal.aborted) setMatches({ condition: previewCondition, ...found });
    };
    void queryObjectTypeInstances(networkId, objectTypeId, {
      condition: {
        field: property,
        operation: PREVIEW_OPERATORS[operator],
        value: operator === "contains" ? `%${likeLiteral(String(typed))}%` : typed,
      },
      limit: PREVIEW_MATCHES,
      signal: controller.signal,
    }).then(
      ({ rows, total }) => answered({ rows: normalizeSampleRows(rows), total }),
      (nextError) => answered({ rows: [], error: classifyObjectTypeProxyReadFailure(nextError) }),
    );
    return () => controller.abort();
  }, [networkId, objectTypeId, previewCondition, previewReloadToken, shouldLoadPreview]);
  const matched = matches && matches.condition === previewCondition ? matches : undefined;
  const readError = previewError ?? matched?.error;
  const reading = previewLoading || Boolean(previewCondition && !matched);

  const filteredPreviewRows = useMemo(() => {
    const rows = (previewCondition ? matched?.rows : preview?.rows) ?? [];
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
  }, [matched?.rows, preview?.rows, previewCondition, previewKeyword]);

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
            if (embedded) {
              embedded.onOpenRelated("relation", record.id);
              return;
            }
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
              if (embedded && record.oppositeObjectTypeId) {
                embedded.onOpenRelated("object", record.oppositeObjectTypeId);
                return;
              }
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
        onBack={goBack}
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
  // An object type bound to a table of events: what it declares makes it an event class (with the
  // Dynamic Model).
  const declaresEventTime = detail.dataProperties.some(
    (property) => property.declarations?.semantic === "event_time",
  );
  const handleTabChange = (nextTab: string) => {
    openTab(nextTab as ObjectTypeDetailTabKey);
  };

  const renderOverviewStatValue = (options: { count: number | null; error?: string | null }) => {
    if (options.count !== null) {
      return options.count;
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

  const renderDetailStat = (stat: ObjectTypeDetailStat) => (
    <button
      className={styles.quickStatButton}
      disabled={stat.disabled}
      key={stat.key}
      onClick={stat.onClick}
      type="button"
    >
      <span className={styles.quickStatHeader}>
        <span className={styles.quickStatLabel}>{stat.label}</span>
        <ArrowRightOutlined className={styles.quickStatArrow} />
      </span>
      <span className={styles.quickStatValue}>
        {renderOverviewStatValue({ count: stat.count, error: stat.error })}
      </span>
    </button>
  );

  const overviewPanel = (
    <div
      className={
        dynamicModel.isEventClass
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
            {dynamicModel.eventClassTag(declaresEventTime)}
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
              {t("knowledgeNetwork.objectTypeDataSource")}{" "}
              <ObjectTypeWritableTag objectType={detail} />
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

      {dynamicModel.renderOverviewCard({
        canQueryData: hasKnowledgeNetworkRecordOperation(detail, "query_data"),
      })}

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
          {dynamicModel.overviewStats.beforeRelations.map(renderDetailStat)}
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
                count:
                  relatedRelationsLoadedObjectTypeId === objectTypeId
                    ? relatedRelationsTotalCount
                    : null,
                error: relatedRelationsError,
              })}
            </span>
          </button>
          {dynamicModel.overviewStats.afterRelations.map(renderDetailStat)}
        </div>
      </section>
    </div>
  );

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
      : dynamicModel.relatedSectionSubtitle(relatedSection);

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
                {previewCondition ? (
                  <Tag
                    closable
                    onClose={() => {
                      setPreviewCondition(undefined);
                      setPreviewPage(1);
                    }}
                  >
                    {`${previewCondition.label} ${
                      previewCondition.operator === "contains"
                        ? t("knowledgeNetwork.objectTypeDataConditionContains")
                        : previewCondition.operator
                    } ${previewCondition.value}`}
                    {matched?.total !== undefined && matched.total > matched.rows.length
                      ? ` · ${t("knowledgeNetwork.objectTypeDataConditionShown", {
                          shown: matched.rows.length,
                          total: matched.total,
                        })}`
                      : null}
                  </Tag>
                ) : null}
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
        {MetricParticipantPanel &&
        dataSection === "instance" &&
        metricInstanceParam &&
        canQueryData ? (
          <MetricParticipantPanel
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
            ) : readError ? (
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
                  readError.kind === "unknown" && readError.description
                    ? readError.description
                    : t(getObjectTypeProxyReadFailureTranslationKeys(readError).description)
                }
                message={t(getObjectTypeProxyReadFailureTranslationKeys(readError).message)}
                showIcon
                type={
                  readError.kind === "caller-forbidden" ||
                  readError.kind === "proxy-permission-denied" ||
                  readError.kind === "binding-invalid"
                    ? "warning"
                    : "error"
                }
              />
            ) : reading ? (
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
                  rowClassName={(row) =>
                    changedInstances.some((identity) =>
                      Object.entries(identity).every(
                        ([key, value]) => String(row[key]) === String(value),
                      ),
                    )
                      ? "assistant-changed"
                      : ""
                  }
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
          {dynamicModel.relatedSections.length ? (
            <Segmented
              onChange={(value) => {
                const nextSection = value;
                setRelatedKeyword("");
                setRelatedRelationsPage(1);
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
                ...dynamicModel.relatedSections,
              ]}
              size="small"
              value={relatedSection}
            />
          ) : null}
          <div className={styles.subSectionToolbarActions}>
            <Input.Search
              allowClear
              onChange={(event) => {
                setRelatedKeyword(event.target.value);
                setRelatedRelationsPage(1);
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

        {dynamicModel.renderRelatedSection(relatedSection)}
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
            {!embedded?.readOnly && dynamicModel.headerAction}
            <KnowledgeNetworkResourceDetailActions
              actions={[
                ...(!embedded?.readOnly &&
                dynamicModel.definitionWritable &&
                !dynamicModel.isEventClass
                  ? [
                      {
                        key: "edit",
                        label: t("common.edit"),
                        onClick: () => {
                          void navigate(
                            `/knowledge-network/workspace/${networkId}/object-types/${objectTypeId}/edit`,
                            { state: definitionReturnState },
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
                      { state: definitionReturnState },
                    );
                  },
                  operation: "authorize",
                },
                ...(!embedded?.readOnly && dynamicModel.definitionWritable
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
        onBack={goBack}
        subtitle={detail.id}
        title={detail.name}
      >
        <div className={styles.page}>
          {linkedRequestBlock ? (
            <Alert
              closable
              message={t(
                linkedRequestBlock === "unavailable"
                  ? "knowledgeNetwork.objectTypePermissionRequestUnavailable"
                  : "knowledgeNetwork.objectTypePermissionRequestAlreadyGranted",
              )}
              onClose={() => handlePermissionRequestOpenChange(false)}
              showIcon
              type="info"
            />
          ) : null}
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
      {dynamicModel.drawer}
    </>
  );
}
