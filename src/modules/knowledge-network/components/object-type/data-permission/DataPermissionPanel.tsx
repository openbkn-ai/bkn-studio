/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { CheckOutlined, PlusOutlined, SafetyCertificateOutlined } from "@ant-design/icons";
import {
  Alert,
  Checkbox,
  Drawer,
  Form,
  Input,
  Radio,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from "antd";
import { useEffect, useEffectEvent, useMemo, useState, type ReactNode } from "react";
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
  BaseOperationPermissionEditor,
  useBaseOperationChoices,
  PermissionDirectoryPicker,
  PermissionPositionLimit,
  PermissionRecipientLabel,
} from "@/modules/system-admin";
import {
  loadNetworkSchema,
  type NetworkSchema,
} from "@/modules/knowledge-network/services/network-schema.service";
import { DepartmentMatchValues } from "./DepartmentMatchValues";
import { useDepartmentMatchValues } from "./useDepartmentMatchValues";
import {
  RowRelationPathPreview,
  RowMatchSuggestions,
  RowMatchExpression,
} from "./RowRelationRecommendationList";
import {
  discoverRowRelationPaths,
  resolveSteps,
  viewerFieldText,
  matchOperatorText,
  rowRuleEffect,
  type RowRelationRecommendation,
} from "./row-permission-recommendations";
import {
  PermissionRuleList,
  type PermissionListRow,
  type GrantRecipient,
} from "./PermissionRuleList";
import type { RowFilterSubject } from "../../../types/row-filter-authorization";
import type { PropertyAccessDecision } from "@/modules/knowledge-network/types/knowledge-network";
import { clampPropertyAccessLevel } from "@/modules/knowledge-network/utils/property-authorization";
import { maskRuleKindsForPropertyType } from "@/modules/knowledge-network/utils/mask-rule";
import type { AdminUser } from "@/modules/system-admin/types/admin";
import type { GrantableRole } from "@/modules/system-admin/services/authz.service";
import {
  applyBaseAuthorization,
  type BaseAuthorizationChange,
  getDataPermissionDraft,
  getDataPermissionModel,
  getPublishedDataPermissions,
  dataPermissionValidationMessage,
  type BasePermissionEffect,
  type BasePermissionOperation,
  type DataPermissionRelationPath,
  type DataPermissionConfiguration,
  type DataPermissionDraft,
  type DataPermissionLevel,
  type DimensionIdentity,
  type ObjectMapping,
  type PermissionScope,
  type PermissionTemplate,
  type TemplateBinding,
  type PublishedDataPermissions,
  type PublishedPermissionModel,
  type Selector,
} from "@/modules/knowledge-network/services/data-permission.service";

import {
  grantSubjectTypes,
  buildGroupedRowRule,
  withConditionFields,
  rowFieldsNeedingConfirmation,
  type RowFieldConfirmation,
  recommendRowMatch,
  rowMatchFields,
  sameRowIdentityNamespace,
  rowNamespace,
  type RowConditionGroup,
  directRowRule,
  identityMatchesScope,
  parseConfig,
  validatedRelationDimension,
} from "./data-permission-config";

const serialize = (config: DataPermissionConfiguration) => JSON.stringify(config, null, 2);

function makeMapping(model: PublishedPermissionModel, suggestDimensions = true): ObjectMapping {
  const dimensions: ObjectMapping["dimensions"] = {};
  const candidates: Array<[string, DimensionIdentity, string[]]> = [
    ["owner", "user_id", ["owner_id", "user_id", "creator_id"]],
    ["department", "department_id", ["department_id", "dept_id"]],
    ["department", "department_code", ["department_code", "dept_code"]],
    ["organization", "organization_id", ["organization_id", "org_id", "company_id"]],
  ];
  for (const [dimension, identity, aliases] of suggestDimensions ? candidates : []) {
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
    namespace: { source: "local" },
    dimensions,
  };
}

export function DataPermissionPanel({
  section = "row",
  workspace,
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
  manualBase,
  manualData,
  renderMaskAction,
  onColumnModelChange,
  onColumnDepartmentScopesChange,
  maskRevision,
  grantEditorRequest,
  grantTitle,
  onGrantEditorRequestChange,
  onGrantEditorBusyChange,
}: {
  section?: "base" | "row" | "column";
  workspace?: {
    recipient?: GrantRecipient;
    subjectName?: ReactNode;
    editing: boolean;
    onEdit: () => void;
    onFinish: () => void;
    departmentScope?: ReactNode;
    subjectKind: GrantRecipient["type"];
    onlyGranted: boolean;
    renderLayout: (grants: ReactNode, content: ReactNode) => ReactNode;
    beforeChange: (next: () => void) => void;
    baseLevel: DataPermissionLevel;
    decisions: ReadonlyMap<string, PropertyAccessDecision>;
    onReset: () => void;
    onBaseSaved: () => Promise<void>;
    onColumnSaved: () => void;
  };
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
  onEditManual: (subject: GrantRecipient) => void;
  onAddManual: () => void;
  renderMaskAction?: (name: string) => ReactNode;
  onColumnModelChange?: (model: PublishedPermissionModel | undefined) => void;
  onColumnDepartmentScopesChange?: (scopes: Map<string, Set<boolean>>) => void;
  maskRevision?: number;
  grantEditorRequest?: string;
  grantTitle?: string;
  onGrantEditorRequestChange?: (request?: string) => void;
  onGrantEditorBusyChange?: (busy: boolean) => void;

  manualData?: {
    canEdit?: boolean;
    selectSubject: (subject?: RowFilterSubject) => void;
    beforeChange: (next: () => void) => void;
    controls: (recipientName?: string, resultOnly?: boolean, emptyState?: ReactNode) => ReactNode;
    changes?: number;
    hint?: string;
    busy: boolean;
    canSubmit: boolean;
    submit?: () => void;
  };
  manualBase?: {
    results?: ReactNode;
    canEdit?: boolean;
    ready: boolean;
    dirty?: boolean;
    operationLabel: (operation: string) => string;
    viewBinding: (
      bindingId: string,
      row: PermissionListRow,
      removeOperation?: (operation: string) => Promise<boolean>,
    ) => void;
    selectSubject: (subject?: GrantRecipient) => void;
    controls: ReactNode;
    canSubmit: boolean;
    busy: boolean;
    submit: () => Promise<boolean>;
  };
}) {
  const { t } = useTranslation();
  const { message, modal } = useAppServices();
  const [fixedRule, setFixedRule] = useState(true);
  const [listOpen, setListOpen] = useState(false);
  const [initialRule, setInitialRule] = useState<string>();
  const [savedBindingId, setSavedBindingId] = useState<string>();
  const recipient = workspace?.recipient;
  const recipientDescendants = recipient?.type === "department" && recipient.descendants;
  const [draft, setDraft] = useState<DataPermissionDraft>();
  const [published, setPublished] = useState<PublishedDataPermissions>();
  const draftRevision = draft?.draft_revision;
  const [model, setModel] = useState<PublishedPermissionModel>();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [pickedUsers, setPickedUsers] = useState<AdminUser[]>([]);
  const [pickedRoles, setPickedRoles] = useState<GrantableRole[]>([]);
  const availableUsers = useMemo(
    () => [...new Map([...users, ...pickedUsers].map((user) => [user.id, user])).values()],
    [users, pickedUsers],
  );
  const rememberUsers = (selected: AdminUser[]) => {
    if (selected.length)
      setPickedUsers((current) => [
        ...new Map([...current, ...selected].map((user) => [user.id, user])).values(),
      ]);
  };
  const [relationPath, setRelationPath] = useState<DataPermissionRelationPath>({
    start_object_type_id: "",
    start_property: "",
    start_type: "string",
    edges: [{ relation_type_id: "", direction: "forward" }],
  });
  const [editorError, setEditorError] = useState<string>();
  const [operationError, setOperationError] = useState<string>();
  const [networkSchema, setNetworkSchema] = useState<NetworkSchema>();
  const [sourceModels, setSourceModels] = useState<Record<string, PublishedPermissionModel>>({});
  const sourceModel = sourceModels[relationPath.start_object_type_id];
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
  const [dimensionProperty, setDimensionProperty] = useState<string>();
  const [baseOperations, setBaseOperations] = useState<BasePermissionOperation[]>([]);
  const [baseEffect, setBaseEffect] = useState<BasePermissionEffect>("allow");
  const baseOperationChoices = useBaseOperationChoices();
  const [columnKeyword, setColumnKeyword] = useState("");
  const [columnFilter, setColumnFilter] = useState("all");
  const [selectedColumnKeys, setSelectedColumnKeys] = useState<string[]>([]);
  const [conditions, setConditions] = useState<RowConditionGroup>([]);
  const [editingCondition, setEditingCondition] = useState<number>();
  const [legacyGroups, setLegacyGroups] = useState<RowConditionGroup[]>();
  const multipleConditions = conditions.length > 0 || !!legacyGroups;
  const [confirmedFields, setConfirmedFields] = useState<
    Record<string, RowFieldConfirmation & { steps?: RowRelationRecommendation["steps"] }>
  >({});
  const [columnGrants, setColumnGrants] = useState<Record<string, DataPermissionLevel>>({});
  const [maskReload, setMaskReload] = useState(0);
  const [maskRefreshFailed, setMaskRefreshFailed] = useState(false);
  const [subjectType, setSubjectType] = useState<Selector["type"]>("role");
  const [subjectId, setSubjectId] = useState("");
  const [positionLimit, setPositionLimit] = useState<Selector>();
  const [descendants, setDescendants] = useState(false);
  const [editorText, setEditorText] = useState<string>();
  const config = useMemo(() => parseConfig(editorText ?? text), [editorText, text]);
  const rowEditorPage =
    section === "row" && Boolean(manualData && (grantEditorRequest || workspace));
  const storedMapping = config?.objects.find((object) => object.object_type_ref === objectTypeRef);
  const [editorOpen, setEditorOpen] = useState(false);
  const objectMapping =
    storedMapping ??
    (config && model?.published && model.model_version
      ? makeMapping(model, !rowEditorPage)
      : undefined);
  const [originalBinding, setOriginalBinding] = useState<TemplateBinding>();
  const existingRowNamespace =
    editorOpen && section === "row"
      ? config?.templates.find((item) => item.id === originalBinding?.template_id)?.rows?.namespace
      : undefined;
  const mapping =
    objectMapping && existingRowNamespace
      ? { ...objectMapping, namespace: rowNamespace(objectMapping, existingRowNamespace) }
      : objectMapping;
  const [editingManualGrant, setEditingManualGrant] = useState(false);
  const [handledGrantEditorRequest, setHandledGrantEditorRequest] = useState<string>();
  const [grantEditorRequestError, setGrantEditorRequestError] = useState(false);
  const [simpleScope, setSimpleScope] = useState<PermissionScope | "all">("direct_departments");
  const [simpleProperty, setSimpleProperty] = useState<string>();
  const [simpleIdentity, setSimpleIdentity] = useState<DimensionIdentity>("department_id");
  const [simpleMatchMode, setSimpleMatchMode] = useState<"direct" | "relation_path">("direct");
  const [matchEdited, setMatchEdited] = useState(false);
  const [autoFilled, setAutoFilled] = useState(false);
  const [pathPickerOpen, setPathPickerOpen] = useState(false);
  const [simplePathDimension, setSimplePathDimension] = useState<string>();
  const [recommendedPath, setRecommendedPath] = useState<{
    id: string;
    candidate: RowRelationRecommendation;
    contextKey: string;
  }>();
  const [relationNotice, setRelationNotice] = useState(false);
  const sectionTemplates =
    config?.templates.filter((template) =>
      section === "base"
        ? !!template.base_operations?.length
        : section === "row"
          ? !!template.rows
          : !!template.columns,
    ) ?? [];
  const memberSubject =
    subjectType === "department" || subjectType === "organization" || subjectType === "position";
  const allowedIdentities = (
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
      !(identity === "external_user_id" && (memberSubject || !!originalBinding?.limit)) &&
      (mapping?.namespace.source === "local"
        ? !identity.startsWith("external_")
        : identity !== "department_code"),
  );
  const simpleIdentities = allowedIdentities.filter(
    (identity) => simpleScope !== "all" && identityMatchesScope(identity, simpleScope),
  );
  const recommendationInputKey = JSON.stringify([
    objectTypeRef,
    model?.model_version,
    draft?.draft_revision,
    simpleScope,
    mapping?.namespace,
    simpleIdentities,
    subjectType,
    subjectId,
  ]);
  // Only include draft fields used by another row or by the open editor.
  const otherConditions = conditions.filter((_, index) => index !== editingCondition);
  const activePath =
    (!recommendedPath || recommendedPath.contextKey === recommendationInputKey) &&
    (!multipleConditions || editingCondition !== undefined) &&
    simpleMatchMode === "relation_path" &&
    simplePathDimension
      ? confirmedFields[simplePathDimension]
      : undefined;
  const staged =
    mapping && withConditionFields(mapping, otherConditions, confirmedFields, activePath);
  const groupFieldIncompatible = staged?.conflict;
  const effectiveMapping = staged?.mapping;
  const limit =
    subjectType === "position"
      ? positionLimit
      : originalBinding?.subject.type === "position"
        ? undefined
        : originalBinding?.limit;
  const directType =
    (!multipleConditions || editingCondition !== undefined) &&
    simpleProperty &&
    model?.properties[simpleProperty]?.type;
  const simpleRow =
    effectiveMapping &&
    simpleScope !== "all" &&
    simpleProperty &&
    model?.properties[simpleProperty]?.exact_filterable &&
    (directType === "string" || directType === "integer") &&
    simpleIdentities.includes(simpleIdentity)
      ? directRowRule(effectiveMapping, simpleScope, simpleProperty, simpleIdentity, directType)
      : undefined;
  const relationDimension = simplePathDimension
    ? effectiveMapping?.dimensions[simplePathDimension]
    : undefined;
  const currentCondition =
    simpleScope === "all" || (multipleConditions && editingCondition === undefined)
      ? undefined
      : simpleMatchMode === "direct"
        ? simpleRow?.rows.groups[0][0]
        : !effectiveMapping?.mixed_source &&
            relationDimension?.relation_path &&
            simplePathDimension &&
            simpleIdentities.includes(relationDimension.identity)
          ? { dimension: simplePathDimension, scope: simpleScope }
          : undefined;
  const currentConditions = conditions.map((item, index) =>
    index === editingCondition
      ? (currentCondition ?? {
          ...item,
          dimension: "",
          scope: simpleScope === "all" ? item.scope : simpleScope,
        })
      : item,
  );
  const activeGroups =
    legacyGroups ??
    (conditions.length ? [currentConditions] : currentCondition ? [[currentCondition]] : []);
  const ruleMapping = simpleRow?.mapping ?? effectiveMapping;
  const duplicateCondition = currentConditions.some(
    (item, index) =>
      item.dimension &&
      currentConditions
        .slice(0, index)
        .some((other) => other.dimension === item.dimension && other.scope === item.scope),
  );
  const customRows: PermissionTemplate["rows"] =
    section !== "row" || !ruleMapping || duplicateCondition
      ? undefined
      : !multipleConditions && simpleScope === "all"
        ? { all_data: true }
        : buildGroupedRowRule(ruleMapping, activeGroups, memberSubject || !!originalBinding?.limit);
  const usesOrganization =
    !!mapping &&
    (subjectType === "organization" ||
      limit?.type === "organization" ||
      (section === "row" &&
        (multipleConditions
          ? activeGroups.some((group) =>
              group.some((item) => item.scope === "member_organizations"),
            )
          : simpleScope === "member_organizations")));
  const hasOrganizationRoots = Object.keys(mapping?.namespace.organization_roots ?? {}).length > 0;
  const missingOrganizationRoots = usesOrganization && !hasOrganizationRoots;
  const setColumnLevels = (names: string[], level: DataPermissionLevel | "no_grant") => {
    setColumnGrants((current) => {
      const next = { ...current };
      for (const name of names) {
        if (level === "no_grant") delete next[name];
        else next[name] = level;
      }
      return next;
    });
  };
  const customColumns =
    section === "column" && Object.keys(columnGrants).length
      ? { properties: columnGrants }
      : undefined;
  const clearingColumns = section === "column" && !!originalBinding && !customColumns;
  const invalidMasksFor = (levels: typeof columnGrants) =>
    Object.keys(model?.all_properties ?? {}).filter(
      (name) => levels[name] === "masked" && !model?.all_properties?.[name]?.maskable,
    );
  const invalidColumnMasks = invalidMasksFor(columnGrants);
  const savedMapping = draft?.configuration.objects.find(
    (object) => object.object_type_ref === objectTypeRef,
  );
  const pendingFields =
    rowEditorPage && ruleMapping && (multipleConditions || simpleMatchMode === "relation_path")
      ? rowFieldsNeedingConfirmation(
          ruleMapping,
          activeGroups,
          savedMapping,
          confirmedFields,
          model,
        ).filter(({ id }) => !simpleRow || id !== currentCondition?.dimension)
      : [];
  const incompatibleFields =
    rowEditorPage &&
    activeGroups?.some((group) =>
      group.some(({ dimension }) => {
        const field = ruleMapping?.dimensions[dimension];
        return field && !allowedIdentities.includes(field.identity);
      }),
    );
  const incompleteIdentitySource =
    section !== "base" &&
    mapping?.namespace.source === "sso" &&
    (!mapping.namespace.provider_id ||
      !mapping.namespace.system_key ||
      !mapping.namespace.organization);
  const matchIdentity =
    simpleMatchMode === "direct" ? simpleIdentity : (relationDimension?.identity ?? simpleIdentity);
  const departmentMatch =
    rowEditorPage &&
    !fixedRule &&
    (!multipleConditions || editingCondition !== undefined) &&
    !incompleteIdentitySource &&
    (simpleScope === "direct_departments" || simpleScope === "department_descendants") &&
    (matchIdentity === "department_id" ||
      matchIdentity === "external_department_id" ||
      matchIdentity === "department_code")
      ? matchIdentity
      : undefined;
  const organizationScope =
    rowEditorPage &&
    !fixedRule &&
    (!multipleConditions || editingCondition !== undefined) &&
    !incompleteIdentitySource &&
    simpleScope === "member_organizations";
  const userDepartmentMatch = subjectType === "user" && subjectId ? departmentMatch : undefined;
  const userOrganizationMatch = subjectType === "user" && !!subjectId && organizationScope;
  const checkUserOrganizations =
    rowEditorPage &&
    !fixedRule &&
    subjectType === "user" &&
    !!subjectId &&
    hasOrganizationRoots &&
    !incompleteIdentitySource;
  const departmentValues = useDepartmentMatchValues(
    userDepartmentMatch || userOrganizationMatch || checkUserOrganizations ? subjectId : undefined,
    mapping?.namespace,
    userOrganizationMatch ? "organization_id" : (userDepartmentMatch ?? "department_id"),
    checkUserOrganizations,
  );
  const matchedOrganization =
    Array.isArray(departmentValues) && departmentValues.some((item) => !!item.organizationId);
  const showOrganizationScope = subjectType === "user" ? matchedOrganization : hasOrganizationRoots;
  const unavailableOrganizationRule =
    rowEditorPage &&
    usesOrganization &&
    (subjectType === "user" ? !matchedOrganization : !showOrganizationScope);
  const checkingOrganization = checkUserOrganizations && !departmentValues;
  const missingDepartment =
    !!userDepartmentMatch && Array.isArray(departmentValues) && !departmentValues.length;
  const departmentPending = !!userDepartmentMatch && !departmentValues;
  const customValid =
    section === "base"
      ? baseOperations.length > 0
      : section === "row"
        ? !!customRows &&
          !legacyGroups &&
          !groupFieldIncompatible &&
          !departmentPending &&
          !missingDepartment
        : !!customColumns;
  const currentRule = workspace
    ? JSON.stringify([
        multipleConditions
          ? activeGroups
          : [
              simpleScope,
              simpleProperty,
              simpleIdentity,
              simpleMatchMode,
              simplePathDimension,
              simpleMatchMode === "relation_path" && relationPath.start_object_type_id,
              simpleMatchMode === "relation_path" && relationPath.edges,
            ],
        columnGrants,
        baseEffect,
        baseOperations,
      ])
    : "";
  const changingRule = workspace && editorOpen && (originalBinding || !fixedRule);
  useEffect(() => {
    if (changingRule && initialRule === undefined) setInitialRule(currentRule);
  }, [changingRule, initialRule, currentRule]);
  const dirty =
    (!workspace || workspace.editing) &&
    editorOpen &&
    ((!!editorText && editorText !== text) ||
      (!!changingRule && initialRule !== undefined && currentRule !== initialRule) ||
      (!!workspace && !changingRule && !!manualBase?.dirty));
  const hasChanges = dirty && (!autoFilled || matchEdited || multipleConditions);
  useEffect(() => onDirtyChange(hasChanges), [hasChanges, onDirtyChange]);
  useEffect(() => {
    if (section === "column") onColumnModelChange?.(model);
  }, [section, model, onColumnModelChange]);
  useEffect(() => {
    if (section !== "column" || !onColumnDepartmentScopesChange) return;
    const scopes = new Map<string, Set<boolean>>();
    const templates = new Set(
      published?.configuration.templates
        .filter((item) => item.columns && !item.stopped)
        .map((item) => item.id),
    );
    for (const binding of published?.configuration.bindings ?? []) {
      if (
        binding.subject.type !== "department" ||
        binding.namespace?.source === "sso" ||
        binding.limit ||
        !binding.object_type_refs.includes(objectTypeRef) ||
        !templates.has(binding.template_id)
      )
        continue;
      const options = scopes.get(binding.subject.id) ?? new Set<boolean>();
      options.add(!!binding.subject.descendants);
      scopes.set(binding.subject.id, options);
    }
    onColumnDepartmentScopesChange(scopes);
  }, [section, objectTypeRef, published, onColumnDepartmentScopesChange]);
  useEffect(() => {
    if (draft) setText(serialize(draft.configuration));
    setEditorText(undefined);
    setEditorOpen(false);
    setInitialRule(undefined);
  }, [discardNonce, draft, recipient?.type, recipient?.id]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    void Promise.all([
      getDataPermissionDraft(controller.signal),
      getPublishedDataPermissions(controller.signal, objectTypeRef),
      getDataPermissionModel(objectTypeRef, controller.signal),
    ])
      .then(([next, active, schema]) => {
        if (controller.signal.aborted) return;
        setDraft(next);
        setPublished(active);
        setModel(schema);
        setText(serialize(next.configuration));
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
    if (!maskRevision || section !== "column") return;
    const controller = new AbortController();
    setMaskRefreshFailed(false);
    void getDataPermissionModel(objectTypeRef, controller.signal).then(
      (next) => {
        if (!controller.signal.aborted) setModel(next);
      },
      () => {
        if (!controller.signal.aborted) setMaskRefreshFailed(true);
      },
    );
    return () => controller.abort();
  }, [maskRevision, maskReload, objectTypeRef, section]);
  useEffect(() => {
    if (section !== "row") return;
    let active = true;
    setRelationLoadFailed(false);
    void loadNetworkSchema(networkId, { includeRelationJoins: section === "row" }).then(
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
  }, [networkId, relationRetry, section]);
  // Use the source object's published labels for saved rules and the open path.
  const sourceIds = new Set<string>();
  if (section === "row" && mapping && config) {
    if (simpleMatchMode === "relation_path" && relationPath.start_object_type_id)
      sourceIds.add(relationPath.start_object_type_id);
    const selectedBindings = config.bindings.filter(
      (binding) =>
        binding.object_type_refs.includes(objectTypeRef) &&
        (binding.id === originalBinding?.id ||
          (recipient?.id === binding.subject.id && recipient.type === binding.subject.type)),
    );
    for (const binding of selectedBindings) {
      const template = sectionTemplates.find((item) => item.id === binding.template_id);
      for (const { dimension } of template?.rows?.groups?.flat() ?? []) {
        const path = mapping.dimensions[dimension]?.relation_path;
        if (path) sourceIds.add(path.start_object_type_id);
      }
    }
  }
  const sourceKey = JSON.stringify([...sourceIds].sort());
  useEffect(() => {
    if (section !== "row") return;
    const controller = new AbortController();
    const ids = JSON.parse(sourceKey) as string[];
    for (const id of ids) {
      const ref = `${networkId}/${id}`;
      void getDataPermissionModel(ref, controller.signal, { skipErrorToast: true }).then(
        (next) => {
          if (!controller.signal.aborted && next.object_type_ref === ref)
            setSourceModels((current) => ({ ...current, [id]: next }));
        },
        () => {
          if (!controller.signal.aborted) setRelationLoadFailed(true);
        },
      );
    }
    return () => controller.abort();
  }, [networkId, section, sourceKey, relationRetry, draftRevision]);
  const edit = (next: DataPermissionConfiguration) => {
    if (editorOpen) setEditorText(serialize(next));
    else {
      setText(serialize(next));
    }
  };
  const replaceMapping = (next: ObjectMapping) => {
    if (!config) return;
    if (
      simplePathDimension &&
      !confirmedFields[simplePathDimension] &&
      !next.dimensions[simplePathDimension]
    )
      setSimplePathDimension(undefined);
    edit({
      ...config,
      objects: [
        ...config.objects.filter((object) => object.object_type_ref !== objectTypeRef),
        next,
      ],
    });
  };
  const closeEditor = () => {
    setEditorOpen(false);
    setEditorText(undefined);
    if (grantEditorRequest) onGrantEditorRequestChange?.();
  };
  const directMatches = (scope: PermissionScope | "all") => {
    if (!mapping) return { mapped: [], named: [] };
    return rowMatchFields(
      {
        namespace: mapping.namespace,
        dimensions:
          savedMapping && sameRowIdentityNamespace(savedMapping.namespace, mapping.namespace)
            ? savedMapping.dimensions
            : {},
      },
      model,
      scope,
    );
  };
  const openEditor = (original?: TemplateBinding, manualRecipient?: GrantRecipient) => {
    setEditorText(text);
    setInitialRule(undefined);
    setEditorError(undefined);
    setEditorOpen(true);
    setOriginalBinding(original);
    setMatchEdited(!!original);
    setAutoFilled(false);
    setPathPickerOpen(false);
    setEditingManualGrant(!!manualRecipient);
    setFixedRule(!original && manualRecipient?.type !== "department");
    if (!workspace && manualData && !original && manualRecipient?.type !== "department")
      manualData.selectSubject(manualRecipient);
    setSubjectType(
      original?.subject.type ??
        manualRecipient?.type ??
        (canWriteManualUser ? "user" : canWriteManualRole ? "role" : "department"),
    );
    setSubjectId(original?.subject.id ?? manualRecipient?.id ?? "");
    if (section === "base" && !original) manualBase?.selectSubject(manualRecipient);
    setPositionLimit(original?.subject.type === "position" ? original.limit : undefined);
    setDescendants(
      original?.subject.descendants ??
        (manualRecipient?.type === "department" && manualRecipient.descendants),
    );
    setColumnKeyword("");
    setColumnFilter("all");
    setSelectedColumnKeys([]);
    setBaseOperations([]);
    setBaseEffect("allow");
    setColumnGrants({});
    setConditions([]);
    setEditingCondition(undefined);
    setLegacyGroups(undefined);
    setConfirmedFields({});
    setRelationPath({
      start_object_type_id: "",
      start_property: "",
      start_type: "string",
      edges: [{ relation_type_id: "", direction: "forward" }],
    });
    setDimensionProperty(undefined);
    setSimpleScope("direct_departments");
    if (section === "row") recommendSimpleMatch("direct_departments");
    setRecommendedPath(undefined);
    setRelationNotice(false);
    const previousTemplate = config?.templates.find((item) => item.id === original?.template_id);
    if (!previousTemplate) return;
    setBaseOperations(previousTemplate.base_operations ?? []);
    setBaseEffect(previousTemplate.base_effect ?? "allow");
    setColumnGrants(previousTemplate.columns?.properties ?? {});
    if (section !== "row") return;
    if (previousTemplate.rows?.namespace && objectMapping) {
      const namespace = rowNamespace(objectMapping, previousTemplate.rows.namespace);
      const confirmed: Record<string, RowFieldConfirmation> = {};
      for (const group of previousTemplate.rows.groups ?? []) {
        for (const { dimension: id } of group) {
          const dimension = objectMapping.dimensions[id];
          if (dimension) confirmed[id] = { id, dimension, namespace };
        }
      }
      setConfirmedFields(confirmed);
    }
    if (previousTemplate.rows?.all_data) {
      setSimpleScope("all");
    } else if (previousTemplate.rows?.groups?.length) {
      const groups = previousTemplate.rows.groups;
      if (groups.length === 1 && groups[0].length === 1) {
        const condition = groups[0][0];
        const dimension = mapping?.dimensions[condition.dimension];
        setSimpleScope(condition.scope);
        if (!dimension) {
          setSimpleProperty(undefined);
          setConditions(groups[0]);
        }
        if (dimension) {
          setSimpleMatchMode(dimension.relation_path ? "relation_path" : "direct");
          setSimpleProperty(dimension.relation_path ? undefined : dimension.property);
          setSimpleIdentity(dimension.identity);
          if (dimension.relation_path) {
            setSimplePathDimension(condition.dimension);
            setRelationPath(dimension.relation_path);
            setDimensionProperty(dimension.property);
          }
        }
      } else {
        if (groups.length > 1) setLegacyGroups(groups);
        else setConditions(groups[0]);
      }
    }
  };
  const openAuthorization = (original?: TemplateBinding, manualRecipient?: GrantRecipient) => {
    if (onGrantEditorRequestChange) {
      setListOpen(false);
      onGrantEditorRequestChange(
        original
          ? `auto:${original.id}`
          : manualRecipient
            ? `manual:${manualRecipient.type === "department" && manualRecipient.descendants ? "department-tree" : manualRecipient.type}:${manualRecipient.id}`
            : "new",
      );
    } else {
      openEditor(original, manualRecipient);
    }
  };
  const matchingBindings =
    recipient && config
      ? config.bindings.filter(
          (binding) =>
            binding.object_type_refs.includes(objectTypeRef) &&
            sectionTemplates.some((template) => template.id === binding.template_id) &&
            binding.subject.type === recipient.type &&
            binding.subject.id === recipient.id &&
            (recipient.type !== "department" ||
              (binding.namespace?.source !== "sso" &&
                !!binding.subject.descendants === recipient.descendants)) &&
            !binding.limit,
        )
      : [];
  const openWorkspaceEditor = (
    automatic = section !== "base" &&
      (recipient?.type === "department" || (section === "row" && matchingBindings.length > 0)),
    binding?: TemplateBinding,
  ) => {
    if (!recipient) return;
    const original = automatic ? (binding ?? matchingBindings[0]) : undefined;
    openEditor(original, recipient);
    setFixedRule(!automatic);
  };
  const initializeGrantEditor = useEffectEvent(() => {
    if (workspace) {
      if (loading || !config || !model || !recipient || (manualBase && !manualBase.ready)) return;
      setGrantEditorRequestError(false);
      if (!mapping) {
        setGrantEditorRequestError(true);
        return;
      }
      const savedBinding = matchingBindings.find((item) => item.id === savedBindingId);
      if (savedBinding) openWorkspaceEditor(true, savedBinding);
      else openWorkspaceEditor();
      setSavedBindingId(undefined);
      return;
    }
    if (!onGrantEditorRequestChange) return;
    if (!grantEditorRequest) {
      if (handledGrantEditorRequest) {
        setHandledGrantEditorRequest(undefined);
        setGrantEditorRequestError(false);
        setEditorOpen(false);
        setEditorText(undefined);
      }
      return;
    }
    if (loading || !config || !model || handledGrantEditorRequest === grantEditorRequest) return;
    if (grantEditorRequest.startsWith("manual:") && manualBase && !manualBase.ready) return;
    setHandledGrantEditorRequest(grantEditorRequest);
    setGrantEditorRequestError(false);
    if (!mapping) {
      setGrantEditorRequestError(true);
      return;
    }
    if (grantEditorRequest === "new") {
      openEditor();
      return;
    }
    if (grantEditorRequest.startsWith("auto:")) {
      const binding = config.bindings.find(
        (item) =>
          item.id === grantEditorRequest.slice(5) &&
          item.object_type_refs.includes(objectTypeRef) &&
          sectionTemplates.some((template) => template.id === item.template_id),
      );
      if (binding) {
        openEditor(binding);
        return;
      }
    }
    if (grantEditorRequest.startsWith("manual:")) {
      const [, type, ...idParts] = grantEditorRequest.split(":");
      const id = idParts.join(":");
      if (
        section === "base" &&
        (type === "department" || type === "department-tree") &&
        manualRows.some((row) => row.id === grantEditorRequest)
      ) {
        openEditor(undefined, {
          type: "department",
          id,
          descendants: type === "department-tree",
        });
        return;
      }
      if (
        (type === "user" || type === "role") &&
        (manualData || manualRows.some((row) => row.subjectType === type && row.subjectId === id))
      ) {
        openEditor(undefined, { type, id });
        return;
      }
    }
    setGrantEditorRequestError(true);
  });
  useEffect(() => {
    initializeGrantEditor();
    // Effect Events read the current form state without becoming effect dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    grantEditorRequest,
    loading,
    draft,
    manualBase?.ready,
    section,
    objectTypeRef,
    recipient?.type,
    recipient?.id,
    recipientDescendants,
    discardNonce,
  ]);
  const editorBusy = busy || !!manualBase?.busy || !!manualData?.busy;
  useEffect(() => {
    onGrantEditorBusyChange?.(editorBusy);
  }, [editorBusy, onGrantEditorBusyChange, section]);

  const discardRecommendedPath = (notice = false) => {
    if (!recommendedPath) return;
    const id = recommendedPath.id;
    setRecommendedPath(undefined);
    if (simplePathDimension === id) setSimplePathDimension(undefined);
    if (notice) setRelationNotice(true);
  };
  const recommendSimpleMatch = (scope: PermissionScope) => {
    const found = !rowEditorPage && mapping ? recommendRowMatch(mapping, model, scope) : undefined;
    setSimpleMatchMode("direct");
    setDimensionProperty(undefined);
    setSimpleProperty(found?.property);
    setSimpleIdentity(
      found?.identity ??
        (scope === "current_user"
          ? "user_id"
          : scope === "member_organizations"
            ? "organization_id"
            : mapping?.namespace.source === "sso"
              ? "external_department_id"
              : "department_id"),
    );
    setSimplePathDimension(undefined);
    discardRecommendedPath();
    setRelationNotice(false);
  };
  const selectScope = (scope: PermissionScope) => {
    if (scope === simpleScope) return;
    if (multipleConditions && currentCondition && identityMatchesScope(matchIdentity, scope)) {
      setSimpleScope(scope);
      setRecommendedPath(undefined);
      setMatchEdited(true);
      return;
    }
    const apply = () => {
      if (!multipleConditions) {
        setConfirmedFields({});
        setEditorText(text);
      }
      setEditorError(undefined);
      setMatchEdited(false);
      setAutoFilled(false);
      setPathPickerOpen(false);
      setSimpleScope(scope);
      recommendSimpleMatch(scope);
    };
    if (rowEditorPage && !multipleConditions && hasChanges && (matchEdited || customValid)) {
      void modal.confirm({
        title: t("knowledgeNetwork.dataPermissionScopeChangeTitle"),
        content: t("knowledgeNetwork.dataPermissionScopeChangeHint"),
        okText: t("knowledgeNetwork.rowFilterDiscard"),
        cancelText: t("common.cancel"),
        onOk: apply,
      });
    } else apply();
  };
  const describeRule = (template?: PermissionTemplate) => {
    if (!template) return "";
    if (section === "base")
      return [
        t(
          template.base_effect === "deny"
            ? "systemAdmin.objectGrants.effectDeny"
            : "systemAdmin.objectGrants.effectAllow",
        ),
        (template.base_operations ?? [])
          .map((operation) => t(`knowledgeNetwork.dataPermissionBaseOperations.${operation}`))
          .join("、"),
      ].join(" · ");
    if (section === "column")
      return [
        ...Object.entries(template.columns?.properties ?? {}).map(
          ([name, level]) =>
            `${propertyName(name)} · ${t(`knowledgeNetwork.dataPermissionLevels.${level}`)}`,
        ),
      ].join("、");
    if (template.rows?.all_data) return t("knowledgeNetwork.dataPermissionAllRows");
    return (template.rows?.groups ?? [])
      .map((group) =>
        group.map(({ scope }) => t(`knowledgeNetwork.dataPermissionScopes.${scope}`)).join(" + "),
      )
      .join(" / ");
  };
  const rowScopeLabel = (scope: PermissionScope) =>
    t(`knowledgeNetwork.dataPermissionRowScopes.${scope}`, {
      context: subjectType === "user" ? "single" : undefined,
    });
  const recordFieldInfo = (item: ObjectMapping["dimensions"][string], id?: string) => {
    const path = item.relation_path;
    if (!path) return { object: objectName(targetId), field: propertyName(item.property) };
    return {
      object: objectName(path.start_object_type_id),
      field:
        (id ? confirmedFields[id]?.label : undefined) ??
        joinFieldName(path.start_object_type_id, path.start_property),
    };
  };
  const matchingFieldLabel = (item: ObjectMapping["dimensions"][string], id?: string) => {
    const { object, field } = recordFieldInfo(item, id);
    return item.relation_path ? `${object} · ${field}` : field;
  };
  const joinFieldName = (objectId: string, property: string) => {
    if (objectId === targetId) return propertyName(property);
    const sourceModel = sourceModels[objectId];
    if (sourceModel?.object_type_ref === `${networkId}/${objectId}`) {
      return (
        sourceModel.properties[property]?.display_name ||
        sourceModel.all_properties?.[property]?.display_name ||
        property
      );
    }
    return property;
  };
  const matchingField = (name: string) => {
    const item = mapping?.dimensions[name];
    if (!item) return `${dimensionLabel(name)} · ${t("knowledgeNetwork.dataPermissionUnmapped")}`;
    return matchingFieldLabel(item, name);
  };
  const commitAuthorization = async (
    change: Omit<
      BaseAuthorizationChange,
      "expected_draft_revision" | "expected_published_revision" | "object_type_ref"
    >,
  ) => {
    if (!draft || !published) return false;
    setBusy(true);
    setEditorError(undefined);
    setOperationError(undefined);
    try {
      const result = await applyBaseAuthorization(
        {
          expected_draft_revision: draft.draft_revision,
          expected_published_revision: published.published_revision,
          object_type_ref: objectTypeRef,
          section,
          ...change,
        },
        draft,
        published,
      );
      if (workspace) setSavedBindingId(change.binding?.id);
      setDraft(result.draft);
      setPublished(result.published);
      setText(serialize(result.draft.configuration));
      closeEditor();
      workspace?.onFinish();
      if (workspace && section === "base") await workspace.onBaseSaved();
      if (workspace && section === "column") workspace.onColumnSaved();
      message.success(
        t(
          change.binding
            ? "knowledgeNetwork.dataPermissionBaseApplied"
            : "knowledgeNetwork.dataPermissionBaseRevoked",
        ),
      );
      return true;
    } catch (error) {
      const description = dataPermissionValidationMessage(error);
      if (editorOpen) setEditorError(description);
      else setOperationError(description);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const buildAuthorizationChange = () => {
    if (
      !config ||
      !ruleMapping ||
      !subjectId.trim() ||
      missingOrganizationRoots ||
      unavailableOrganizationRule ||
      invalidColumnMasks.length
    )
      return;
    if (incompatibleFields || pendingFields.length || !customValid) return;
    const nextMapping = objectMapping
      ? { ...ruleMapping, namespace: objectMapping.namespace }
      : ruleMapping;
    const originalTemplate = config.templates.find(
      (item) => item.id === originalBinding?.template_id,
    );
    // Store each grant independently, including the untouched parts of older combined grants.
    const template: PermissionTemplate = {
      id: randomUUID(),
      local_only: true,
      stopped: originalTemplate?.stopped,
      name: "",
      rows: section === "row" ? customRows : originalTemplate?.rows,
      columns: section === "column" ? customColumns : originalTemplate?.columns,
      base_operations: section === "base" ? baseOperations : originalTemplate?.base_operations,
      base_effect:
        section === "base"
          ? baseEffect === "deny"
            ? baseEffect
            : undefined
          : originalTemplate?.base_effect,
    };
    if (section === "row" && template.rows && !template.rows.all_data && existingRowNamespace) {
      template.rows = { ...template.rows, namespace: existingRowNamespace };
    }
    template.name = describeRule(template).slice(0, 100);
    const member =
      subjectType === "department" || subjectType === "organization" || subjectType === "position";
    const recipientDirectory =
      subjectType === "department"
        ? (originalBinding?.namespace ?? { source: "local" as const })
        : nextMapping.namespace;
    const { source, provider_id, system_key, organization } = recipientDirectory;
    const nextBinding: TemplateBinding = {
      id:
        section !== "base" && originalBinding?.object_type_refs.length === 1
          ? originalBinding.id
          : randomUUID(),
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
    if (
      !draft ||
      JSON.stringify(config.bindings) !== JSON.stringify(draft.configuration.bindings)
    ) {
      setEditorError(t("knowledgeNetwork.dataPermissionBaseMappingPending"));
      return;
    }
    return {
      original_binding_id: originalBinding?.id,
      mapping: nextMapping,
      binding: nextBinding,
      template,
      section,
    };
  };
  if (loading) return workspace ? workspace.renderLayout(null, <Spin />) : <Spin />;
  if (failed || !draft || !published || !model) {
    const failedContent = (
      <Space direction="vertical" style={{ width: "100%" }}>
        <Alert type="warning" message={t("knowledgeNetwork.dataPermissionLoadFailed")} />
        {grantEditorRequest && (
          <Drawer open title={grantTitle} onClose={closeEditor}>
            <Alert type="warning" message={t("knowledgeNetwork.dataPermissionLoadFailed")} />
          </Drawer>
        )}
        <PermissionRuleList
          toolbarActions={
            <AppButton
              type="primary"
              disabled={!canWriteManualUser && !canWriteManualRole}
              onClick={onAddManual}
            >
              {t("knowledgeNetwork.dataPermissionAddAuthorization")}
            </AppButton>
          }
          section={section}
          objectTypeRef={objectTypeRef}
          automaticRows={[]}
          baseRows={manualRows}
          operationLabel={manualBase?.operationLabel}
          manualRevision={manualRevision}
          onEditManual={onEditManual}
          canWriteUser={canWriteManualUser}
          canWriteRole={canWriteManualRole}
          propertyName={propertyName}
          users={users}
        />
      </Space>
    );
    return workspace ? workspace.renderLayout(null, failedContent) : failedContent;
  }
  const editable = canWrite && !busy && Boolean(config);
  const unifiedBase = section === "base" && !!manualBase;
  const unifiedEditor = unifiedBase || !!manualData;
  const directBaseGrant =
    unifiedBase &&
    !originalBinding &&
    (((subjectType === "user" || subjectType === "department") &&
      (canWriteManualUser || !!workspace)) ||
      (subjectType === "role" && (canWriteManualRole || !!workspace)));
  const canWriteFixed =
    subjectType === "user" ? canWriteManualUser : subjectType === "role" && canWriteManualRole;
  const directDataGrant =
    !!manualData &&
    !originalBinding &&
    fixedRule &&
    (canWriteFixed ||
      ((section === "column" || !!workspace) &&
        (subjectType === "user" || subjectType === "role")));
  const directGrant = directBaseGrant || directDataGrant;
  const grantBusy = busy || !!manualBase?.busy || !!manualData?.busy;
  const recipientLocked = !!originalBinding;
  const platformDepartment = subjectType === "department";
  const canChooseSubject =
    !recipientLocked &&
    !editingManualGrant &&
    !grantBusy &&
    (editable || (unifiedEditor && !originalBinding && (canWriteManualUser || canWriteManualRole)));
  const resetRowMatch = (namespace?: ObjectMapping["namespace"], scope = simpleScope) => {
    setSimpleProperty(undefined);
    setSimplePathDimension(undefined);
    setRecommendedPath(undefined);
    setRelationNotice(false);
    setConfirmedFields({});
    setConditions([]);
    setEditingCondition(undefined);
    setLegacyGroups(undefined);
    setMatchEdited(false);
    setAutoFilled(false);
    const fields = namespace
      ? rowMatchFields({ namespace, dimensions: {} }, model, scope)
      : undefined;
    setSimpleMatchMode(
      !fields?.named.length && !objectMapping?.mixed_source ? "relation_path" : "direct",
    );
    setSimpleIdentity(
      scope === "member_organizations"
        ? "organization_id"
        : scope === "current_user"
          ? "user_id"
          : namespace?.source === "sso"
            ? "external_department_id"
            : "department_id",
    );
  };
  const chooseSubjectId = (id?: string) => {
    const apply = () => {
      if (subjectId !== id && simpleScope === "member_organizations") {
        setSimpleScope("direct_departments");
        resetRowMatch(mapping?.namespace, "direct_departments");
      }
      setSubjectId(id ?? "");
      if (!originalBinding && (subjectType === "user" || subjectType === "role")) {
        const recipient = id ? { type: subjectType, id } : undefined;
        manualBase?.selectSubject(recipient);
        manualData?.selectSubject(recipient);
      }
    };
    if (manualData) manualData.beforeChange(apply);
    else apply();
  };
  const selectMemberSubject = (id: string) => {
    const namespace = mapping?.namespace;
    setSubjectId(id);
    if (directBaseGrant && subjectType === "department") {
      manualBase.selectSubject(id ? { type: "department", id, descendants } : undefined);
    }
    if (subjectType === "organization") {
      const original = originalBinding?.subject;
      const originalNamespace = originalBinding?.namespace;
      const sameOriginal =
        original?.type === "organization" &&
        original.id === id &&
        originalNamespace?.source === namespace?.source &&
        originalNamespace?.provider_id === namespace?.provider_id &&
        originalNamespace?.system_key === namespace?.system_key &&
        originalNamespace?.organization === namespace?.organization;
      setDescendants(sameOriginal ? Boolean(original.descendants) : true);
    }
  };
  const exactFields = Object.entries(model.properties)
    .filter(
      ([, property]) =>
        property.exact_filterable && (property.type === "string" || property.type === "integer"),
    )
    .map(([name, property]) => ({ value: name, label: property.display_name || name }));
  const matchingSystemName = mapping?.namespace.system_key;
  const baseRulesFor = (template?: PermissionTemplate, bindingId?: string) =>
    section === "base"
      ? template?.base_operations?.map((operation) => ({
          operation,
          effect: template.base_effect ?? "allow",
          source: bindingId ? published.base_grant_sources?.[bindingId]?.[operation] : undefined,
        }))
      : undefined;
  const dataRulesFor = (
    binding: TemplateBinding,
    template?: PermissionTemplate,
    pending = false,
  ) => {
    if (section === "base" || !template) return;
    const source = pending ? undefined : published.data_grant_sources?.[binding.id]?.[section];
    const metadata = {
      source: t("knowledgeNetwork.dataPermissionScopedGrant", {
        subject: t(`knowledgeNetwork.dataPermissionSubjects.${binding.subject.type}`),
      }),
      actor: source?.created_by,
      createdAt: source?.created_at,
      grantId: binding.id,
    };
    if (section === "column") {
      return [
        ...Object.entries(template.columns?.properties ?? {}).map(([name, level]) => ({
          ...metadata,
          denied: level === "none",
          label: propertyName(name),
          result: t(`knowledgeNetwork.dataPermissionLevels.${level}`),
        })),
      ];
    }
    const result = t("systemAdmin.objectGrants.effect.allow");
    if (template.rows?.all_data)
      return [{ ...metadata, label: t("knowledgeNetwork.dataPermissionAllRows"), result }];
    return template.rows?.groups?.map((group) => ({
      ...metadata,
      label: [
        template.rows?.namespace?.system_key,
        group
          .map(({ dimension, scope }) => `${matchingField(dimension)} · ${rowScopeLabel(scope)}`)
          .join(` ${t("knowledgeNetwork.dataPermissionConditionsAnd")} `),
      ]
        .filter(Boolean)
        .join(" · "),
      result,
    }));
  };
  const subjectDetail = (row: TemplateBinding) => {
    if (row.subject.type === "user") return row.subject.id;
    if (row.subject.type === "organization")
      return t(
        row.subject.descendants
          ? "knowledgeNetwork.dataPermissionOrganizationAllMembers"
          : "knowledgeNetwork.dataPermissionOrganizationRootMembers",
      );
    if (row.subject.type !== "department") return;
    return [
      row.namespace?.source === "sso"
        ? row.namespace.system_key
        : t("knowledgeNetwork.dataPermissionLocal"),
      t(
        row.subject.descendants
          ? "knowledgeNetwork.dataPermissionDescendants"
          : "knowledgeNetwork.dataPermissionDirectMembers",
      ),
    ]
      .filter(Boolean)
      .join(" · ");
  };
  const getActiveRules = () =>
    section === "base"
      ? []
      : published.configuration.bindings.filter((binding) => {
          if (!binding.object_type_refs.includes(objectTypeRef)) return false;
          const template = published.configuration.templates.find(
            (item) => item.id === binding.template_id,
          );
          return !template?.stopped && (section === "row" ? template?.rows : template?.columns);
        });
  const confirmAuthorization = async () => {
    if (clearingColumns && originalBinding) {
      deleteAuthorization(originalBinding.id);
      return;
    }
    const change = buildAuthorizationChange();
    if (!change) return;

    await commitAuthorization(change);
  };
  const deleteAuthorization = (id: string) => {
    const activeRules = getActiveRules();
    const lastRule = activeRules.length === 1 && activeRules[0].id === id;
    void modal.confirm({
      title: t("knowledgeNetwork.dataPermissionDeleteAuthorization"),
      content: t(
        section === "base"
          ? "knowledgeNetwork.dataPermissionDeleteBaseAuthorizationHint"
          : section === "row" && lastRule
            ? "knowledgeNetwork.dataPermissionDeleteLastRowHint"
            : "knowledgeNetwork.dataPermissionDeleteDataAuthorizationHint",
      ),
      onOk: () => commitAuthorization({ original_binding_id: id }),
    });
  };
  const activeBindings =
    config?.bindings.filter(
      (binding) =>
        binding.object_type_refs.includes(objectTypeRef) &&
        sectionTemplates.some((template) => template.id === binding.template_id),
    ) ?? [];
  const publishedMapping = published.configuration.objects.find(
    (item) => item.object_type_ref === objectTypeRef,
  );
  const automaticRows: PermissionListRow[] = activeBindings.map((row) => {
    const template = sectionTemplates.find((item) => item.id === row.template_id);
    const activeBinding = published.configuration.bindings.find(
      (binding) => binding.id === row.id && binding.object_type_refs.includes(objectTypeRef),
    );
    const publishedTemplate = published.configuration.templates.find(
      (item) => item.id === row.template_id,
    );
    const baseRule = (item?: PermissionTemplate) =>
      item && {
        operations: item.base_operations,
        effect: item.base_effect ?? "allow",
        stopped: !!item.stopped,
      };
    const sectionSnapshot = (item?: ObjectMapping, rule?: PermissionTemplate) => {
      if (!item) return undefined;
      if (section === "base") {
        return row.subject.type === "organization" || row.limit?.type === "organization"
          ? { roots: item.namespace.organization_roots }
          : undefined;
      }
      if (section === "row")
        return {
          namespace: rowNamespace(item, rule?.rows?.namespace),
          model: item.model_version,
          mixed: item.mixed_source,
          filters: item.namespace_filters,
          dimensions: [
            ...new Set((rule?.rows?.groups ?? []).flat().map((condition) => condition.dimension)),
          ]
            .sort()
            .map((name) => [name, item.dimensions[name]]),
        };
      return {
        namespace: item.namespace,
        model: item.model_version,
      };
    };
    const sectionRule = (item?: PermissionTemplate) =>
      section === "base"
        ? baseRule(item)
        : item && { rule: section === "row" ? item.rows : item.columns, stopped: !!item.stopped };
    const pending =
      JSON.stringify(activeBinding && { ...activeBinding, object_type_refs: [objectTypeRef] }) !==
        JSON.stringify({ ...row, object_type_refs: [objectTypeRef] }) ||
      JSON.stringify(sectionRule(publishedTemplate)) !== JSON.stringify(sectionRule(template)) ||
      JSON.stringify(sectionSnapshot(publishedMapping, publishedTemplate)) !==
        JSON.stringify(sectionSnapshot(storedMapping, template));
    // A historical binding can cover several operations and objects. Replace
    // only this object's slice, leaving any other consumers on the old template.
    const removeOperation =
      editable &&
      !pending &&
      storedMapping &&
      template &&
      !template.stopped &&
      !template.rows &&
      !template.columns &&
      template.base_operations?.length
        ? async (operation: string) => {
            const remaining = template.base_operations?.filter((item) => item !== operation);
            if (!remaining || remaining.length === template.base_operations?.length) return false;
            if (!remaining.length) return commitAuthorization({ original_binding_id: row.id });
            const nextTemplate = {
              ...template,
              id: randomUUID(),
              local_only: true,
              base_operations: remaining,
            };
            return commitAuthorization({
              original_binding_id: row.id,
              mapping: storedMapping,
              binding: {
                ...row,
                id: row.object_type_refs.length === 1 ? row.id : randomUUID(),
                object_type_refs: [objectTypeRef],
                template_id: nextTemplate.id,
              },
              template: nextTemplate,
            });
          }
        : undefined;
    const grant: PermissionListRow = {
      id: `automatic:${row.id}`,
      subjectType: row.subject.type,
      subjectId: row.subject.id,
      departmentDirectory: row.subject.type === "department" ? row.namespace : undefined,
      includeDescendants: row.subject.descendants,
      subject: (
        <PermissionRecipientLabel
          subject={row.subject}
          source={row.namespace?.source}
          namespace={row.namespace}
          showType={false}
        />
      ),
      subjectDetail: subjectDetail(row),
      subjectLimit: row.limit && (
        <PermissionRecipientLabel
          subject={row.limit}
          source={row.namespace?.source}
          namespace={row.namespace}
        />
      ),
      baseRules: baseRulesFor(template, pending ? undefined : row.id),
      rule: (
        <>
          {section === "row" &&
            (template?.rows?.groups?.length ?? 0) > 1 &&
            t("knowledgeNetwork.rowFilterConditionGroupOr")}
          {pending && <Tag color="orange">{t("knowledgeNetwork.dataPermissionBasePending")}</Tag>}
          {template?.stopped ? <Tag>{t("knowledgeNetwork.dataPermissionStopped")}</Tag> : null}
        </>
      ),
      dataRules: dataRulesFor(row, template, pending),
      actions: (
        <Space>
          {section === "base" && manualBase && (
            <AppButton
              type="link"
              onClick={() => manualBase.viewBinding(row.id, grant, removeOperation)}
            >
              {t("common.viewDetails")}
            </AppButton>
          )}
          <AppButton type="link" disabled={!editable} onClick={() => openAuthorization(row)}>
            {t("common.edit")}
          </AppButton>
          <AppButton
            type="link"
            danger
            disabled={!editable}
            onClick={() => deleteAuthorization(row.id)}
          >
            {t("common.delete")}
          </AppButton>
        </Space>
      ),
    };
    return grant;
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
    const removedGrant: PermissionListRow = {
      id: `removed:${binding.id}`,
      subjectType: binding.subject.type,
      subjectId: binding.subject.id,
      departmentDirectory: binding.subject.type === "department" ? binding.namespace : undefined,
      subject: (
        <PermissionRecipientLabel
          subject={binding.subject}
          source={binding.namespace?.source}
          namespace={binding.namespace}
          showType={false}
        />
      ),
      baseRules: baseRulesFor(template, binding.id),
      subjectDetail: subjectDetail(binding),
      dataRules: dataRulesFor(binding, template),
      rule: (
        <>
          {section === "row" &&
            (template?.rows?.groups?.length ?? 0) > 1 &&
            t("knowledgeNetwork.rowFilterConditionGroupOr")}
          <Tag color="orange">
            {t(
              section === "base"
                ? "knowledgeNetwork.dataPermissionBasePendingRemoval"
                : "knowledgeNetwork.dataPermissionPendingRemoval",
            )}
          </Tag>
        </>
      ),
      actions: (
        <Space>
          {section === "base" && manualBase && (
            <AppButton type="link" onClick={() => manualBase.viewBinding(binding.id, removedGrant)}>
              {t("common.viewDetails")}
            </AppButton>
          )}
          <AppButton
            type="link"
            danger
            disabled={!editable}
            onClick={() => deleteAuthorization(binding.id)}
          >
            {t("common.delete")}
          </AppButton>
        </Space>
      ),
    };
    automaticRows.push(removedGrant);
  }
  const confirmGrant = () => {
    if (directBaseGrant) {
      void manualBase.submit().then((saved) => {
        if (saved && workspace) workspace.onFinish();
        else if (saved) closeEditor();
      });
    } else if (directDataGrant) {
      manualData?.submit?.();
    } else {
      void confirmAuthorization();
    }
  };
  const cancelGrant = () => {
    if (grantBusy) return;
    if (workspace) {
      workspace.beforeChange(() => {
        workspace.onReset();
        openWorkspaceEditor();
      });
    } else if (manualData) manualData.beforeChange(closeEditor);
    else closeEditor();
  };
  const grantConfirmationDisabled = directBaseGrant
    ? !manualBase.canSubmit || grantBusy || !subjectId
    : directDataGrant
      ? !manualData?.canSubmit || grantBusy || !subjectId
      : !editable ||
        !subjectId ||
        (!!workspace && !dirty && !autoFilled) ||
        incompleteIdentitySource ||
        (subjectType === "position" &&
          (mapping?.namespace.source !== "sso" || (!!positionLimit && !positionLimit.id))) ||
        missingOrganizationRoots ||
        unavailableOrganizationRule ||
        invalidColumnMasks.length > 0 ||
        incompatibleFields ||
        pendingFields.length > 0 ||
        (!customValid && !clearingColumns);
  const simpleIdentityLabel = (identity: DimensionIdentity) => {
    if (rowEditorPage && identity === "department_id") {
      return t(
        mapping?.namespace.source === "sso"
          ? "knowledgeNetwork.dataPermissionUnifiedDepartmentNumber"
          : "knowledgeNetwork.dataPermissionPlatformDepartmentNumber",
      );
    }
    if (rowEditorPage && identity === "user_id") {
      return t("knowledgeNetwork.dataPermissionPlatformUserId");
    }
    if (rowEditorPage && identity === "external_user_id" && matchingSystemName) {
      return t("knowledgeNetwork.dataPermissionNamedSystemUserId", { system: matchingSystemName });
    }
    if (rowEditorPage && identity === "external_department_id") {
      return matchingSystemName
        ? t("knowledgeNetwork.dataPermissionNamedSystemDepartmentNumber", {
            system: matchingSystemName,
          })
        : t("knowledgeNetwork.dataPermissionBusinessDepartmentNumber");
    }
    return t(`knowledgeNetwork.dataPermissionIdentities.${identity}`);
  };
  const viewerFieldLabel = (identity: DimensionIdentity, scope = simpleScope) =>
    viewerFieldText(t, identity, scope, mapping?.namespace);
  const organizationHint = missingOrganizationRoots && !rowEditorPage && (
    <Typography.Text type="secondary">
      {t("knowledgeNetwork.dataPermissionOrganizationMissing")}
    </Typography.Text>
  );
  const directFieldMatches = rowEditorPage ? directMatches(simpleScope) : { mapped: [], named: [] };
  const directSuggestions = new Map<
    string,
    {
      reason: "mapped" | "named";
      identities: Set<DimensionIdentity>;
    }
  >();
  for (const reason of ["mapped", "named"] as const) {
    for (const match of directFieldMatches[reason]) {
      if (!simpleIdentities.includes(match.identity)) continue;
      const suggestion = directSuggestions.get(match.property);
      if (!suggestion) {
        directSuggestions.set(match.property, { reason, identities: new Set([match.identity]) });
      } else if (suggestion.reason === reason) {
        suggestion.identities.add(match.identity);
      }
    }
  }
  const needsFieldCheck =
    simpleProperty && !directSuggestions.get(simpleProperty)?.identities.has(simpleIdentity);
  const directRecommendations = [...directSuggestions].flatMap(([property, suggestion]) =>
    suggestion.identities.size === 1 ? [{ property, identity: [...suggestion.identities][0] }] : [],
  );
  const confirmDirectIdentifiers = (
    property: string,
    identity: DimensionIdentity,
    apply: () => void | Promise<void>,
    isPath = false,
  ) => {
    void modal.confirm({
      title: t("knowledgeNetwork.dataPermissionConfirmIdentifierSource"),
      content: t(
        isPath
          ? "knowledgeNetwork.dataPermissionConfirmPathIdentifier"
          : "knowledgeNetwork.dataPermissionConfirmDirectIdentifier",
        {
          field: property,
          identity:
            identity === "user_id" && subjectType === "user" && subjectId
              ? `${simpleIdentityLabel(identity)}（${subjectId}）`
              : simpleIdentityLabel(identity),
        },
      ),
      okText: t("knowledgeNetwork.dataPermissionConfirmMatchingIdentifiers"),
      onOk: apply,
    });
  };
  const applyDirectMatch = (value: string, nextIdentity: DimensionIdentity) => {
    setPathPickerOpen(false);
    setSimpleMatchMode("direct");
    setSimplePathDimension(undefined);
    setDimensionProperty(undefined);
    discardRecommendedPath();
    setRelationNotice(false);
    setSimpleProperty(value);
    if (rowEditorPage) {
      setSimpleIdentity(nextIdentity);
    } else {
      const recommended = mapping && recommendRowMatch(mapping, model, simpleScope, value);
      if (recommended && simpleIdentities.includes(recommended.identity))
        setSimpleIdentity(recommended.identity);
    }
  };
  const chooseDirectProperty = (value: string) => {
    setMatchEdited(true);
    const suggestion = directSuggestions.get(value);
    const namedIdentity =
      suggestion?.identities.size === 1 ? [...suggestion.identities][0] : undefined;
    const nextIdentity = namedIdentity ?? simpleIdentity;
    const apply = () => applyDirectMatch(value, nextIdentity);
    const knownUserField =
      nextIdentity !== "user_id" ||
      (mapping &&
        rowMatchFields(mapping, model, "current_user", value).named.some(
          ({ identity }) => identity === "user_id",
        ));
    if (rowEditorPage && (suggestion?.reason !== "mapped" || !knownUserField)) {
      confirmDirectIdentifiers(propertyName(value), nextIdentity, apply);
    } else apply();
  };
  const chooseDirectIdentity = (identity: DimensionIdentity) => {
    setMatchEdited(true);
    if (rowEditorPage && simpleProperty && simpleIdentity !== identity) {
      confirmDirectIdentifiers(propertyName(simpleProperty), identity, () => {
        setSimpleIdentity(identity);
      });
    } else setSimpleIdentity(identity);
  };
  const applyRecommendedPath = (candidate: RowRelationRecommendation) => {
    const { dimension } = candidate;
    const existing = Object.entries(effectiveMapping?.dimensions ?? {}).find(
      ([, item]) =>
        item.property === dimension.property &&
        item.identity === dimension.identity &&
        item.relation_path?.version === dimension.relation_path.version,
    );
    const id = existing?.[0] ?? `recommended_relation_${randomUUID()}`;
    discardRecommendedPath();
    if (mapping) {
      setConfirmedFields((current) => ({
        ...current,
        [id]: {
          id,
          dimension,
          namespace: mapping.namespace,
          label: candidate.sourceLabel,
          steps: candidate.steps,
        },
      }));
    }
    setPathPickerOpen(false);
    setSimpleProperty(undefined);
    setSimpleMatchMode("relation_path");
    setDimensionProperty(dimension.property);
    setRelationPath(dimension.relation_path);
    setRecommendedPath({ id, candidate, contextKey: recommendationInputKey });
    setSimplePathDimension(id);
    setRelationNotice(false);
  };
  const selectedUser = availableUsers.find((user) => user.id === subjectId);
  const recipientName =
    subjectType === "role"
      ? (
          pickedRoles.find((role) => role.id === subjectId) ??
          roles.find((role) => role.id === subjectId)
        )?.name
      : subjectType === "user"
        ? selectedUser?.name?.trim() || selectedUser?.account?.trim()
        : undefined;
  const recipientLabel = recipientName
    ? subjectType === "role"
      ? t("knowledgeNetwork.dataPermissionRowRoleMembers", { role: recipientName })
      : recipientName
    : t("knowledgeNetwork.dataPermissionRowRecipients", {
        context: subjectType === "user" ? "single" : undefined,
      });
  const effectRecipient =
    subjectType === "user" ? recipientLabel : t("knowledgeNetwork.dataPermissionEachMember");
  const currentSource = relationPath.start_object_type_id;
  const related = simpleMatchMode === "relation_path";
  const pathKey = (property: string, edges: DataPermissionRelationPath["edges"]) =>
    JSON.stringify([
      property,
      edges.map(({ relation_type_id, direction }) => [relation_type_id, direction]),
    ]);
  const paths =
    networkSchema && !mapping?.mixed_source && section === "row"
      ? discoverRowRelationPaths(networkSchema, targetId).paths.filter(
          ({ targetProperty }) =>
            model.properties[targetProperty]?.exact_filterable &&
            model.properties[targetProperty]?.type !== "boolean",
        )
      : [];
  const relatedObjects = new Set(paths.map((path) => path.objectIds.at(-1)!));
  if (related && currentSource) relatedObjects.add(currentSource);
  const matchingPaths = paths.filter((path) => path.objectIds.at(-1) === currentSource);
  const currentPathKey = dimensionProperty
    ? pathKey(dimensionProperty, relationPath.edges)
    : undefined;
  const pathOptions = matchingPaths.map((path) => ({
    value: pathKey(path.targetProperty, path.edges),
    label:
      path.objectIds.map(objectName).join(" → ") +
      "（" +
      path.edges
        .slice()
        .reverse()
        .map((edge) => relationName(edge.relation_type_id))
        .join(" · ") +
      "）",
  }));
  if (currentPathKey && !pathOptions.some((item) => item.value === currentPathKey)) {
    pathOptions.push({
      value: currentPathKey,
      label: relationPath.edges
        .slice()
        .reverse()
        .map((edge) => relationName(edge.relation_type_id))
        .join(" · "),
    });
  }
  const sourceFields =
    sourceModel?.object_type_ref === `${networkId}/${currentSource}` && sourceModel.published
      ? Object.entries(sourceModel.properties)
          .filter(([, field]) => field.exact_filterable && field.type !== "boolean")
          .map(([value, field]) => ({ value, label: field.display_name || value }))
      : [];
  const relations = new Map(
    networkSchema?.relationTypes.map((relation) => [relation.id, relation]),
  );
  const pathSteps =
    related && currentPathKey
      ? (activePath?.steps ?? resolveSteps(relations, currentSource, relationPath.edges))
      : undefined;
  const relatedEffect = (
    field: string,
    scope: PermissionScope,
    steps: RowRelationRecommendation["steps"],
  ) =>
    rowRuleEffect(
      t,
      effectRecipient,
      objectName(steps[0].from),
      objectName(targetId),
      rowScopeLabel(scope),
      field,
      scope,
      steps,
    );
  const scopeOptions = (
    [
      "current_user",
      "direct_departments",
      "department_descendants",
      "member_organizations",
    ] as const
  )
    .filter((scope) => scope !== "member_organizations" || showOrganizationScope)
    .map((value) => ({
      value,
      label: rowEditorPage
        ? rowScopeLabel(value)
        : t(`knowledgeNetwork.dataPermissionScopes.${value}`),
    }));
  const summaryRows = customRows;
  const rowSummary = (() => {
    if (
      !rowEditorPage ||
      !subjectId ||
      directGrant ||
      !summaryRows ||
      !effectiveMapping ||
      missingOrganizationRoots ||
      unavailableOrganizationRule ||
      incompleteIdentitySource ||
      pendingFields.length ||
      incompatibleFields ||
      (!customValid && !legacyGroups)
    )
      return;
    if (summaryRows.all_data) {
      return t("knowledgeNetwork.dataPermissionRowSummary.all", { recipient: recipientLabel });
    }
    const groups = summaryRows.groups ?? [];
    const summaryMapping = ruleMapping;
    if (
      !summaryMapping ||
      !groups.length ||
      groups.some(
        (group) =>
          !group.length || group.some(({ dimension }) => !summaryMapping.dimensions[dimension]),
      )
    )
      return;
    if (groups.length !== 1 || groups[0].length !== 1) {
      const conditions = groups.map((group) =>
        group
          .map(({ dimension, scope }) => {
            const field = summaryMapping.dimensions[dimension];
            return t("knowledgeNetwork.dataPermissionConditionSummary", {
              field: matchingFieldLabel(field, dimension),
              scope: rowScopeLabel(scope),
            });
          })
          .join(t("knowledgeNetwork.dataPermissionConditionsAnd")),
      );
      return t("knowledgeNetwork.dataPermissionGroupedRowSummary", {
        recipient: effectRecipient,
        conditions: conditions.join(t("knowledgeNetwork.dataPermissionGroupsOr")),
      });
    }
    const { scope, dimension } = groups[0][0];
    const field = matchingFieldLabel(summaryMapping.dimensions[dimension], dimension);
    if (userOrganizationMatch && Array.isArray(departmentValues)) {
      const names = [
        ...new Set(
          departmentValues.flatMap((item) =>
            item.organizationName ? [item.organizationName] : [],
          ),
        ),
      ];
      if (!names.length) return t("knowledgeNetwork.dataPermissionNoOrganizationEffect");
      return t("knowledgeNetwork.dataPermissionOrganizationEffect", {
        recipient: recipientLabel,
        organizations: names.join("、"),
        object: objectName(objectTypeRef.slice(networkId.length + 1)),
      });
    }
    if (userDepartmentMatch && Array.isArray(departmentValues) && !departmentValues.length) {
      return t("knowledgeNetwork.dataPermissionEmptyDepartmentEffect");
    }
    const matchedDimension = summaryMapping.dimensions[dimension];
    if (matchedDimension.relation_path && !multipleConditions) {
      const sourceField =
        activePath?.label ??
        joinFieldName(
          matchedDimension.relation_path.start_object_type_id,
          matchedDimension.relation_path.start_property,
        );
      if (pathSteps?.length === 1 && (scope === "current_user" || scope === "direct_departments")) {
        return relatedEffect(sourceField, scope, pathSteps);
      }
      return t("knowledgeNetwork.dataPermissionRelatedEffect", {
        recipient: effectRecipient,
        source: objectName(matchedDimension.relation_path.start_object_type_id),
        field: sourceField,
        scope: rowScopeLabel(scope),
        target: objectName(targetId),
      });
    }
    if (
      userDepartmentMatch &&
      Array.isArray(departmentValues) &&
      departmentValues.length &&
      departmentValues.every((item) => item.value)
    ) {
      return t(
        scope === "department_descendants"
          ? "knowledgeNetwork.dataPermissionDepartmentTreeSummary"
          : "knowledgeNetwork.dataPermissionDepartmentSummary",
        {
          recipient: recipientLabel,
          object: objectName(objectTypeRef.slice(networkId.length + 1)),
          departments: departmentValues.map(({ name }) => name).join("、"),
        },
      );
    }
    return t("knowledgeNetwork.dataPermissionMatchSummary", {
      recipient: effectRecipient,
      field,
      scope: rowScopeLabel(scope),
    });
  })();
  const rowGuidance = !subjectId
    ? t("knowledgeNetwork.dataPermissionChooseRecipientFirst")
    : unavailableOrganizationRule && !hasOrganizationRoots
      ? t("knowledgeNetwork.dataPermissionOrganizationMissing")
      : unavailableOrganizationRule
        ? t(
            checkingOrganization
              ? "knowledgeNetwork.dataPermissionCheckingOrganization"
              : departmentValues === "unavailable"
                ? "knowledgeNetwork.dataPermissionDepartmentValuesUnavailable"
                : originalBinding
                  ? "knowledgeNetwork.dataPermissionExistingOrganizationUnavailable"
                  : "knowledgeNetwork.dataPermissionChooseNewScope",
          )
        : missingOrganizationRoots
          ? t("knowledgeNetwork.dataPermissionOrganizationMissing")
          : incompleteIdentitySource
            ? t("knowledgeNetwork.dataPermissionIncompleteIdentitySource")
            : pendingFields.length || incompatibleFields || groupFieldIncompatible
              ? t("knowledgeNetwork.dataPermissionGroupSourceChanged")
              : duplicateCondition
                ? t("knowledgeNetwork.dataPermissionDuplicateCondition")
                : multipleConditions
                  ? undefined
                  : simpleMatchMode === "direct"
                    ? t("knowledgeNetwork.dataPermissionChooseDirectField")
                    : t("knowledgeNetwork.dataPermissionChoosePath");
  const chooseSource = (id: string) => {
    if (id === (related ? currentSource : targetId)) return;
    setMatchEdited(true);
    const candidates = paths.filter((path) => path.objectIds.at(-1) === id);
    const path = candidates.length === 1 ? candidates[0] : undefined;
    setPathPickerOpen(id !== targetId && !path);
    discardRecommendedPath();
    setRelationNotice(false);
    setEditorError(undefined);
    setSimpleMatchMode(id === targetId ? "direct" : "relation_path");
    setSimpleProperty(undefined);
    setSimplePathDimension(undefined);
    setDimensionProperty(path?.targetProperty);
    setRelationPath({
      start_object_type_id: id === targetId ? "" : id,
      start_property: "",
      start_type: "string",
      edges: path?.edges ?? [],
    });
  };
  const choosePath = (key: string) => {
    const path = matchingPaths.find((item) => pathKey(item.targetProperty, item.edges) === key);
    setPathPickerOpen(false);
    if (!path || key === currentPathKey) return;
    setMatchEdited(true);
    discardRecommendedPath();
    setRelationNotice(false);
    setEditorError(undefined);
    setSimplePathDimension(undefined);
    setDimensionProperty(path.targetProperty);
    setRelationPath({ ...relationPath, edges: path.edges, start_property: "", version: undefined });
  };
  const chooseRelatedField = (field: string, identity: DimensionIdentity) => {
    if (!mapping || !dimensionProperty || !sourceModel) return;
    const type = model.properties[dimensionProperty]?.type;
    const startType = sourceModel.properties[field]?.type;
    if (
      (type !== "string" && type !== "integer") ||
      (startType !== "string" && startType !== "integer")
    )
      return;
    setMatchEdited(true);
    const nextPath = {
      ...relationPath,
      start_property: field,
      start_type: startType,
      version: undefined,
    };
    const label = sourceModel.properties[field].display_name || field;
    confirmDirectIdentifiers(
      `${objectName(currentSource)} · ${label}`,
      identity,
      async () => {
        setBusy(true);
        setEditorError(undefined);
        try {
          const dimension = await validatedRelationDimension(
            objectTypeRef,
            { property: dimensionProperty, type, identity },
            nextPath,
          );
          const existing = Object.entries(effectiveMapping?.dimensions ?? {}).find(
            ([, item]) =>
              item.property === dimension.property &&
              item.identity === dimension.identity &&
              item.relation_path?.version === dimension.relation_path?.version,
          );
          const id = existing?.[0] ?? `manual_relation_${randomUUID()}`;
          discardRecommendedPath();
          setSimplePathDimension(id);
          setRelationNotice(false);
          setSimpleIdentity(identity);
          setRelationPath(dimension.relation_path ?? nextPath);
          setConfirmedFields((current) => ({
            ...current,
            [id]: { id, dimension, namespace: mapping.namespace, label },
          }));
          if (!existing && !rowEditorPage)
            replaceMapping({ ...mapping, dimensions: { ...mapping.dimensions, [id]: dimension } });
        } catch (error) {
          setEditorError(dataPermissionValidationMessage(error));
        } finally {
          setBusy(false);
        }
      },
      true,
    );
  };
  const showPath = related && currentPathKey && pathSteps?.length;
  const multiHopPath = showPath && pathSteps.length > 1;
  const viewer =
    simpleScope === "all" ? effectRecipient : `${effectRecipient} · ${rowScopeLabel(simpleScope)}`;
  const recordObject = objectName(related ? currentSource : targetId);
  const directMatchTitle = t("knowledgeNetwork.dataPermissionDirectMatchTitle", {
    object: objectName(targetId),
  });
  const matchOperator = (scope: PermissionScope | "all") => matchOperatorText(t, scope);
  const matchExpression = (
    item: ObjectMapping["dimensions"][string],
    scope: PermissionScope,
    namespace: ObjectMapping["namespace"] | undefined,
    id?: string,
  ) => {
    const { object, field } = recordFieldInfo(item, id);
    return (
      <RowMatchExpression
        object={object}
        field={field}
        identity={item.identity}
        scope={scope}
        namespace={namespace}
      />
    );
  };
  const recordField = (
    <Form.Item
      label={
        <span className={styles.recordFieldLabel}>
          {t("knowledgeNetwork.dataPermissionOwnershipField")}
          {(multiHopPath || (!showPath && (!multipleConditions || related))) && (
            <span>{recordObject}</span>
          )}
        </span>
      }
      htmlFor="auto-grant-match-property"
    >
      <Select
        id="auto-grant-match-property"
        disabled={!editable || (related && (!currentPathKey || !sourceFields.length))}
        showSearch
        optionFilterProp="label"
        value={related ? relationPath.start_property || undefined : simpleProperty}
        options={related ? sourceFields : exactFields}
        labelRender={
          related && !sourceFields.length && activePath?.label ? () => activePath.label : undefined
        }
        placeholder={t("knowledgeNetwork.dataPermissionRecordFieldPlaceholder")}
        onChange={(value) =>
          related ? chooseRelatedField(value, matchIdentity) : chooseDirectProperty(value)
        }
      />
    </Form.Item>
  );
  const operator = <span className={styles.matchOperator}>{matchOperator(simpleScope)}</span>;
  const identityField = (
    <Form.Item
      label={
        <span className={styles.recordFieldLabel}>
          {t("knowledgeNetwork.dataPermissionViewerIdentity")}
          {multiHopPath && <span>{viewer}</span>}
        </span>
      }
      htmlFor="row-match-identity"
    >
      <Select
        id="row-match-identity"
        disabled={!editable}
        value={matchIdentity}
        onChange={(value) => {
          if (related && relationPath.start_property)
            chooseRelatedField(relationPath.start_property, value);
          else chooseDirectIdentity(value);
        }}
        options={simpleIdentities.map((value) => ({
          value,
          label: viewerFieldLabel(value),
        }))}
      />
    </Form.Item>
  );
  const matchForm = mapping && simpleScope !== "all" && (
    <>
      {!multipleConditions && rowSummary && (
        <div role="status" className={styles.rowConfigurationSummary} data-ready="true">
          <strong>{t("knowledgeNetwork.dataPermissionActualEffect")}</strong>
          <p>{rowSummary}</p>
        </div>
      )}
      <section className={styles.matchForm}>
        <div className={styles.pathHeading}>
          <strong>
            {related
              ? t("knowledgeNetwork.dataPermissionRelationPathPreview")
              : multipleConditions
                ? directMatchTitle
                : t("knowledgeNetwork.dataPermissionPermissionMatch")}
          </strong>
          {(related || relatedObjects.size > 0) && (
            <AppButton
              type="link"
              disabled={!editable}
              aria-expanded={pathPickerOpen}
              onClick={() => setPathPickerOpen(!pathPickerOpen)}
            >
              {t(
                pathPickerOpen
                  ? "common.cancel"
                  : related
                    ? "knowledgeNetwork.dataPermissionChangePath"
                    : "knowledgeNetwork.dataPermissionSelectPath",
              )}
            </AppButton>
          )}
        </div>
        {pathPickerOpen && (
          <div className={styles.pathPicker}>
            <Form.Item
              label={t("knowledgeNetwork.dataPermissionFieldObject")}
              htmlFor="row-match-object"
            >
              <Select
                id="row-match-object"
                disabled={!editable}
                showSearch
                optionFilterProp="label"
                value={related ? currentSource : targetId}
                options={[
                  {
                    value: targetId,
                    label: `${objectName(targetId)}（${t("knowledgeNetwork.dataPermissionCurrentObject")}）`,
                  },
                  ...[...relatedObjects].map((value) => ({ value, label: objectName(value) })),
                ]}
                onChange={chooseSource}
              />
            </Form.Item>
            {related && pathOptions.length > 1 && (
              <Form.Item
                label={t("knowledgeNetwork.dataPermissionRelationPathPreview")}
                htmlFor="row-match-path"
              >
                <Select
                  id="row-match-path"
                  disabled={!editable}
                  value={currentPathKey}
                  placeholder={t("knowledgeNetwork.dataPermissionSelectPath")}
                  options={pathOptions}
                  onChange={choosePath}
                />
              </Form.Item>
            )}
          </div>
        )}
        {showPath ? (
          <RowRelationPathPreview
            steps={pathSteps}
            objectName={objectName}
            fieldName={joinFieldName}
            recordField={recordField}
            identityField={identityField}
            viewer={viewer}
            operator={operator}
          />
        ) : (
          <>
            {related && currentPathKey && (
              <Typography.Text type="secondary">
                {pathOptions.find((item) => item.value === currentPathKey)?.label}
              </Typography.Text>
            )}
            {related && <strong>{t("knowledgeNetwork.dataPermissionPermissionMatch")}</strong>}
            <div className={styles.matchFields}>
              {recordField}
              {operator}
              {identityField}
            </div>
          </>
        )}
        {multipleConditions &&
          !pathPickerOpen &&
          (related
            ? currentPathKey && sourceFields.length > 0 && !relationPath.start_property
            : !simpleProperty) && (
            <Typography.Text type="secondary" role="status">
              {t("knowledgeNetwork.dataPermissionChooseRecordField", { object: recordObject })}
            </Typography.Text>
          )}
        {related && sourceModel && !sourceFields.length && (
          <Typography.Text type="secondary">
            {t("knowledgeNetwork.dataPermissionNoSourceFields")}
          </Typography.Text>
        )}
        {!related && needsFieldCheck && (
          <Typography.Text type="secondary">
            {t("knowledgeNetwork.dataPermissionVerifySelectedField")}
          </Typography.Text>
        )}
        {relationLoadFailed && (!networkSchema || (related && !sourceModel)) && (
          <Alert
            type="warning"
            message={t("knowledgeNetwork.dataPermissionLoadModelFailed")}
            action={
              <AppButton onClick={() => setRelationRetry((value) => value + 1)}>
                {t("common.retry")}
              </AppButton>
            }
          />
        )}
      </section>
    </>
  );
  const matchEditor =
    matchForm &&
    rowEditorPage &&
    editable &&
    (!workspace || workspace.editing) &&
    !matchEdited &&
    !autoFilled &&
    !incompleteIdentitySource &&
    (!relationLoadFailed || networkSchema || mapping.mixed_source) ? (
      <RowMatchSuggestions
        key={recommendationInputKey}
        schema={networkSchema}
        input={{
          networkId,
          target: model,
          mapping,
          savedObjects: draft.configuration.objects,
          scope: simpleScope,
          preferredIdentity: simpleIdentity,
          identities: simpleIdentities,
        }}
        direct={directRecommendations}
        identityLabel={(identity) => viewerFieldLabel(identity)}
        propertyLabel={propertyName}
        onSelect={(match, automatic) => {
          setAutoFilled(automatic);
          if ("direct" in match) applyDirectMatch(match.direct.property, match.direct.identity);
          else applyRecommendedPath(match.path);
        }}
      >
        {matchForm}
      </RowMatchSuggestions>
    ) : (
      matchForm
    );
  const editCondition = (next: RowConditionGroup, index?: number) => {
    if (!mapping || !ruleMapping) return;
    // Commit the current row to the local draft before opening another one.
    if (currentCondition && next.some((item) => item.dimension === currentCondition.dimension)) {
      const id = currentCondition.dimension;
      const dimension = ruleMapping.dimensions[id];
      setConfirmedFields((current) => ({
        ...current,
        [id]: {
          ...current[id],
          id,
          dimension,
          namespace: mapping.namespace,
        },
      }));
    }
    const item = index === undefined ? undefined : next[index];
    const field = item && ruleMapping.dimensions[item.dimension];
    setConditions(next);
    setEditingCondition(index);
    setEditorError(undefined);
    setPathPickerOpen(false);
    setAutoFilled(false);
    setMatchEdited(true);
    const nextScope = item?.scope ?? "direct_departments";
    setSimpleScope(nextScope);
    recommendSimpleMatch(nextScope);
    if (field && item && identityMatchesScope(field.identity, nextScope)) {
      setSimpleIdentity(field.identity);
      setSimpleProperty(field.relation_path ? undefined : field.property);
      if (field.relation_path) {
        setSimpleMatchMode("relation_path");
        setSimplePathDimension(item.dimension);
        setRelationPath(field.relation_path);
        setDimensionProperty(field.property);
      }
    }
  };
  const addCondition = () => {
    const next = conditions.length ? currentConditions : currentCondition ? [currentCondition] : [];
    const scope = next.at(-1)?.scope ?? "direct_departments";
    editCondition([...next, { dimension: "", scope }], next.length);
  };
  const removeCondition = (index: number) => {
    const next = currentConditions.filter((_, i) => i !== index);
    if (next.length === 1) {
      editCondition(next, 0);
      setConditions([]);
      setEditingCondition(undefined);
    } else if (index === editingCondition) {
      editCondition(next);
    } else {
      setConditions(next);
      if (editingCondition !== undefined && index < editingCondition)
        setEditingCondition(editingCondition - 1);
    }
  };
  const conditionEditor = (
    <section className={styles.conditionEditor}>
      <div className={styles.conditionTitle}>
        <strong>{t("knowledgeNetwork.dataPermissionConditionsTitle")}</strong>
        <Typography.Text type="secondary">
          {t("knowledgeNetwork.dataPermissionMatchAll")}
        </Typography.Text>
      </div>
      {currentConditions.map((item, index) => {
        const active = index === editingCondition;
        const field = ruleMapping?.dimensions[item.dimension];
        const path = field?.relation_path;
        const steps = confirmedFields[item.dimension]?.steps;
        const title = path
          ? path.edges
              .slice()
              .reverse()
              .map(
                ({ relation_type_id }) =>
                  steps?.find((step) => step.id === relation_type_id)?.name ||
                  relationName(relation_type_id),
              )
              .join(" → ")
          : directMatchTitle;
        return (
          <div className={styles.conditionRow} data-active={active} key={index}>
            <div className={styles.conditionHeader}>
              <div className={styles.conditionContent}>
                <strong>
                  {active ? t("knowledgeNetwork.dataPermissionEditingCondition") : title}
                </strong>
                {active ? (
                  <div className={styles.conditionScope}>
                    <span>{t("knowledgeNetwork.dataPermissionConditionScope")}</span>
                    <Select
                      aria-label={t("knowledgeNetwork.dataPermissionConditionScope")}
                      value={item.scope}
                      disabled={!editable}
                      onChange={selectScope}
                      options={scopeOptions}
                    />
                  </div>
                ) : field ? (
                  matchExpression(field, item.scope, mapping?.namespace, item.dimension)
                ) : (
                  <span>
                    {t("knowledgeNetwork.dataPermissionChooseRecordField", {
                      object: objectName(targetId),
                    })}
                  </span>
                )}
              </div>
              <div className={styles.conditionActions}>
                <AppButton
                  type="link"
                  aria-expanded={active}
                  disabled={!editable}
                  onClick={() => editCondition(currentConditions, active ? undefined : index)}
                >
                  {t(active ? "common.collapse" : "common.edit")}
                </AppButton>
                <AppButton type="link" disabled={!editable} onClick={() => removeCondition(index)}>
                  {t("common.delete")}
                </AppButton>
              </div>
            </div>
            {active &&
              (missingDepartment ? (
                <Alert
                  type="info"
                  message={t("knowledgeNetwork.dataPermissionNoDepartmentEffect", {
                    recipient: recipientLabel,
                  })}
                />
              ) : (
                !departmentPending && matchEditor
              ))}
          </div>
        );
      })}
      <AppButton
        type="link"
        className={styles.addCondition}
        icon={<PlusOutlined />}
        disabled={
          !editable ||
          !customValid ||
          currentConditions.length >= 8 ||
          !!pendingFields.length ||
          !!incompatibleFields
        }
        onClick={addCondition}
      >
        {t("knowledgeNetwork.dataPermissionAddMatchingCondition")}
      </AppButton>
    </section>
  );
  const columnTable = (readOnly: boolean) => {
    const levels = readOnly
      ? (published.configuration.templates.find(
          (template) => template.id === originalBinding?.template_id,
        )?.columns?.properties ?? {})
      : columnGrants;
    const invalidMasks = readOnly ? invalidMasksFor(levels) : invalidColumnMasks;
    return (
      <section className={styles.section}>
        {!workspace && (
          <BusinessFormSectionTitle title={t("knowledgeNetwork.dataPermissionColumnRulesTitle")} />
        )}
        {readOnly && subjectType === "department" && publishedColumnRules.length > 1 && (
          <div className={styles.ruleResults}>
            {publishedColumnRules.map(({ binding, template }) => (
              <div key={binding.id}>
                <strong>{template.name || binding.id}</strong>
                <span>
                  {Object.entries(template.columns?.properties ?? {})
                    .map(
                      ([name, level]) =>
                        `${propertyName(name)} · ${t(`knowledgeNetwork.dataPermissionLevels.${level}`)}`,
                    )
                    .join("、")}
                </span>
              </div>
            ))}
          </div>
        )}
        <Space wrap className={styles.columnToolbar}>
          <Input.Search
            value={columnKeyword}
            onChange={(event) => {
              setColumnKeyword(event.target.value);
              setSelectedColumnKeys([]);
            }}
            placeholder={t("knowledgeNetwork.propertyAuthorizationSearchProperty")}
            allowClear
          />
          {workspace && (
            <Select
              value={columnFilter}
              onChange={(value) => {
                setColumnFilter(value);
                setSelectedColumnKeys([]);
              }}
              options={[
                {
                  value: "all",
                  label: t("knowledgeNetwork.propertyAuthorizationFilterAll"),
                },
                {
                  value: "explicit",
                  label: t("knowledgeNetwork.propertyAuthorizationFilterExplicit"),
                },
                {
                  value: "no_grant",
                  label: t("knowledgeNetwork.dataPermissionLevels.no_grant"),
                },
                {
                  value: "invalid",
                  label: t("knowledgeNetwork.propertyAuthorizationFilterInvalid"),
                },
              ]}
            />
          )}
          {!readOnly && selectedColumnKeys.length > 0 && (
            <>
              <span>
                {t("knowledgeNetwork.propertyAuthorizationSelected", {
                  count: selectedColumnKeys.length,
                })}
              </span>
              <Select<DataPermissionLevel | "no_grant">
                aria-label={t("knowledgeNetwork.propertyAuthorizationBatchSet")}
                placeholder={t("knowledgeNetwork.propertyAuthorizationBatchSet")}
                disabled={!editable}
                onChange={(value) => {
                  setColumnLevels(selectedColumnKeys, value);
                  setSelectedColumnKeys([]);
                }}
                options={["no_grant", "none", "schema", "masked", "full"].map((value) => ({
                  value,
                  label: t(`knowledgeNetwork.dataPermissionLevels.${value}`),
                  disabled:
                    value === "masked" &&
                    selectedColumnKeys.some((name) => !model.all_properties?.[name]?.maskable),
                }))}
              />
            </>
          )}
        </Space>
        <Table
          className={styles.table}
          tableLayout="fixed"
          size={workspace ? "middle" : "small"}
          scroll={workspace ? { x: 840 } : undefined}
          pagination={{ pageSize: workspace ? 50 : 20, hideOnSinglePage: true }}
          rowKey="name"
          rowSelection={
            readOnly
              ? undefined
              : {
                  columnWidth: workspace ? 36 : undefined,
                  selectedRowKeys: selectedColumnKeys,
                  preserveSelectedRowKeys: true,
                  onChange: (keys) => setSelectedColumnKeys(keys.map(String)),
                  getCheckboxProps: () => ({ disabled: !editable }),
                }
          }
          dataSource={Object.keys(model.all_properties ?? {})
            .filter((name) =>
              `${name} ${propertyName(name)}`
                .toLowerCase()
                .includes(columnKeyword.trim().toLowerCase()),
            )
            .filter(
              (name) =>
                columnFilter === "all" ||
                (columnFilter === "explicit" && !!levels[name]) ||
                (columnFilter === "no_grant" && !levels[name]) ||
                (columnFilter === "invalid" && invalidMasks.includes(name)),
            )
            .map((name) => ({ name }))}
          columns={[
            {
              title: t("knowledgeNetwork.propertyAuthorizationColumnProperty"),
              width: workspace ? "18%" : undefined,
              render: (_, row) => (
                <Space direction="vertical" size={0} className={styles.columnIdentity}>
                  <Typography.Text>{propertyName(row.name)}</Typography.Text>
                  {propertyName(row.name) !== row.name && (
                    <Typography.Text type="secondary">{row.name}</Typography.Text>
                  )}
                  {!workspace &&
                    !readOnly &&
                    maskRuleKindsForPropertyType(model.all_properties?.[row.name]?.type).length >
                      0 &&
                    renderMaskAction?.(row.name)}
                </Space>
              ),
            },
            ...(workspace
              ? [
                  {
                    title: t("knowledgeNetwork.propertyAuthorizationColumnType"),
                    width: "8%",
                    render: (_: unknown, row: { name: string }) =>
                      model.all_properties?.[row.name]?.type,
                  },
                  {
                    title: t("knowledgeNetwork.propertyAuthorizationBasePermission"),
                    width: "13.5%",
                    render: () => (
                      <Tag>{t(`knowledgeNetwork.dataPermissionLevels.${workspace.baseLevel}`)}</Tag>
                    ),
                  },
                ]
              : []),
            {
              title: t(
                workspace
                  ? "knowledgeNetwork.propertyAuthorizationColumnExplicit"
                  : "knowledgeNetwork.dataPermissionLevel",
              ),
              width: workspace ? "16%" : "40%",
              render: (_, row) =>
                readOnly ? (
                  <span>
                    {t(`knowledgeNetwork.dataPermissionLevels.${levels[row.name] ?? "no_grant"}`)}
                  </span>
                ) : (
                  <Select<DataPermissionLevel | "no_grant">
                    popupMatchSelectWidth={false}
                    disabled={!editable}
                    value={levels[row.name] ?? "no_grant"}
                    aria-label={`${propertyName(row.name)} · ${t("knowledgeNetwork.dataPermissionLevel")}`}
                    options={["no_grant", "none", "schema", "masked", "full"].map((value) => ({
                      value,
                      label: t(`knowledgeNetwork.dataPermissionLevels.${value}`),
                      disabled: value === "masked" && !model.all_properties?.[row.name]?.maskable,
                    }))}
                    onChange={(value) => setColumnLevels([row.name], value)}
                  />
                ),
            },
            ...(workspace
              ? [
                  {
                    title: t("knowledgeNetwork.propertyAuthorizationColumnEffective"),
                    width: "13.5%",
                    render: (_: unknown, row: { name: string }) => {
                      const level = levels[row.name];
                      if (
                        subjectType === "user" &&
                        (readOnly || !dirty) &&
                        workspace.decisions.has(row.name)
                      )
                        return (
                          <Tag>
                            {t(
                              `knowledgeNetwork.dataPermissionLevels.${workspace.decisions.get(row.name)?.level}`,
                            )}
                          </Tag>
                        );
                      if (subjectType !== "user")
                        return t("knowledgeNetwork.dataPermissionPerMember");
                      if (!level)
                        return t("knowledgeNetwork.propertyAuthorizationResultUnavailable");
                      const effective = clampPropertyAccessLevel(workspace.baseLevel, level);
                      return <Tag>{t(`knowledgeNetwork.dataPermissionLevels.${effective}`)}</Tag>;
                    },
                  },
                  {
                    title: t("knowledgeNetwork.propertyAuthorizationColumnSource"),
                    width: "13%",
                    render: (_: unknown, row: { name: string }) =>
                      subjectType === "user" &&
                      (readOnly || !dirty) &&
                      workspace.decisions.has(row.name)
                        ? t(
                            `knowledgeNetwork.propertyAuthorizationSource.${workspace.decisions.get(row.name)?.source}`,
                            { defaultValue: workspace.decisions.get(row.name)?.source },
                          )
                        : t(
                            levels[row.name]
                              ? "knowledgeNetwork.propertyAuthorizationSource.property"
                              : "knowledgeNetwork.propertyAuthorizationSource.no_direct",
                          ),
                  },
                  {
                    title: t("knowledgeNetwork.propertyAuthorizationColumnMaskRule"),
                    width: "18%",
                    render: (_: unknown, row: { name: string }) => {
                      const property = model.all_properties?.[row.name];
                      if (!maskRuleKindsForPropertyType(property?.type).length)
                        return t("knowledgeNetwork.propertyAuthorizationMaskState.unsupported");
                      return (
                        <Space wrap>
                          {t(
                            property?.maskable
                              ? "knowledgeNetwork.propertyAuthorizationMaskState.configured"
                              : "knowledgeNetwork.propertyAuthorizationMaskState.missing",
                          )}
                          {!readOnly && renderMaskAction?.(row.name)}
                        </Space>
                      );
                    },
                  },
                ]
              : []),
          ]}
        />
      </section>
    );
  };
  const authorizationForm = (
    <>
      {editorError && editorOpen && <Alert type="error" message={editorError} />}
      {mapping && editorOpen && (
        <Form component="div" layout="vertical" colon={false} className={businessStyles.form}>
          {!workspace && (
            <>
              <BusinessFormSectionTitle
                title={t("knowledgeNetwork.dataPermissionRowRecipientsTitle")}
              />
              <div className={styles.fields}>
                <Form.Item
                  label={t("knowledgeNetwork.dataPermissionSubjectType")}
                  required
                  htmlFor="object-binding-subject-type"
                >
                  <Select
                    id="object-binding-subject-type"
                    disabled={!canChooseSubject}
                    value={subjectType}
                    onChange={(type) => {
                      const apply = () => {
                        if (rowEditorPage) {
                          discardRecommendedPath(true);
                          if (
                            type !== "user" &&
                            type !== "role" &&
                            relationDimension?.identity === "external_user_id"
                          ) {
                            setSimplePathDimension(undefined);
                            setRelationNotice(true);
                          }
                        }
                        if (simpleScope === "member_organizations") {
                          setSimpleScope("direct_departments");
                          resetRowMatch(mapping?.namespace, "direct_departments");
                        }
                        setSubjectType(type);
                        if (section !== "base") setFixedRule(type === "user" || type === "role");
                        if (section === "base") {
                          setBaseEffect("allow");
                          setBaseOperations([]);
                        }
                        setSubjectId("");
                        if (!originalBinding) {
                          manualBase?.selectSubject();
                          manualData?.selectSubject();
                        }
                        setPositionLimit(undefined);
                        setDescendants(type === "organization");
                      };
                      if (manualData) manualData.beforeChange(apply);
                      else apply();
                    }}
                    options={(originalBinding
                      ? [originalBinding.subject.type]
                      : grantSubjectTypes
                    ).map((value) => ({
                      value,
                      disabled:
                        unifiedEditor &&
                        !editable &&
                        (value === "user" || (section === "base" && value === "department")
                          ? !canWriteManualUser
                          : value === "role"
                            ? !canWriteManualRole
                            : true),
                      label: t(`knowledgeNetwork.dataPermissionSubjects.${value}`),
                    }))}
                  />
                </Form.Item>
                <Form.Item label={t("knowledgeNetwork.dataPermissionSubjectId")} required>
                  {recipientLocked && originalBinding ? (
                    <PermissionRecipientLabel
                      subject={originalBinding.subject}
                      namespace={originalBinding.namespace}
                      source={originalBinding.namespace?.source}
                      showType={false}
                    />
                  ) : subjectType === "user" ? (
                    <GrantableUserPicker
                      ariaLabel={t("knowledgeNetwork.dataPermissionSubjectId")}
                      placeholder={t("knowledgeNetwork.dataPermissionSubjectId")}
                      resourceType="object_type"
                      resourceId={objectTypeRef}
                      initialUsers={!editingManualGrant ? undefined : availableUsers}
                      onUsersChange={rememberUsers}
                      resolveSelectedUser
                      disabled={!canChooseSubject}
                      value={subjectId || undefined}
                      onChange={chooseSubjectId}
                    />
                  ) : subjectType === "role" ? (
                    <GrantableRolePicker
                      ariaLabel={t("knowledgeNetwork.dataPermissionSubjectId")}
                      placeholder={t("knowledgeNetwork.dataPermissionSubjectId")}
                      resourceType="object_type"
                      resourceId={objectTypeRef}
                      initialRoles={!editingManualGrant ? undefined : roles}
                      onRolesChange={setPickedRoles}
                      disabled={!canChooseSubject}
                      value={subjectId || undefined}
                      onChange={chooseSubjectId}
                    />
                  ) : (
                    <PermissionDirectoryPicker
                      namespace={platformDepartment ? { source: "local" } : mapping.namespace}
                      kind={subjectType}
                      value={subjectId}
                      onChange={selectMemberSubject}
                      disabled={!canChooseSubject}
                      platformTree={platformDepartment}
                      departmentOnly={platformDepartment}
                      grantObjectTypeRef={platformDepartment ? objectTypeRef : undefined}
                    />
                  )}
                </Form.Item>
              </div>
            </>
          )}
          {incompleteIdentitySource && !directGrant && (
            <Alert
              type="warning"
              message={t("knowledgeNetwork.dataPermissionIncompleteIdentitySource")}
            />
          )}
          {section !== "base" &&
            subjectId &&
            !directGrant &&
            (!rowEditorPage || multipleConditions) &&
            organizationHint}
          {unifiedEditor &&
            subjectId &&
            !directGrant &&
            mapping.model_version !== model.model_version && (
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
          {!workspace && subjectType === "department" && (
            <Form.Item>
              <Checkbox
                checked={descendants}
                disabled={
                  directBaseGrant ? editingManualGrant || grantBusy : !editable || recipientLocked
                }
                onChange={(event) => {
                  const checked = event.target.checked;
                  setDescendants(checked);
                  if (directBaseGrant && subjectId) {
                    manualBase.selectSubject({
                      type: "department",
                      id: subjectId,
                      descendants: checked,
                    });
                  }
                }}
              >
                {t("knowledgeNetwork.dataPermissionDescendants")}
              </Checkbox>
            </Form.Item>
          )}

          {section === "base" && subjectType === "organization" && !missingOrganizationRoots && (
            <Form.Item>
              <Radio.Group
                value={descendants}
                disabled={!editable}
                onChange={(event) => setDescendants(event.target.value === true)}
                options={[
                  {
                    value: false,
                    label: t("knowledgeNetwork.dataPermissionOrganizationRootMembers"),
                  },
                  {
                    value: true,
                    label: t("knowledgeNetwork.dataPermissionOrganizationAllMembers"),
                  },
                ]}
              />
            </Form.Item>
          )}
          {section !== "base" && subjectType === "organization" && !descendants && (
            <Alert
              type="info"
              message={t("knowledgeNetwork.dataPermissionOrganizationRootMembers")}
              action={
                <AppButton type="link" disabled={!editable} onClick={() => setDescendants(true)}>
                  {t("knowledgeNetwork.dataPermissionOrganizationExpandScope")}
                </AppButton>
              }
            />
          )}

          {subjectType === "position" && !recipientLocked && (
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
          {rowEditorPage && subjectId && (directGrant || legacyGroups) && (
            <BusinessFormSectionTitle title={t("knowledgeNetwork.dataPermissionRowRulesTitle")} />
          )}
          {!workspace && section === "column" && directDataGrant && subjectId && (
            <BusinessFormSectionTitle
              title={t("knowledgeNetwork.dataPermissionColumnRulesTitle")}
            />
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
          {section === "row" && legacyGroups && (
            <Alert type="info" message={t("knowledgeNetwork.dataPermissionComplexRuleHint")} />
          )}
          {section === "row" &&
            subjectId &&
            manualData &&
            editable &&
            (workspace || (!editingManualGrant && !originalBinding)) &&
            canWriteFixed && (
              <Form.Item className={styles.rowMode}>
                <Radio.Group
                  aria-label={t("knowledgeNetwork.dataPermissionRule")}
                  value={directDataGrant ? "fixed" : "automatic"}
                  disabled={grantBusy}
                  onChange={(event) => {
                    const fixed = event.target.value === "fixed";
                    if (workspace) {
                      workspace.beforeChange(() => openWorkspaceEditor(!fixed));
                      return;
                    }
                    manualData.beforeChange(() => {
                      if (fixed) {
                        discardRecommendedPath();
                        setRelationNotice(false);
                      }
                      setFixedRule(fixed);
                    });
                  }}
                >
                  <Radio value="fixed">{t("knowledgeNetwork.dataPermissionFixedConditions")}</Radio>
                  <Radio value="automatic">
                    {t("knowledgeNetwork.dataPermissionIdentityConditions")}
                  </Radio>
                </Radio.Group>
              </Form.Item>
            )}
          {workspace && originalBinding && matchingBindings.length > 1 && (
            <Select
              aria-label={t("knowledgeNetwork.dataPermissionRule")}
              disabled={grantBusy}
              value={originalBinding.id}
              options={matchingBindings.map((binding) => ({
                label:
                  config?.templates.find((template) => template.id === binding.template_id)?.name ||
                  binding.id,
                value: binding.id,
              }))}
              onChange={(id) =>
                workspace.beforeChange(() =>
                  openWorkspaceEditor(
                    true,
                    matchingBindings.find((item) => item.id === id),
                  ),
                )
              }
            />
          )}
          {directBaseGrant ? (
            manualBase.controls
          ) : section !== "base" && !subjectId ? null : directDataGrant ? (
            manualData?.controls(recipientName, false)
          ) : (
            <>
              {section === "base" && (
                <BaseOperationPermissionEditor
                  choices={baseOperationChoices}
                  scopeControl={workspace?.departmentScope}
                  effect={baseEffect}
                  selected={baseOperations}
                  disabled={!editable}
                  onEffectChange={(effect, selected) => {
                    setBaseEffect(effect);
                    setBaseOperations(selected);
                  }}
                  onChange={setBaseOperations}
                />
              )}
              {section === "row" && (
                <>
                  {!multipleConditions && (
                    <section className={styles.scopeSection}>
                      <BusinessFormSectionTitle
                        title={t("knowledgeNetwork.dataPermissionRowRulesTitle")}
                        hint={t("knowledgeNetwork.dataPermissionScopeHelp")}
                      />

                      <Radio.Group
                        aria-label={t("knowledgeNetwork.dataPermissionConditionScope")}
                        value={simpleScope}
                        disabled={!editable}
                        onChange={(event) => selectScope(event.target.value as PermissionScope)}
                        className={styles.scopeOptions}
                      >
                        {simpleScope === "all" && (
                          <Radio.Button value="all">
                            {t("knowledgeNetwork.dataPermissionAllRows")}
                          </Radio.Button>
                        )}
                        {scopeOptions.map(({ value, label }) => (
                          <Radio.Button key={value} value={value}>
                            {simpleScope === value && <CheckOutlined />}
                            {label}
                          </Radio.Button>
                        ))}
                      </Radio.Group>
                      {missingDepartment ? (
                        <div className={styles.missingDepartment} role="status">
                          <strong>
                            {t("knowledgeNetwork.dataPermissionNoDepartmentEffect", {
                              recipient: recipientLabel,
                            })}
                          </strong>
                          <span>
                            {t("knowledgeNetwork.dataPermissionNoDepartmentHint", {
                              source:
                                matchingSystemName || t("knowledgeNetwork.dataPermissionLocal"),
                            })}
                          </span>
                          <AppButton
                            disabled={!editable}
                            onClick={() => selectScope("current_user")}
                          >
                            {t("knowledgeNetwork.dataPermissionSwitchToSelf")}
                          </AppButton>
                        </div>
                      ) : (
                        (userDepartmentMatch ||
                          (userOrganizationMatch && hasOrganizationRoots)) && (
                          <DepartmentMatchValues
                            result={departmentValues}
                            byOrganization={userOrganizationMatch}
                            sourceName={
                              matchingSystemName || t("knowledgeNetwork.dataPermissionLocal")
                            }
                            includeDescendants={simpleScope === "department_descendants"}
                          />
                        )
                      )}
                      {departmentMatch && subjectType !== "user" && (
                        <Typography.Text type="secondary">
                          {t("knowledgeNetwork.dataPermissionDepartmentValuesPerMember")}
                        </Typography.Text>
                      )}
                      {organizationScope && subjectType !== "user" && showOrganizationScope && (
                        <Typography.Text type="secondary">
                          {t("knowledgeNetwork.dataPermissionOrganizationPerMember")}
                        </Typography.Text>
                      )}
                    </section>
                  )}
                  {rowEditorPage &&
                    (relationNotice ||
                      (recommendedPath && recommendedPath.contextKey !== recommendationInputKey)) &&
                    simpleMatchMode === "relation_path" &&
                    simpleScope !== "all" && (
                      <Alert
                        type="info"
                        message={t("knowledgeNetwork.dataPermissionPathSelectionChanged")}
                      />
                    )}
                  {!multipleConditions &&
                    simpleScope !== "all" &&
                    !unavailableOrganizationRule &&
                    !missingDepartment &&
                    !departmentPending &&
                    matchEditor}
                  {!multipleConditions &&
                    simpleScope !== "all" &&
                    customValid &&
                    !unavailableOrganizationRule &&
                    !pendingFields.length &&
                    !incompatibleFields && (
                      <div className={styles.rowMatchActions}>
                        <AppButton
                          icon={<PlusOutlined />}
                          disabled={!editable}
                          onClick={addCondition}
                        >
                          {t("knowledgeNetwork.dataPermissionAddMatchingCondition")}
                        </AppButton>
                      </div>
                    )}
                </>
              )}
              {section === "row" && conditions.length > 0 && conditionEditor}
              {section === "column" && columnTable(false)}
            </>
          )}
          {!directGrant && (groupFieldIncompatible || incompatibleFields) && (
            <Alert
              type="warning"
              message={t("knowledgeNetwork.dataPermissionGroupFieldIncompatible")}
            />
          )}
          {!directGrant &&
            !groupFieldIncompatible &&
            !incompatibleFields &&
            pendingFields.length > 0 && (
              <Alert
                type="warning"
                message={t("knowledgeNetwork.dataPermissionGroupSourceChanged")}
                description={pendingFields.map((field) => {
                  const { dimension } = field;
                  const label = dimension.relation_path
                    ? `${objectName(dimension.relation_path.start_object_type_id)} · ${dimension.relation_path.start_property}`
                    : propertyName(dimension.property);
                  return (
                    <div key={field.id}>
                      {label} ↔ {simpleIdentityLabel(dimension.identity)}
                      <AppButton
                        type="link"
                        disabled={!editable}
                        onClick={() =>
                          confirmDirectIdentifiers(
                            label,
                            dimension.identity,
                            () =>
                              setConfirmedFields((current) => ({ ...current, [field.id]: field })),
                            Boolean(dimension.relation_path),
                          )
                        }
                      >
                        {t("knowledgeNetwork.dataPermissionConfirmIdentifierSource")}
                      </AppButton>
                    </div>
                  );
                })}
              />
            )}
          {!directGrant && section === "column" && invalidColumnMasks.length > 0 && (
            <Alert
              type="warning"
              message={t("knowledgeNetwork.dataPermissionColumnMaskInvalid", {
                properties: invalidColumnMasks.map(propertyName).join("、"),
              })}
            />
          )}
        </Form>
      )}
    </>
  );
  const grantReady = editorOpen && handledGrantEditorRequest === grantEditorRequest;
  const ruleList = (compact = false) => (
    <PermissionRuleList
      key={compact ? workspace?.subjectKind : "all"}
      compact={
        compact && workspace?.subjectKind
          ? { kind: workspace.subjectKind, selected: recipient, disabled: grantBusy }
          : undefined
      }
      toolbarActions={
        workspace ? undefined : (
          <>
            <AppButton
              type="primary"
              icon={<PlusOutlined />}
              disabled={(!editable || !mapping) && !canWriteManualUser && !canWriteManualRole}
              onClick={() => {
                if (mapping) openAuthorization();
                else onAddManual();
              }}
            >
              {t("knowledgeNetwork.dataPermissionAddAuthorization")}
            </AppButton>
          </>
        )
      }
      section={section}
      objectTypeRef={objectTypeRef}
      automaticRows={automaticRows}
      baseRows={manualRows}
      operationLabel={manualBase?.operationLabel}
      manualRevision={manualRevision}
      onEditManual={(subject) => {
        if (workspace) setListOpen(false);
        if (!workspace && unifiedEditor && mapping) openAuthorization(undefined, subject);
        else onEditManual(subject);
      }}
      canWriteUser={canWriteManualUser}
      canWriteRole={canWriteManualRole}
      propertyName={propertyName}
      users={users}
    />
  );
  const editorFooter = grantReady && (
    <div className={styles.authorizationDrawerFooter}>
      {section !== "base" && !subjectId && (
        <span role="status" className={styles.footerHint}>
          {t("knowledgeNetwork.dataPermissionChooseRecipientFirst")}
        </span>
      )}
      {section === "column" && subjectId && directDataGrant && manualData?.hint && (
        <span className={styles.footerHint} role="status">
          {manualData.hint}
        </span>
      )}
      {section === "column" && subjectId && !directDataGrant && (
        <span role="status" className={styles.footerHint}>
          {!Object.keys(model.all_properties ?? {}).length
            ? t("knowledgeNetwork.propertyAuthorizationNoProperty")
            : customColumns
              ? t("knowledgeNetwork.dataPermissionColumnSelection", {
                  count: Object.keys(columnGrants).length,
                })
              : clearingColumns
                ? t("knowledgeNetwork.dataPermissionClearColumns")
                : t("knowledgeNetwork.dataPermissionChooseColumns")}
        </span>
      )}
      {workspace && originalBinding && (
        <AppButton
          danger
          disabled={!editable}
          onClick={() => deleteAuthorization(originalBinding.id)}
        >
          {t("common.delete")}
        </AppButton>
      )}
      <AppButton disabled={grantBusy} onClick={cancelGrant}>
        {t("common.cancel")}
      </AppButton>
      {(!directDataGrant || manualData?.submit) && (
        <AppButton
          type="primary"
          disabled={grantConfirmationDisabled}
          loading={grantBusy}
          onClick={confirmGrant}
        >
          {section === "column" && directDataGrant && manualData?.changes
            ? t("knowledgeNetwork.propertyAuthorizationSave", { count: manualData.changes })
            : t("knowledgeNetwork.dataPermissionConfirmAuthorization")}
        </AppButton>
      )}
    </div>
  );
  const publishedColumnRules =
    section === "column" && recipient?.type === "department"
      ? getActiveRules().flatMap((binding) => {
          if (
            binding.subject.type !== "department" ||
            binding.subject.id !== recipient.id ||
            !!binding.subject.descendants !== recipient.descendants ||
            binding.limit ||
            binding.namespace?.source === "sso"
          )
            return [];
          const template = published.configuration.templates.find(
            (item) => item.id === binding.template_id,
          );
          return template ? [{ binding, template }] : [];
        })
      : [];
  const configuredRowRules =
    section === "row" && recipient
      ? getActiveRules().flatMap((binding) => {
          if (
            binding.subject.type !== recipient.type ||
            binding.subject.id !== recipient.id ||
            (recipient.type === "department" &&
              (!!binding.subject.descendants !== recipient.descendants ||
                binding.namespace?.source === "sso"))
          )
            return [];
          const template = published.configuration.templates.find(
            (item) => item.id === binding.template_id,
          );
          return template?.rows ? [{ binding, template }] : [];
        })
      : [];
  const describeRowRule = (template: PermissionTemplate) => {
    const rows = template.rows;
    if (!rows || !publishedMapping) return template.name;
    if (rows.all_data) return t("knowledgeNetwork.dataPermissionAllRows");
    const groups = rows.groups;
    if (
      !groups?.length ||
      groups.some((group) => group.some(({ dimension }) => !publishedMapping.dimensions[dimension]))
    )
      return template.name;
    const namespace = rowNamespace(publishedMapping, rows.namespace);
    const single = groups.length === 1 && groups[0].length === 1;
    return groups.map((group, groupIndex) => (
      <div className={styles.scopeCondition} key={groupIndex}>
        {groupIndex > 0 && <span>{t("knowledgeNetwork.rowFilterConditionGroupOr")}</span>}
        {group.map(({ dimension, scope }, index) => {
          const field = publishedMapping.dimensions[dimension];
          const path = field.relation_path;
          const steps = path && resolveSteps(relations, path.start_object_type_id, path.edges);
          const summary = steps?.length
            ? single
              ? relatedEffect(recordFieldInfo(field).field, scope, steps)
              : steps
                  .slice()
                  .reverse()
                  .map(({ name }) => name)
                  .join(" → ")
            : undefined;
          return (
            <div className={styles.scopeCondition} key={index}>
              {index > 0 && <span>{t("knowledgeNetwork.rowFilterConditionGroupAnd")}</span>}
              {summary && <strong>{summary}</strong>}
              {matchExpression(field, scope, namespace)}
            </div>
          );
        })}
      </div>
    ));
  };
  const emptyRowRules = !configuredRowRules.length && (
    <Typography.Text type="secondary">
      {t("knowledgeNetwork.rowFilterNoRuleSources")}
    </Typography.Text>
  );
  const rowResult = recipient && (
    <div className={styles.configuredRules}>
      {configuredRowRules.length > 0 && (
        <div className={styles.ruleResults}>
          {configuredRowRules.map(({ binding, template }) => (
            <div key={binding.id}>
              <strong>{t("knowledgeNetwork.dataPermissionConditionsTitle")}</strong>
              <div>{describeRowRule(template)}</div>
            </div>
          ))}
        </div>
      )}
      {recipient.type !== "department" && manualData
        ? manualData.controls(recipientName, true, emptyRowRules)
        : emptyRowRules}
    </div>
  );
  const canEditWorkspace = directBaseGrant
    ? manualBase?.canEdit
    : directDataGrant
      ? manualData?.canEdit
      : editable;
  const editorContent = (
    <>
      {grantEditorRequestError ? (
        <Alert type="warning" message={t("knowledgeNetwork.dataPermissionEditorUnavailable")} />
      ) : grantReady ? (
        <>
          {authorizationForm}
          {rowEditorPage &&
            !directGrant &&
            subjectId &&
            !missingDepartment &&
            !departmentPending &&
            (rowSummary || rowGuidance) &&
            (multipleConditions ||
              (matchEdited && !rowSummary) ||
              simpleScope === "all" ||
              unavailableOrganizationRule ||
              incompleteIdentitySource) && (
              <div
                role="status"
                className={styles.rowConfigurationSummary}
                data-ready={!!rowSummary}
              >
                <p>{rowSummary || rowGuidance}</p>
              </div>
            )}
        </>
      ) : (
        <Spin />
      )}
    </>
  );
  const workspaceResults =
    !workspace || !recipient
      ? null
      : !grantReady
        ? editorContent
        : section === "base"
          ? manualBase?.results
          : section === "row"
            ? rowResult
            : directDataGrant
              ? manualData?.controls(recipientName, true)
              : columnTable(true);
  const editorDrawer = (
    <Drawer
      open={
        workspace
          ? workspace.editing
          : Boolean(grantEditorRequest) || (!onGrantEditorRequestChange && grantReady)
      }
      width={
        section === "base"
          ? workspace
            ? "min(520px, 100vw)"
            : "min(760px, 100vw)"
          : section === "column"
            ? "min(1440px, 100vw)"
            : "min(960px, 100vw)"
      }
      rootClassName={
        section === "column"
          ? `${styles.authorizationDrawer} ${styles.columnDrawer}`
          : styles.authorizationDrawer
      }
      title={
        workspace ? (
          <div className={styles.drawerTitle}>
            {t(
              section === "base"
                ? "knowledgeNetwork.propertyAuthorizationTabBase"
                : section === "row"
                  ? "knowledgeNetwork.rowFilterTab"
                  : "knowledgeNetwork.propertyAuthorizationTabProperty",
            )}
            <span>{workspace.subjectName ?? recipientName ?? recipient?.id}</span>
          </div>
        ) : (
          (grantTitle ??
          t(
            originalBinding || editingManualGrant
              ? "knowledgeNetwork.dataPermissionEditAuthorization"
              : "knowledgeNetwork.dataPermissionAddAuthorization",
          ))
        )
      }
      maskClosable={false}
      destroyOnHidden
      onClose={cancelGrant}
      closable={!grantBusy}
      keyboard={!grantBusy}
      footer={editorFooter}
    >
      <div className={styles.editorBody}>
        {section === "column" && maskRefreshFailed && (
          <Alert
            type="error"
            message={t("knowledgeNetwork.propertyAuthorizationMaskRefreshFailed")}
            action={
              <AppButton onClick={() => setMaskReload((current) => current + 1)}>
                {t("common.retry")}
              </AppButton>
            }
          />
        )}
        {workspace?.editing && section !== "base" && workspace.departmentScope}
        {editorContent}
      </div>
    </Drawer>
  );
  const content = (
    <Form
      layout="vertical"
      colon={false}
      component="div"
      className={`${businessStyles.form} ${styles.panel} ${workspace ? styles.inlinePanel : ""}`}
    >
      {!mapping && config && (
        <Alert type="info" message={t("knowledgeNetwork.dataPermissionPublishModelFirst")} />
      )}
      {workspace ? (
        <>
          {recipient ? (
            <>
              <div className={styles.resultHeading}>
                <strong>
                  {t(
                    section === "base"
                      ? "knowledgeNetwork.dataPermissionOperationResults"
                      : section === "row"
                        ? "knowledgeNetwork.dataPermissionConfiguredRowRules"
                        : "knowledgeNetwork.dataPermissionColumnResults",
                  )}
                </strong>
                {canEditWorkspace && grantReady && (
                  <AppButton type="primary" disabled={grantBusy} onClick={workspace.onEdit}>
                    {t(
                      section === "row"
                        ? "knowledgeNetwork.dataPermissionEditConditions"
                        : "knowledgeNetwork.dataPermissionEditAuthorization",
                    )}
                  </AppButton>
                )}
              </div>
              {workspaceResults}
            </>
          ) : (
            <div className={styles.chooseSubject}>
              <SafetyCertificateOutlined aria-hidden />
              <h3>{t(`knowledgeNetwork.dataPermissionSelectSubject.${workspace.subjectKind}`)}</h3>
              <p>
                {t(
                  section === "row"
                    ? "knowledgeNetwork.rowFilterSelectSubjectDescription"
                    : section === "column"
                      ? "knowledgeNetwork.propertyAuthorizationSelectSubjectDescription"
                      : "knowledgeNetwork.dataPermissionSelectBaseSubjectDescription",
                )}
              </p>
            </div>
          )}
          <Drawer
            open={listOpen}
            width="min(1080px, 100vw)"
            title={t("knowledgeNetwork.dataPermissionViewGrants")}
            onClose={() => setListOpen(false)}
            destroyOnHidden
          >
            {ruleList()}
          </Drawer>
        </>
      ) : (
        <>{ruleList()}</>
      )}

      {editorDrawer}
      {operationError && (
        <Alert
          type="error"
          closable
          onClose={() => setOperationError(undefined)}
          message={operationError}
        />
      )}
      {!config && <Alert type="error" message={t("knowledgeNetwork.dataPermissionInvalidJson")} />}
    </Form>
  );
  if (!workspace) return content;
  const needsFullList = [...automaticRows, ...manualRows].some(
    (row) =>
      !["department", "user", "role"].includes(row.subjectType) ||
      row.departmentDirectory?.source === "sso" ||
      Boolean(row.subjectLimit),
  );
  const granted = workspace.onlyGranted && (
    <>
      {ruleList(true)}
      {needsFullList && (
        <AppButton
          type="link"
          disabled={grantBusy}
          onClick={() => workspace.beforeChange(() => setListOpen(true))}
        >
          {t("knowledgeNetwork.dataPermissionViewGrants")}
        </AppButton>
      )}
    </>
  );
  return workspace.renderLayout(granted, content);
}
