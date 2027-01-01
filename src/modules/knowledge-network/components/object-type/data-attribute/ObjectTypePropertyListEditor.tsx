/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { DeleteOutlined, EditOutlined, PlusOutlined } from "@ant-design/icons";
import { Alert, Checkbox, Empty, Input, Radio, Select, Table, Tooltip } from "antd";
import type { TableProps } from "antd";
import type { TFunction } from "i18next";
import { type Ref, useImperativeHandle, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAppServices } from "@/framework/context/use-app-services";
import { AppButton } from "@/framework/ui/common/AppButton";
import { PROPERTY_DISPLAY_NAME_COUNT } from "@/modules/knowledge-network/lib/resource-constraints";
import type {
  ObjectTypeDataProperty,
  ObjectTypeDataSource,
} from "@/modules/knowledge-network/types/knowledge-network";
import {
  checkPropertyDeclarations,
  fitDeclarationsToType,
  normalizeDeclarations,
} from "@/modules/knowledge-network/utils/property-declarations";

import {
  canBeDatasetField,
  canBeDisplayKey,
  canBePrimaryKey,
  DATA_PROPERTY_NAME_PATTERN,
  DATA_PROPERTY_TYPES,
  DATASET_FIELD_NAME_PATTERN,
  DATASET_FIELD_TYPES,
  type ObjectTypeDataPropertyValidationResult,
  validateObjectTypeDataProperties,
} from "./constants";
import type {
  ObjectTypeDataAttributeEditorHandle,
  ObjectTypeDeclarationEditing,
} from "./ObjectTypeDataAttributeEditor";
import { ObjectTypeDataAttributeFormDrawer } from "./ObjectTypeDataAttributeFormDrawer";
import { PropertyDeclarationIssues } from "./PropertyDeclarationIssues";
import styles from "./ObjectTypePropertyListEditor.module.css";

const DATASET = "knowledgeNetwork.objectTypeDataset";

type ObjectTypePropertyListEditorProps = {
  dataProperties: ObjectTypeDataProperty[];
  /** Handed back as given, so that a resource chosen before stays chosen. */
  dataSource?: ObjectTypeDataSource;
  declarations: ObjectTypeDeclarationEditing;
  /** The save makes a Dataset: every property has to fit one of its fields. */
  forDataset: boolean;
  logicPropertyNames: string[];
  onChange: (value: {
    dataProperties: ObjectTypeDataProperty[];
    dataSource?: ObjectTypeDataSource;
  }) => void;
  ref?: Ref<ObjectTypeDataAttributeEditorHandle>;
};

type PropertyRow = { index: number; property: ObjectTypeDataProperty };

/** The rows that were filled in, with a missing display name taken from the name. */
function filledProperties(properties: ObjectTypeDataProperty[]) {
  return properties
    .filter((item) => item.name.trim() || item.displayName.trim())
    .map((item) => ({ ...item, displayName: item.displayName.trim() || item.name.trim() }));
}

const hasDuplicates = (values: string[]) => new Set(values).size < values.length;

/** Everything that keeps the properties from being saved, so that one correction is enough. */
function propertyProblems(
  properties: ObjectTypeDataProperty[],
  forDataset: boolean,
  result: ObjectTypeDataPropertyValidationResult,
  t: TFunction,
): string[] {
  const problems: string[] = [];
  const names = properties.map((item) => item.name.trim());
  if (names.includes("")) {
    problems.push(t("knowledgeNetwork.objectTypePropertyNameRequired"));
  }
  if (hasDuplicates(names.filter(Boolean))) {
    problems.push(t("knowledgeNetwork.objectTypePropertyDuplicateName"));
  }
  if (hasDuplicates(properties.map((item) => item.displayName))) {
    problems.push(t("knowledgeNetwork.objectTypePropertyDuplicateDisplayName"));
  }
  if (forDataset) {
    const badNames = names.filter((name) => name && !DATASET_FIELD_NAME_PATTERN.test(name));
    if (badNames.length) {
      problems.push(t(`${DATASET}.fieldNameInvalid`, { names: badNames.join(", ") }));
    }
    const badTypes = properties.filter((item) => !canBeDatasetField(item.type));
    if (badTypes.length) {
      problems.push(
        t(`${DATASET}.fieldTypeInvalid`, {
          names: badTypes.map((item) => `${item.name} (${item.type})`).join(", "),
        }),
      );
    }
  }
  if (!result.valid && !(forDataset && result.messageKey === "objectTypeIdPattern")) {
    problems.push(t(`knowledgeNetwork.${result.messageKey}`));
  }
  return problems;
}

/** The data properties as a plain table, for an object type that is not mapped to a resource. */
export function ObjectTypePropertyListEditor({
  dataProperties,
  dataSource,
  declarations,
  forDataset,
  logicPropertyNames,
  onChange,
  ref,
}: ObjectTypePropertyListEditorProps) {
  const { t } = useTranslation();
  const { message } = useAppServices();
  // Set by the first refused step: from then on the problems follow the edits.
  const [checked, setChecked] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const editing = editingIndex === null ? undefined : dataProperties[editingIndex];

  const filled = filledProperties(dataProperties);
  // Without data to bind or make, the properties may follow later.
  const result = validateObjectTypeDataProperties(
    filled,
    forDataset ? undefined : { logicProperties: logicPropertyNames },
  );
  const problems = checked ? propertyProblems(filled, forDataset, result, t) : [];
  const issues = checked ? checkPropertyDeclarations(filled) : [];

  useImperativeHandle(ref, () => ({
    getDataProperties: () => Promise.resolve({ dataProperties, dataSource }),
    validateFields: () => {
      if (
        !result.valid ||
        propertyProblems(filled, forDataset, result, t).length ||
        checkPropertyDeclarations(filled).length
      ) {
        setChecked(true);
        return Promise.reject(new Error("objectTypeDataProperties"));
      }
      return Promise.resolve({ dataProperties: result.value, dataSource });
    },
  }));

  const change = (next: ObjectTypeDataProperty[]) => onChange({ dataProperties: next, dataSource });

  const update = (index: number, patch: Partial<ObjectTypeDataProperty>) =>
    change(
      dataProperties.map((item, at) => {
        if (at === index) {
          return { ...item, ...patch };
        }
        return patch.displayKey ? { ...item, displayKey: false } : item;
      }),
    );

  const changeType = (index: number, type: string) => {
    const property = dataProperties[index];
    const fitted = fitDeclarationsToType(property.declarations, type, declarations.valueTypes);
    if (fitted.cleared.length) {
      void message.info(
        t("knowledgeNetwork.propertyDeclarations.cleared", {
          names: fitted.cleared
            .map((name) => t(`knowledgeNetwork.propertyDeclarations.clearedName.${name}`))
            .join(", "),
          type,
        }),
      );
    }
    update(index, {
      declarations: fitted.declarations,
      displayKey: property.displayKey && canBeDisplayKey(type),
      mappedField: undefined,
      primaryKey: property.primaryKey && canBePrimaryKey(type),
      type,
    });
  };

  const declarationContext = useMemo(
    () => ({
      canModifyValueTypes: declarations.canModifyValueTypes,
      networkId: declarations.networkId,
      otherProperties: dataProperties.filter((_item, index) => index !== editingIndex),
      reloadValueTypes: declarations.reloadValueTypes,
      valueTypes: declarations.valueTypes,
      valueTypesFailed: declarations.valueTypesFailed,
    }),
    [dataProperties, declarations, editingIndex],
  );

  const namePattern = forDataset ? DATASET_FIELD_NAME_PATTERN : DATA_PROPERTY_NAME_PATTERN;
  const nameTip = forDataset
    ? t(`${DATASET}.fieldNameTip`)
    : t("knowledgeNetwork.objectTypeDataPropertyNamePattern");
  const typeOptions = (forDataset ? DATASET_FIELD_TYPES : DATA_PROPERTY_TYPES).map((type) => ({
    label: type,
    value: type,
  }));

  const columns: TableProps<PropertyRow>["columns"] = [
    {
      key: "name",
      title: t("knowledgeNetwork.objectTypePropertyName"),
      render: (_value, { index, property }) => {
        const invalid = Boolean(property.name) && !namePattern.test(property.name);
        return (
          <Tooltip title={invalid ? nameTip : undefined}>
            <Input
              aria-label={t("knowledgeNetwork.objectTypePropertyName")}
              autoFocus={!property.name}
              onChange={(event) => update(index, { name: event.target.value.trim() })}
              status={invalid ? "error" : undefined}
              value={property.name}
            />
          </Tooltip>
        );
      },
    },
    {
      key: "displayName",
      title: t("knowledgeNetwork.objectTypePropertyDisplayName"),
      render: (_value, { index, property }) => (
        <Input
          aria-label={t("knowledgeNetwork.objectTypePropertyDisplayName")}
          count={PROPERTY_DISPLAY_NAME_COUNT}
          onChange={(event) => update(index, { displayName: event.target.value })}
          placeholder={property.name}
          value={property.displayName}
        />
      ),
    },
    {
      key: "type",
      title: t("knowledgeNetwork.objectTypePropertyType"),
      width: 180,
      render: (_value, { index, property }) => (
        <Select
          aria-label={t("knowledgeNetwork.objectTypePropertyType")}
          onChange={(type: string) => changeType(index, type)}
          options={typeOptions}
          status={forDataset && !canBeDatasetField(property.type) ? "error" : undefined}
          style={{ width: "100%" }}
          value={property.type}
        />
      ),
    },
    {
      key: "primaryKey",
      title: t("knowledgeNetwork.objectTypePrimaryKey"),
      width: 80,
      render: (_value, { index, property }) => (
        <Checkbox
          aria-label={t("knowledgeNetwork.objectTypePrimaryKey")}
          checked={property.primaryKey}
          disabled={!canBePrimaryKey(property.type)}
          onChange={(event) => update(index, { primaryKey: event.target.checked })}
        />
      ),
    },
    {
      key: "displayKey",
      title: (
        <Tooltip title={t("knowledgeNetwork.objectTypeDisplayKeyTip")}>
          {t("knowledgeNetwork.objectTypeDisplayKeyShort")}
        </Tooltip>
      ),
      width: 80,
      render: (_value, { index, property }) => (
        <Radio
          aria-label={t("knowledgeNetwork.objectTypeDisplayKeyShort")}
          checked={property.displayKey}
          disabled={!canBeDisplayKey(property.type)}
          onChange={() => update(index, { displayKey: true })}
        />
      ),
    },
    {
      key: "required",
      title: t(`${DATASET}.required`),
      width: 80,
      render: (_value, { index, property }) => (
        <Checkbox
          aria-label={t(`${DATASET}.required`)}
          // A primary key always has a value.
          checked={property.primaryKey || Boolean(property.declarations?.required)}
          disabled={property.primaryKey}
          onChange={(event) =>
            update(index, {
              declarations: normalizeDeclarations({
                ...property.declarations,
                required: event.target.checked,
              }),
            })
          }
        />
      ),
    },
    {
      key: "actions",
      title: t("common.actions"),
      width: 100,
      render: (_value, { index, property }) => (
        <>
          <AppButton
            aria-label={t("common.edit")}
            disabled={!property.name}
            icon={<EditOutlined />}
            onClick={() => setEditingIndex(index)}
            type="text"
          />
          <AppButton
            aria-label={t("common.delete")}
            icon={<DeleteOutlined />}
            onClick={() => change(dataProperties.filter((_item, at) => at !== index))}
            type="text"
          />
        </>
      ),
    },
  ];

  return (
    <div className={styles.root}>
      <p className={styles.hint}>
        {forDataset ? t(`${DATASET}.hintDataset`) : t(`${DATASET}.hintNone`)}
      </p>
      {problems.length ? (
        <Alert
          message={
            problems.length > 1 ? (
              <ul className={styles.problems}>
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            ) : (
              problems[0]
            )
          }
          type="error"
        />
      ) : null}
      <PropertyDeclarationIssues
        issues={issues}
        onEditProperty={(name) => {
          const index = dataProperties.findIndex((item) => item.name === name);
          setEditingIndex(index < 0 ? null : index);
        }}
        refusal={declarations.refusal}
      />
      <Table<PropertyRow>
        columns={columns}
        dataSource={dataProperties.map((property, index) => ({ index, property }))}
        locale={{
          emptyText: <Empty description={t("knowledgeNetwork.objectTypePropertyEmpty")} />,
        }}
        pagination={false}
        rowKey="index"
        scroll={{ x: 860 }}
        size="small"
      />
      <AppButton
        className={styles.add}
        icon={<PlusOutlined />}
        onClick={() =>
          change([
            ...dataProperties,
            {
              displayKey: false,
              displayName: "",
              incrementalKey: false,
              name: "",
              primaryKey: false,
              type: "string",
            },
          ])
        }
        type="link"
      >
        {t("knowledgeNetwork.objectTypeAddProperty")}
      </AppButton>
      <ObjectTypeDataAttributeFormDrawer
        declarationContext={declarationContext}
        onClose={() => setEditingIndex(null)}
        onSubmit={(property) => {
          if (editingIndex !== null) {
            update(editingIndex, property);
          }
          setEditingIndex(null);
        }}
        open={Boolean(editing)}
        property={editing}
      />
    </div>
  );
}
