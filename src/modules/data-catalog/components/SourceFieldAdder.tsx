/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { PlusOutlined } from "@ant-design/icons";
import { Select } from "antd";
import { useTranslation } from "react-i18next";

import { AppButton } from "@/framework/ui/common/AppButton";
import type { ResourceSchemaField } from "../types/data-catalog";
import styles from "../scenes/ViewEditorScene.module.css";
import { FieldIdentity } from "./FieldIdentity";

export function SourceFieldAdder({
  fields,
  value,
  onChange,
  onAdd,
  label,
  placeholder,
  fieldValue = (field) => field.name,
}: {
  fields: ResourceSchemaField[];
  value?: string;
  onChange: (value: string) => void;
  onAdd: () => void;
  label?: string;
  placeholder?: string;
  fieldValue?: (field: ResourceSchemaField) => string;
}) {
  const { t } = useTranslation();
  const sourceFieldLabel = t("dataCatalog.viewEditor.sourceField");
  return (
    <div className={styles.addField}>
      <Select
        aria-label={label ?? sourceFieldLabel}
        disabled={!fields.length}
        onChange={onChange}
        options={fields.map((field) => ({
          label: <FieldIdentity field={field} layout="inline" name={field.name} showNameWhenSame />,
          searchText: `${field.displayName ?? ""} ${field.name} ${field.originalName ?? ""} ${field.type}`,
          value: fieldValue(field),
        }))}
        optionFilterProp="searchText"
        placeholder={placeholder ?? sourceFieldLabel}
        showSearch
        value={value}
      />
      <AppButton disabled={!value} icon={<PlusOutlined aria-hidden="true" />} onClick={onAdd}>
        {t("dataCatalog.viewEditor.addField")}
      </AppButton>
    </div>
  );
}
