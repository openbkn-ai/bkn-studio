/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Input, Modal, Select, Table, type TableColumnProps } from "antd";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import {
  queryObjectTypeInstances,
  type ObjectTypeInstanceCondition,
} from "@/modules/knowledge-network/services/object-type.service";

import {
  cellText,
  isNumericPropertyType,
  logicPropertyLabel,
  matchesOption,
} from "./logic-builder";
import type { LogicSchemaProperty } from "./useLogicPropertySchema";

import styles from "./LogicDataViewer.module.css";

export type LogicDataViewerType = {
  id: string;
  name: string;
  properties: LogicSchemaProperty[];
};

type LogicDataViewerProps = {
  /** The object type the logic property is on; only its rows can be picked as the sample. */
  currentObjectTypeId: string;
  networkId: string;
  objectTypeId: string;
  objectTypes: LogicDataViewerType[];
  onClose: () => void;
  /** Takes a row of the current object type as the trial's sample; absent when nothing takes it. */
  onPick?: (row: Record<string, unknown>) => void;
  open: boolean;
};

type Operator = "contains" | "eq";

type Result =
  | { status: "idle" | "loading" }
  | { rows: Array<Record<string, unknown>>; status: "done"; total?: number }
  | { message: string; status: "error" };

/** Rows read at once: enough to choose from, few enough to read quickly. */
const LIMIT = 20;

/**
 * The field that tells the table's rows apart. A data property name starts with a letter or a
 * digit, so it never hides a property of the row, such as one named `key`.
 */
const ROW_KEY = "__logicRowKey";

type Row = Record<string, unknown> & { [ROW_KEY]: number };

/** The instance a table row shows, without the field added to tell the rows apart. */
function instanceOf(row: Row): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row).filter(([name]) => name !== ROW_KEY));
}

/** Text matched literally inside a SQL LIKE pattern. */
function likeLiteral(text: string) {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** The instances of the object types around a logic property, to look at and to pick a sample from. */
export function LogicDataViewer({
  currentObjectTypeId,
  networkId,
  objectTypeId,
  objectTypes,
  onClose,
  onPick,
  open,
}: LogicDataViewerProps) {
  const { t } = useTranslation();
  const key = (name: string) => `knowledgeNetwork.objectTypeLogicData.${name}`;
  const [typeId, setTypeId] = useState(objectTypeId);
  const [field, setField] = useState<string | undefined>();
  const [operator, setOperator] = useState<Operator>("contains");
  const [value, setValue] = useState("");
  const [result, setResult] = useState<Result>({ status: "idle" });
  const request = useRef(0);

  const type = objectTypes.find((item) => item.id === typeId);
  const properties = type?.properties ?? [];

  const load = async (nextTypeId: string, condition?: ObjectTypeInstanceCondition) => {
    const seq = ++request.current;
    setResult({ status: "loading" });
    try {
      const page = await queryObjectTypeInstances(networkId, nextTypeId, {
        condition,
        limit: LIMIT,
      });
      if (seq === request.current) setResult({ ...page, status: "done" });
    } catch (error) {
      if (seq === request.current) {
        setResult({ message: extractRequestErrorMessage(error), status: "error" });
      }
    }
  };

  useEffect(() => {
    if (!open) {
      request.current += 1;
      return;
    }
    setTypeId(objectTypeId);
    setField(undefined);
    setOperator("contains");
    setValue("");
    void load(objectTypeId);
    // Each opening starts from the object type it was opened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [objectTypeId, open]);

  const search = () => {
    const text = value.trim();
    if (!field || !text) {
      void load(typeId);
      return;
    }
    const property = properties.find((item) => item.name === field);
    const numeric = isNumericPropertyType(property?.type) && /^-?\d+(\.\d+)?$/.test(text);
    const condition: ObjectTypeInstanceCondition =
      operator === "contains" && !numeric
        ? { field, operation: "like", value: `%${likeLiteral(text)}%` }
        : { field, operation: "==", value: numeric ? Number(text) : text };
    void load(typeId, condition);
  };

  const columns: TableColumnProps<Row>[] = properties.map((property) => ({
    dataIndex: property.name,
    ellipsis: true,
    key: property.name,
    render: (cell: unknown) => cellText(cell),
    title: logicPropertyLabel(property),
    width: 180,
  }));
  if (onPick && typeId === currentObjectTypeId) {
    columns.push({
      fixed: "right",
      key: "pick",
      render: (_, row) => (
        <AppButton
          onClick={() => {
            onPick(instanceOf(row));
            onClose();
          }}
          size="small"
          type="link"
        >
          {t(key("pick"))}
        </AppButton>
      ),
      title: "",
      width: 100,
    });
  }

  const rows = result.status === "done" ? result.rows : [];
  const summary =
    result.status !== "done"
      ? null
      : result.total !== undefined && result.total > rows.length
        ? t(key("total"), { shown: rows.length, total: result.total })
        : t(key("count"), { count: rows.length });

  return (
    <Modal
      destroyOnHidden
      footer={null}
      onCancel={onClose}
      open={open}
      title={t(key("title"))}
      width={1000}
    >
      <div className={styles.toolbar}>
        <Select
          aria-label={t(key("objectType"))}
          className={styles.type}
          filterOption={matchesOption}
          onChange={(next: string) => {
            setTypeId(next);
            setField(undefined);
            setValue("");
            void load(next);
          }}
          options={objectTypes.map((item) => ({
            label:
              item.id === currentObjectTypeId ? t(key("current"), { name: item.name }) : item.name,
            value: item.id,
          }))}
          showSearch
          value={typeId}
        />
        <Select
          allowClear
          aria-label={t(key("field"))}
          className={styles.field}
          filterOption={matchesOption}
          onChange={(next?: string) => setField(next)}
          options={properties.map((property) => ({
            label: logicPropertyLabel(property),
            value: property.name,
          }))}
          placeholder={t(key("field"))}
          showSearch
          value={field}
        />
        <Select
          aria-label={t(key("operator"))}
          className={styles.operator}
          onChange={(next: Operator) => setOperator(next)}
          options={[
            { label: t(key("contains")), value: "contains" },
            { label: t(key("eq")), value: "eq" },
          ]}
          value={operator}
        />
        <Input
          aria-label={t(key("value"))}
          className={styles.value}
          disabled={!field}
          onChange={(event) => setValue(event.target.value)}
          onPressEnter={search}
          placeholder={t(key("valuePlaceholder"))}
          value={value}
        />
        <AppButton loading={result.status === "loading"} onClick={search} type="primary">
          {t(key("search"))}
        </AppButton>
      </div>
      {result.status === "error" ? (
        <div className={styles.error} role="alert">
          {result.message}
        </div>
      ) : (
        <>
          <Table<Row>
            columns={columns}
            dataSource={rows.map((row, index) => ({ ...row, [ROW_KEY]: index }))}
            loading={result.status === "loading"}
            locale={{ emptyText: t(key("empty")) }}
            pagination={false}
            rowKey={ROW_KEY}
            // A fixed width keeps the header and the rows on the same columns.
            scroll={{
              x: columns.reduce((sum, column) => sum + Number(column.width ?? 0), 0),
              y: 420,
            }}
            size="small"
            tableLayout="fixed"
          />
          {summary ? <p className={styles.summary}>{summary}</p> : null}
        </>
      )}
    </Modal>
  );
}
