/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Alert, Form, Input, Radio, Select } from "antd";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { AppButton } from "@/framework/ui/common/AppButton";
import {
  RESOURCE_NAME_COUNT,
  RESOURCE_NAME_MAX_LENGTH,
} from "@/modules/knowledge-network/lib/resource-constraints";
import type { CatalogRecord } from "@/shared/catalog";

import styles from "./ObjectTypeDataOriginFields.module.css";

const PREFIX = "knowledgeNetwork.objectTypeDataset";

/** Where the instances of an object type come from. */
export type ObjectTypeDataOrigin = "dataset" | "existing" | "none";

export type ObjectTypeDataOriginValues = {
  dataOrigin: ObjectTypeDataOrigin;
  datasetCatalogId?: string;
  /** Absent while it follows the name of the object type. */
  datasetName?: string;
};

const ORIGINS = [
  { label: "originExisting", value: "existing" },
  { label: "originDataset", value: "dataset" },
  { label: "originNone", value: "none" },
] as const;

/**
 * Form items of the basic info: bind existing data, have the save make a Dataset, or bind nothing.
 * They belong to a form whose `name` field is the name of the object type.
 */
export function ObjectTypeDataOriginFields({
  catalogs,
  catalogsFailed,
  onReloadCatalogs,
}: {
  /** Absent until they are read. */
  catalogs?: CatalogRecord[];
  catalogsFailed: boolean;
  onReloadCatalogs: () => void;
}) {
  const { t } = useTranslation();
  const form = Form.useFormInstance<ObjectTypeDataOriginValues & { name: string }>();
  const makesDataset = Form.useWatch("dataOrigin", form) === "dataset";
  const objectTypeName = Form.useWatch("name", form);

  useEffect(() => {
    if (!makesDataset || !catalogs) {
      return;
    }
    const chosen = form.getFieldValue("datasetCatalogId") as string | undefined;
    if (!catalogs.some((catalog) => catalog.id === chosen)) {
      form.setFieldValue("datasetCatalogId", catalogs.length === 1 ? catalogs[0].id : undefined);
    }
  }, [catalogs, form, makesDataset]);

  return (
    <>
      <Form.Item label={t(`${PREFIX}.origin`)} name="dataOrigin" required>
        <Radio.Group className={styles.options}>
          {ORIGINS.map(({ label, value }) => (
            <Radio key={value} value={value}>
              {t(`${PREFIX}.${label}`)}
              <small className={styles.optionHint}>{t(`${PREFIX}.${label}Hint`)}</small>
            </Radio>
          ))}
        </Radio.Group>
      </Form.Item>
      {makesDataset ? (
        <>
          <Form.Item
            extra={
              catalogsFailed ? (
                <Alert
                  action={
                    <AppButton onClick={onReloadCatalogs} size="small">
                      {t("common.retry")}
                    </AppButton>
                  }
                  className={styles.catalogNotice}
                  message={t(`${PREFIX}.catalogFailed`)}
                  type="error"
                />
              ) : catalogs?.length === 0 ? (
                <Alert
                  action={
                    <AppButton onClick={onReloadCatalogs} size="small">
                      {t("common.refresh")}
                    </AppButton>
                  }
                  className={styles.catalogNotice}
                  message={
                    <>
                      {t(`${PREFIX}.catalogEmpty`)}{" "}
                      <Link rel="noreferrer" target="_blank" to="/data-catalog">
                        {t(`${PREFIX}.catalogEmptyAction`)}
                      </Link>
                    </>
                  }
                  type="warning"
                />
              ) : undefined
            }
            label={t(`${PREFIX}.catalog`)}
            name="datasetCatalogId"
            rules={[{ message: t(`${PREFIX}.catalogRequired`), required: true }]}
          >
            <Select
              loading={!catalogs && !catalogsFailed}
              optionFilterProp="label"
              options={catalogs?.map((catalog) => ({ label: catalog.name, value: catalog.id }))}
              placeholder={t(`${PREFIX}.catalogPlaceholder`)}
              showSearch
            />
          </Form.Item>
          <Form.Item
            getValueProps={(value?: string) => ({ value: value ?? objectTypeName })}
            label={t(`${PREFIX}.name`)}
            name="datasetName"
            required
            rules={[
              {
                validator: (_rule, value?: string) =>
                  value === undefined || value.trim()
                    ? Promise.resolve()
                    : Promise.reject(new Error(t(`${PREFIX}.nameRequired`))),
              },
              {
                max: RESOURCE_NAME_MAX_LENGTH,
                message: t(`${PREFIX}.nameMaxLength`, { max: RESOURCE_NAME_MAX_LENGTH }),
              },
            ]}
          >
            <Input count={RESOURCE_NAME_COUNT} showCount />
          </Form.Item>
        </>
      ) : null}
    </>
  );
}
