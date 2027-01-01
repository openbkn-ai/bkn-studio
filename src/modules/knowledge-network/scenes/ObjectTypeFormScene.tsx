/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Form, Input, Select, Spin, Alert } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import { useAppServices } from "@/framework/context/use-app-services";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { ResourceFormStepsShell } from "@/modules/knowledge-network/components/shared/ResourceFormStepsShell";
import {
  ObjectTypeDataAttributeEditor,
  type ObjectTypeDataAttributeEditorHandle,
  type ObjectTypeDeclarationEditing,
} from "@/modules/knowledge-network/components/object-type/data-attribute/ObjectTypeDataAttributeEditor";
import { validateObjectTypeDataProperties } from "@/modules/knowledge-network/components/object-type/data-attribute/constants";
import {
  areDataPropertiesEqual,
  areDataSourcesEqual,
} from "@/modules/knowledge-network/components/object-type/data-attribute/object-type-data-attribute-editor.utils";
import { ObjectTypePropertyListEditor } from "@/modules/knowledge-network/components/object-type/data-attribute/ObjectTypePropertyListEditor";
import {
  ObjectTypeDataOriginFields,
  type ObjectTypeDataOriginValues,
} from "@/modules/knowledge-network/components/object-type/ObjectTypeDataOriginFields";
import {
  ObjectTypeLogicAttributeEditor,
  type ObjectTypeLogicAttributeExternalError,
  type ObjectTypeLogicAttributeEditorHandle,
} from "@/modules/knowledge-network/components/object-type/logic-attribute/ObjectTypeLogicAttributeEditor";
import {
  DEFAULT_RESOURCE_ICON,
  ResourceIconSelect,
} from "@/modules/knowledge-network/components/shared/ResourceIconSelect";
import {
  DEFAULT_RESOURCE_COLOR,
  ResourceColorSelect,
} from "@/modules/knowledge-network/components/shared/ResourceColorSelect";
import {
  ResourceTagsSelect,
  validateKnowledgeNetworkTags,
} from "@/modules/knowledge-network/components/shared/ResourceTagsSelect";
import {
  DefinitionAliasField,
  DefinitionLifecycleFields,
} from "@/modules/knowledge-network/components/definition-declarations/DefinitionDeclarationFields";
import { DefinitionRefusal } from "@/modules/knowledge-network/components/definition-declarations/DefinitionRefusal";
import { useDatasetCatalogs } from "@/modules/knowledge-network/hooks/useDatasetCatalogs";
import { useKnowledgeNetworkCanModify } from "@/modules/knowledge-network/hooks/useKnowledgeNetworkCanModify";
import { knowledgeNetworkReturnPath } from "@/modules/knowledge-network/lib/knowledge-network-navigation";
import {
  RESOURCE_IDENTIFIER_PATTERN,
  RESOURCE_ID_MAX_LENGTH,
  RESOURCE_NAME_COUNT,
  RESOURCE_NAME_MAX_LENGTH,
} from "@/modules/knowledge-network/lib/resource-constraints";
import {
  createKnowledgeNetworkObjectType,
  getKnowledgeNetworkObjectType,
  getKnowledgeNetworkObjectTypeDetail,
  listBoundObjectTypeResourceFields,
  listKnowledgeNetworkConceptGroups,
  listKnowledgeNetworkObjectTypePage,
  listKnowledgeNetworkValueTypes,
  listObjectTypeResourceFields,
  updateKnowledgeNetworkObjectType,
  validateKnowledgeNetworkObjectType,
} from "@/modules/knowledge-network/services/knowledge-network.service";
import {
  readDeclarationRefusal,
  type DeclarationRefusal,
} from "@/modules/knowledge-network/services/shared/declaration-errors";
import { isDefinitionLevelRefusal } from "@/modules/knowledge-network/services/shared/definition-refusals";
import {
  type DefinitionDeclarationFormValues,
  fromDefinitionDeclarationForm,
  toDefinitionDeclarationForm,
} from "@/modules/knowledge-network/utils/definition-declarations";
import { objectTypeSaveErrorMessage } from "@/modules/knowledge-network/utils/object-type-save-error";
import type {
  ConceptGroupRecord,
  DataPropertyDeclarationBaseline,
  DefinitionDeclarations,
  KnowledgeNetworkObjectTypeMutationPayload,
  ObjectTypeDataProperty,
  ObjectTypeDataSource,
  ObjectTypeLogicProperty,
  ValueType,
} from "@/modules/knowledge-network/types/knowledge-network";

import styles from "./ObjectTypeFormScene.module.css";
import { useFormDirty } from "@/modules/knowledge-network/hooks/use-form-dirty";
import { useAssistantPage } from "@/shared/assistant";

const LOGIC_PROPERTY_ERROR_PATTERNS = [
  /\u903b\u8f91\u5c5e\u6027\[([^\]]+)\]/i,
  /logic property\[([^\]]+)\]/i,
];

type BasicFormValues = DefinitionDeclarationFormValues &
  ObjectTypeDataOriginValues & {
    color: string;
    conceptGroupIds: string[];
    description: string;
    icon?: string;
    id?: string;
    name: string;
    tags: string[];
  };

type ObjectTypeFormSceneProps = {
  mode: "create" | "edit";
};

export function ObjectTypeFormScene({ mode }: ObjectTypeFormSceneProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { message, modal } = useAppServices();
  const { networkId = "", objectTypeId = "" } = useParams<{
    networkId: string;
    objectTypeId?: string;
  }>();
  const [basicForm] = Form.useForm<BasicFormValues>();
  const dataAttributeRef = useRef<ObjectTypeDataAttributeEditorHandle>(null);
  const logicAttributeRef = useRef<ObjectTypeLogicAttributeEditorHandle>(null);
  const [loading, setLoading] = useState(mode === "edit");
  const [submitting, setSubmitting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [conceptGroups, setConceptGroups] = useState<ConceptGroupRecord[]>([]);
  const [currentStep, setCurrentStep] = useState(0);
  const [doneStep, setDoneStep] = useState(0);
  const [basicValue, setBasicValue] = useState<BasicFormValues | null>(null);
  const [dataProperties, setDataProperties] = useState<ObjectTypeDataProperty[]>([]);
  const [dataSource, setDataSource] = useState<ObjectTypeDataSource | undefined>();
  const [savedResourceId, setSavedResourceId] = useState<string>();
  // An object type that is bound to data stays bound: the origin is chosen before that only.
  const [choosesOrigin, setChoosesOrigin] = useState(mode === "create");
  const datasetCatalogs = useDatasetCatalogs(Form.useWatch("dataOrigin", basicForm) === "dataset");
  const [logicProperties, setLogicProperties] = useState<ObjectTypeLogicProperty[]>([]);
  const [logicValidationError, setLogicValidationError] =
    useState<ObjectTypeLogicAttributeExternalError | null>(null);
  const canModifyNetwork = useKnowledgeNetworkCanModify(networkId);
  const [valueTypes, setValueTypes] = useState<ValueType[]>([]);
  const [valueTypesFailed, setValueTypesFailed] = useState(false);
  const [declarationRefusal, setDeclarationRefusal] = useState<DeclarationRefusal | null>(null);
  // A refusal of the aliases or lifecycle, shown in the basic info.
  const [definitionRefusal, setDefinitionRefusal] = useState<DeclarationRefusal | null>(null);
  const definitionBaseline = useRef<DefinitionDeclarations | undefined>(undefined);
  // What the declarations were when the object type was read; a save sends only what changed.
  const declarationBaseline = useRef<DataPropertyDeclarationBaseline>(new Map());
  // Not edited in the form; sent back so a save keeps it.
  const incrementalKey = useRef<string | undefined>(undefined);
  const [pageTitle, setPageTitle] = useState(
    mode === "edit"
      ? t("knowledgeNetwork.objectTypeEditTitle")
      : t("knowledgeNetwork.objectTypeCreateTitle"),
  );

  const listPath = `/knowledge-network/workspace/${networkId}/object-types`;
  const returnPath = knowledgeNetworkReturnPath(networkId, location.state, listPath);

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      const leaveMessage = t("knowledgeNetwork.objectTypeUnsavedLeaveDescription");
      event.preventDefault();
      event.returnValue = leaveMessage;
      return leaveMessage;
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [t]);
  const edits = useFormDirty(
    () => [basicForm.getFieldsValue(true) as unknown, dataProperties, dataSource, logicProperties],
    !loading,
  );
  useAssistantPage({ context: { dirty: edits.dirty } });

  const reloadValueTypes = useCallback(async () => {
    try {
      const list = await listKnowledgeNetworkValueTypes(networkId);
      setValueTypes(list);
      setValueTypesFailed(false);
      return list;
    } catch {
      setValueTypesFailed(true);
      return [];
    }
  }, [networkId]);

  useEffect(() => {
    if (networkId) {
      void reloadValueTypes();
    }
  }, [networkId, reloadValueTypes]);

  useEffect(() => {
    const loadData = async () => {
      if (!networkId) {
        return;
      }

      try {
        const groups = await listKnowledgeNetworkConceptGroups(networkId);
        setConceptGroups(groups);

        if (mode === "edit" && objectTypeId) {
          setLoading(true);
          const detail = await getKnowledgeNetworkObjectTypeDetail(networkId, objectTypeId);
          if (!detail) {
            throw new Error(t("common.notFound"));
          }
          const nextBasic: BasicFormValues = {
            color: detail.color || DEFAULT_RESOURCE_COLOR,
            conceptGroupIds: detail.conceptGroupIds,
            dataOrigin: detail.dataSource ? "existing" : "none",
            description: detail.description,
            icon: detail.icon || DEFAULT_RESOURCE_ICON,
            id: detail.id,
            name: detail.name,
            tags: detail.tags,
            ...toDefinitionDeclarationForm(detail.declarations),
          };
          incrementalKey.current = detail.incrementalKey;
          definitionBaseline.current = detail.declarations
            ? structuredClone(detail.declarations)
            : undefined;
          setBasicValue(nextBasic);
          setPageTitle(detail.name);
          basicForm.setFieldsValue(nextBasic);
          setDataProperties(
            detail.dataProperties.length > 0
              ? detail.dataProperties.map((item) => ({ ...item }))
              : [],
          );
          declarationBaseline.current = new Map(
            detail.dataProperties.flatMap((item) =>
              item.declarations ? [[item.name, structuredClone(item.declarations)] as const] : [],
            ),
          );
          setDataSource(detail.dataSource);
          setSavedResourceId(detail.dataSource?.id);
          setChoosesOrigin(!detail.dataSource);
          setLogicProperties(detail.logicProperties.map((item) => ({ ...item })));
          setDoneStep(2);
        }
      } catch (error) {
        setLoadError(extractRequestErrorMessage(error));
      } finally {
        setLoading(false);
      }
    };

    void loadData();
  }, [basicForm, mode, networkId, objectTypeId, t]);

  const readResourceFields = useCallback(
    (resourceId: string) =>
      mode === "edit" && objectTypeId && resourceId === savedResourceId
        ? listBoundObjectTypeResourceFields(networkId, objectTypeId, resourceId)
        : listObjectTypeResourceFields(networkId, resourceId),
    [mode, networkId, objectTypeId, savedResourceId],
  );

  const steps = useMemo(
    () => [
      { title: t("common.basicInfo") },
      { title: t("knowledgeNetwork.objectTypeDataProperty") },
      { title: t("knowledgeNetwork.objectTypeLogicProperty") },
    ],
    [t],
  );

  const logicPropertyNames = useMemo(
    () => logicProperties.map((item) => item.name),
    [logicProperties],
  );

  const extractLogicPropertyNameFromError = (errorMessage: string) => {
    for (const pattern of LOGIC_PROPERTY_ERROR_PATTERNS) {
      const matched = pattern.exec(errorMessage);
      if (matched?.[1]?.trim()) {
        return matched[1].trim();
      }
    }
    return null;
  };

  const conceptGroupOptions = useMemo(
    () =>
      conceptGroups.map((item) => ({
        label: item.name,
        value: item.id,
      })),
    [conceptGroups],
  );

  const declarationEditing = useMemo<ObjectTypeDeclarationEditing>(
    () => ({
      canModifyValueTypes: canModifyNetwork,
      networkId,
      refusal: declarationRefusal,
      reloadValueTypes,
      valueTypes,
      valueTypesFailed,
    }),
    [
      canModifyNetwork,
      declarationRefusal,
      networkId,
      reloadValueTypes,
      valueTypes,
      valueTypesFailed,
    ],
  );

  const dataAttributeBasicValue = useMemo(
    () =>
      basicValue
        ? {
            color: basicValue.color,
            icon: basicValue.icon,
            name: basicValue.name,
          }
        : null,
    [basicValue],
  );

  const handleDataAttributeChange = useCallback(
    ({
      dataProperties: nextProperties,
      dataSource: nextDataSource,
    }: {
      dataProperties: ObjectTypeDataProperty[];
      dataSource?: ObjectTypeDataSource;
    }) => {
      setDataProperties((current) =>
        areDataPropertiesEqual(current, nextProperties) ? current : nextProperties,
      );
      setDataSource((current) =>
        areDataSourcesEqual(current, nextDataSource) ? current : nextDataSource,
      );
    },
    [],
  );

  const syncDataAttributeState = useCallback(
    (nextProperties: ObjectTypeDataProperty[], nextDataSource?: ObjectTypeDataSource) => {
      setDataProperties((current) =>
        areDataPropertiesEqual(current, nextProperties) ? current : nextProperties,
      );
      setDataSource((current) =>
        areDataSourcesEqual(current, nextDataSource) ? current : nextDataSource,
      );
    },
    [],
  );

  const goBack = () => {
    void modal.confirm({
      title: t("knowledgeNetwork.objectTypeUnsavedLeaveTitle"),
      content: t("knowledgeNetwork.objectTypeUnsavedLeaveDescription"),
      cancelText: t("common.cancel"),
      okText: t("knowledgeNetwork.objectTypeUnsavedLeaveOk"),
      onOk: () => {
        void navigate(returnPath);
      },
    });
  };

  const syncBasicValueFromForm = async (): Promise<BasicFormValues | null> => {
    try {
      const values = await basicForm.validateFields();
      setBasicValue(values);
      if (mode === "edit") {
        setPageTitle(values.name.trim() || t("knowledgeNetwork.objectTypeEditTitle"));
      }
      return values;
    } catch {
      return null;
    }
  };

  const handleBasicNext = async () => {
    const values = await syncBasicValueFromForm();
    if (!values) {
      return;
    }

    setDoneStep((prev) => Math.max(prev, 1));
    setCurrentStep(1);
  };

  const handleDataPrev = async () => {
    try {
      const values = await dataAttributeRef.current?.getDataProperties();
      if (values) {
        syncDataAttributeState(values.dataProperties, values.dataSource);
      }
      setCurrentStep(0);
    } catch {
      // keep current step
    }
  };

  const handleDataNext = async () => {
    try {
      const values = await dataAttributeRef.current?.validateFields();
      if (!values) {
        return;
      }
      syncDataAttributeState(values.dataProperties, values.dataSource);
      setDoneStep((prev) => Math.max(prev, 2));
      setCurrentStep(2);
    } catch {
      // validation message handled in editor
    }
  };

  const handleLogicPrev = async () => {
    try {
      const values = await logicAttributeRef.current?.validateFields();
      if (values) {
        setLogicProperties(values.logicProperties);
      }
      setCurrentStep(1);
    } catch {
      setCurrentStep(1);
    }
  };

  const handleSubmit = async () => {
    let normalizedBasicValue = basicValue;
    let normalizedDataProperties = dataProperties;
    let normalizedDataSource = dataSource;
    let normalizedLogicProperties = logicProperties;

    if (currentStep === 0) {
      try {
        normalizedBasicValue = await basicForm.validateFields();
        setBasicValue(normalizedBasicValue);
      } catch {
        setCurrentStep(0);
        return;
      }
    } else {
      const storedBasicValue = basicForm.getFieldsValue(true) as Partial<BasicFormValues>;
      normalizedBasicValue = basicValue
        ? {
            color: storedBasicValue.color ?? basicValue.color,
            conceptGroupIds: storedBasicValue.conceptGroupIds ?? basicValue.conceptGroupIds,
            dataOrigin: storedBasicValue.dataOrigin ?? basicValue.dataOrigin,
            datasetCatalogId: storedBasicValue.datasetCatalogId ?? basicValue.datasetCatalogId,
            datasetName: storedBasicValue.datasetName ?? basicValue.datasetName,
            description: storedBasicValue.description ?? basicValue.description,
            icon: storedBasicValue.icon ?? basicValue.icon,
            id: storedBasicValue.id ?? basicValue.id,
            name: storedBasicValue.name ?? basicValue.name,
            tags: storedBasicValue.tags ?? basicValue.tags,
            aliases: storedBasicValue.aliases ?? basicValue.aliases,
            lifecycleReason: storedBasicValue.lifecycleReason ?? basicValue.lifecycleReason,
            lifecycleStatus: storedBasicValue.lifecycleStatus ?? basicValue.lifecycleStatus,
            replacedBy: storedBasicValue.replacedBy ?? basicValue.replacedBy,
          }
        : null;
      if (normalizedBasicValue) {
        setBasicValue(normalizedBasicValue);
      }
    }

    if (!normalizedBasicValue?.name?.trim()) {
      setCurrentStep(0);
      return;
    }

    try {
      const dataValues = await dataAttributeRef.current?.validateFields();
      if (dataValues) {
        normalizedDataProperties = dataValues.dataProperties;
        normalizedDataSource = dataValues.dataSource;
        syncDataAttributeState(dataValues.dataProperties, dataValues.dataSource);
      }
    } catch {
      setCurrentStep(1);
      return;
    }

    try {
      const logicValues = await logicAttributeRef.current?.validateFields();
      if (logicValues) {
        normalizedLogicProperties = logicValues.logicProperties;
        setLogicProperties(logicValues.logicProperties);
      }
    } catch {
      return;
    }

    const { dataOrigin, datasetCatalogId = "", datasetName, name } = normalizedBasicValue;
    const newDataset =
      dataOrigin === "dataset"
        ? { catalogId: datasetCatalogId, name: (datasetName ?? name).trim() }
        : undefined;
    if (dataOrigin === "dataset" || dataOrigin === "none") {
      // A resource chosen before the origin was changed no longer counts.
      normalizedDataSource = undefined;
      normalizedDataProperties = normalizedDataProperties.map((property) => ({
        ...property,
        mappedField: undefined,
        mappedFieldMissing: undefined,
      }));
    }

    // The data step let an empty list pass while no logic property needed it.
    const dataResult = validateObjectTypeDataProperties(normalizedDataProperties, {
      dataSource: normalizedDataSource,
      logicProperties: normalizedLogicProperties,
      newDataset,
    });
    if (!dataResult.valid) {
      void message.error(t(`knowledgeNetwork.${dataResult.messageKey}`));
      setCurrentStep(1);
      return;
    }

    const payload: KnowledgeNetworkObjectTypeMutationPayload = {
      color: normalizedBasicValue.color,
      conceptGroupIds: normalizedBasicValue.conceptGroupIds,
      dataProperties: normalizedDataProperties,
      dataSource: normalizedDataSource,
      declarationBaseline: declarationBaseline.current,
      definitionDeclarationEdit: {
        baseline: definitionBaseline.current,
        current: fromDefinitionDeclarationForm(normalizedBasicValue),
      },
      description: normalizedBasicValue.description,
      icon: normalizedBasicValue.icon,
      id: normalizedBasicValue.id,
      incrementalKey: mode === "edit" ? incrementalKey.current : undefined,
      logicProperties: normalizedLogicProperties,
      name: normalizedBasicValue.name,
      newDataset,
      tags: normalizedBasicValue.tags,
    };

    setSubmitting(true);
    setLogicValidationError(null);
    setDeclarationRefusal(null);
    setDefinitionRefusal(null);
    try {
      await validateKnowledgeNetworkObjectType(
        networkId,
        payload,
        mode === "edit" ? objectTypeId : undefined,
      );
      if (mode === "edit" && objectTypeId) {
        await updateKnowledgeNetworkObjectType(networkId, objectTypeId, payload);
      } else {
        await createKnowledgeNetworkObjectType(networkId, payload);
      }

      void message.success(
        newDataset
          ? t("knowledgeNetwork.objectTypeDataset.created", {
              catalog:
                datasetCatalogs.catalogs?.find((item) => item.id === newDataset.catalogId)?.name ??
                newDataset.catalogId,
              fields: normalizedDataProperties.length,
              name: newDataset.name,
            })
          : t("common.success"),
      );
      void navigate(returnPath);
    } catch (error) {
      const refusal = readDeclarationRefusal(error);
      if (refusal && isDefinitionLevelRefusal(refusal)) {
        // Shown in the basic info, where the aliases and lifecycle are.
        setDefinitionRefusal(refusal);
        setCurrentStep(0);
        return;
      }
      if (refusal) {
        // Shown above the data properties, at the property it names.
        setDeclarationRefusal(refusal);
        setCurrentStep(1);
        return;
      }
      const errorMessage = objectTypeSaveErrorMessage(error);
      const logicPropertyName = extractLogicPropertyNameFromError(errorMessage);
      if (logicPropertyName) {
        setLogicValidationError({
          message: errorMessage,
          propertyName: logicPropertyName,
          serial: Date.now(),
        });
        setCurrentStep(2);
      }
      void message.error(errorMessage);
    } finally {
      setSubmitting(false);
    }
  };

  // The data origin decides how the properties are checked, so their step cannot be skipped.
  const reachableStep = currentStep === 0 && choosesOrigin ? Math.min(doneStep, 1) : doneStep;

  const handleStepChange = (nextStep: number) => {
    if (nextStep === currentStep || nextStep > reachableStep) {
      return;
    }
    if (nextStep === 2 && currentStep === 1) {
      void handleDataNext();
      return;
    }

    void (async () => {
      try {
        if (nextStep === 1 && currentStep === 2) {
          const values = await logicAttributeRef.current?.validateFields();
          if (values) {
            setLogicProperties(values.logicProperties);
          }
        }

        if (nextStep === 0 && currentStep >= 1) {
          const values = await dataAttributeRef.current?.getDataProperties();
          if (values) {
            syncDataAttributeState(values.dataProperties, values.dataSource);
          }
        }

        if (currentStep === 0) {
          const basicValues = await syncBasicValueFromForm();
          if (!basicValues) {
            return;
          }
        }

        setCurrentStep(nextStep);
      } catch {
        // Validation feedback is displayed by the editor; keep the current step.
      }
    })();
  };

  const searchReplacements = useCallback(
    async (keyword: string) =>
      (
        await listKnowledgeNetworkObjectTypePage(networkId, {
          direction: "asc",
          limit: 20,
          namePattern: keyword || undefined,
          offset: 0,
          sort: "name",
        })
      ).entries,
    [networkId],
  );
  const resolveReplacement = useCallback(
    // The select says itself when the replacement is gone or hidden; no error toast.
    async (id: string) =>
      (await getKnowledgeNetworkObjectType(networkId, id, { skipErrorToast: true })) ?? undefined,
    [networkId],
  );

  const renderStepContent = () => {
    if (currentStep === 0) {
      return (
        <div className={styles.basicForm}>
          {definitionRefusal ? (
            <DefinitionRefusal
              networkId={networkId}
              refusal={definitionRefusal}
              saved={{ id: mode === "edit" ? objectTypeId : basicValue?.id, kind: "object_type" }}
            />
          ) : null}
          <Form
            colon={false}
            form={basicForm}
            onValuesChange={edits.changed}
            initialValues={{
              color: DEFAULT_RESOURCE_COLOR,
              aliases: [],
              conceptGroupIds: [],
              dataOrigin: "existing",
              description: "",
              icon: DEFAULT_RESOURCE_ICON,
              lifecycleStatus: "active",
              tags: [],
            }}
            labelAlign="left"
            labelCol={{ flex: "160px" }}
            wrapperCol={{ flex: "auto" }}
          >
            <Form.Item
              label={t("knowledgeNetwork.objectTypeName")}
              name="name"
              rules={[
                { message: t("knowledgeNetwork.objectTypeNameRequired"), required: true },
                {
                  max: RESOURCE_NAME_MAX_LENGTH,
                  message: t("knowledgeNetwork.objectTypeNameMaxLength"),
                },
              ]}
            >
              <Input count={RESOURCE_NAME_COUNT} showCount />
            </Form.Item>
            <DefinitionAliasField hintInTooltip ownNameFields={["name"]} />
            <Form.Item
              label="ID"
              name="id"
              rules={[
                {
                  max: RESOURCE_ID_MAX_LENGTH,
                  message: t("knowledgeNetwork.objectTypeNameMaxLength"),
                },
                {
                  message: t("knowledgeNetwork.objectTypeIdPattern"),
                  pattern: RESOURCE_IDENTIFIER_PATTERN,
                },
              ]}
            >
              <Input disabled={mode === "edit"} maxLength={RESOURCE_ID_MAX_LENGTH} showCount />
            </Form.Item>
            {choosesOrigin ? (
              <ObjectTypeDataOriginFields
                catalogs={datasetCatalogs.catalogs}
                catalogsFailed={datasetCatalogs.failed}
                onReloadCatalogs={() => void datasetCatalogs.reload()}
              />
            ) : null}
            <Form.Item label={t("knowledgeNetwork.iconField")} name="icon">
              <ResourceIconSelect inModal={false} />
            </Form.Item>
            <Form.Item label={t("knowledgeNetwork.color")} name="color">
              <ResourceColorSelect inModal={false} />
            </Form.Item>
            <Form.Item
              label={t("common.tag")}
              name="tags"
              rules={[
                {
                  validator: (rule, value) => validateKnowledgeNetworkTags(t, rule, value),
                },
              ]}
            >
              <ResourceTagsSelect />
            </Form.Item>
            <Form.Item label={t("knowledgeNetwork.objectTypeConceptGroups")} name="conceptGroupIds">
              <Select
                allowClear
                mode="multiple"
                optionFilterProp="label"
                options={conceptGroupOptions}
                placeholder={t("knowledgeNetwork.objectTypeConceptGroupsPlaceholder")}
              />
            </Form.Item>
            <Form.Item label={t("knowledgeNetwork.descriptionField")} name="description">
              <Input.TextArea autoSize={{ minRows: 6, maxRows: 10 }} maxLength={1000} showCount />
            </Form.Item>
            <DefinitionLifecycleFields
              definitionId={mode === "edit" ? objectTypeId : undefined}
              hintInTooltip
              resolveReplacement={resolveReplacement}
              searchReplacements={searchReplacements}
            />
          </Form>
        </div>
      );
    }

    if (currentStep === 1) {
      if (!basicValue || !dataAttributeBasicValue) {
        return null;
      }

      return (
        <div className={styles.dataAttributePanel}>
          {choosesOrigin && basicValue.dataOrigin !== "existing" ? (
            <ObjectTypePropertyListEditor
              dataProperties={dataProperties}
              dataSource={dataSource}
              declarations={declarationEditing}
              forDataset={basicValue.dataOrigin === "dataset"}
              logicPropertyNames={logicPropertyNames}
              onChange={handleDataAttributeChange}
              ref={dataAttributeRef}
            />
          ) : (
            <ObjectTypeDataAttributeEditor
              basicValue={dataAttributeBasicValue}
              dataProperties={dataProperties}
              dataSource={dataSource}
              declarations={declarationEditing}
              logicPropertyNames={logicPropertyNames}
              networkId={networkId}
              onChange={handleDataAttributeChange}
              readResourceFields={readResourceFields}
              ref={dataAttributeRef}
            />
          )}
        </div>
      );
    }

    if (!basicValue) {
      return null;
    }

    return (
      <div className={styles.logicAttributePanel}>
        <ObjectTypeLogicAttributeEditor
          basicValue={{
            color: basicValue.color,
            icon: basicValue.icon,
            name: basicValue.name,
          }}
          dataProperties={dataProperties}
          externalError={logicValidationError}
          logicProperties={logicProperties}
          networkId={networkId}
          objectTypeId={objectTypeId ?? ""}
          onChange={setLogicProperties}
          ref={logicAttributeRef}
        />
      </div>
    );
  };

  if (loading) {
    return (
      <ResourceFormStepsShell
        currentStep={0}
        doneStep={0}
        onBack={goBack}
        steps={steps}
        title={pageTitle}
      >
        <div className={styles.loadingState}>
          <Spin />
        </div>
      </ResourceFormStepsShell>
    );
  }

  const stepActions = loadError
    ? undefined
    : currentStep === 0
      ? {
          next: {
            loading: submitting,
            onClick: () => {
              void handleBasicNext();
            },
            text: t("common.next"),
          },
        }
      : currentStep === 1
        ? {
            prev: {
              onClick: () => {
                void handleDataPrev();
              },
              text: t("common.previous"),
            },
            next: {
              onClick: () => {
                void handleDataNext();
              },
              text: t("common.next"),
            },
          }
        : {
            prev: {
              onClick: () => {
                void handleLogicPrev();
              },
              text: t("common.previous"),
            },
            save: {
              loading: submitting,
              onClick: () => {
                void handleSubmit();
              },
              text: t("knowledgeNetwork.objectTypeSaveAndExit"),
            },
          };

  return (
    <div style={{ display: "contents" }} {...edits.watch}>
      <ResourceFormStepsShell
        actions={stepActions}
        currentStep={currentStep}
        doneStep={reachableStep}
        onBack={goBack}
        onStepChange={handleStepChange}
        steps={steps}
        title={pageTitle}
      >
        {loadError ? (
          <Alert className={styles.loadError} message={loadError} showIcon type="error" />
        ) : null}
        {loadError ? null : renderStepContent()}
      </ResourceFormStepsShell>
    </div>
  );
}
