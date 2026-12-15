/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Alert, Select } from "antd";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { SqlQuerySourceIdentity } from "@/modules/data-catalog/components/SqlQuerySourceIdentity";
import { isQueryableTable } from "@/modules/data-catalog/lib/view-query-source";
import {
  getCatalogResource,
  listCatalogResourcePage,
} from "@/modules/data-catalog/services/resource.service";
import type { CatalogResource } from "@/modules/data-catalog/types/data-catalog";

import styles from "../scenes/ViewEditorScene.module.css";
import { ViewSourceOption } from "./ViewSourceOption";

const PAGE_SIZE = 30;

type SourceSelection = { value: string; label: string };
type SourceOption = SourceSelection & {
  name: string;
  resource: CatalogResource;
  disabled: boolean;
};

export function SourceSelect({
  catalogId,
  label,
  disabled,
  exclude = [],
  selected,
  onSelect,
}: {
  catalogId: string;
  label: string;
  disabled?: boolean;
  exclude?: string[];
  selected?: SourceSelection;
  onSelect: (option: SourceSelection) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [options, setOptions] = useState<SourceOption[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const loadOptions = useCallback(
    async (keyword: string, page: number) => {
      const { items, total } = await listCatalogResourcePage({
        catalogId,
        category: "table",
        keyword,
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      });
      const options = items
        .filter((resource) => resource.catalogId === catalogId && resource.category === "table")
        .map((resource) => {
          const name = resource.name || resource.id;
          const identifier = resource.sourceIdentifier === name ? "" : resource.sourceIdentifier;
          const disabled = !isQueryableTable(resource, catalogId);
          return {
            value: resource.id,
            name,
            label: [name, identifier, disabled ? t("dataCatalog.viewEditor.sourceBlocked") : ""]
              .filter(Boolean)
              .join(" · "),
            resource,
            disabled,
          };
        });
      return { options, total };
    },
    [catalogId, t],
  );

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(
      () => {
        void loadOptions(keyword, page)
          .then((result) => {
            if (!active) return;
            setOptions((current) => {
              const items = page === 1 ? result.options : [...current, ...result.options];
              return [...new Map(items.map((option) => [option.value, option])).values()];
            });
            setHasMore(page * PAGE_SIZE < result.total);
          })
          .catch((cause) => {
            if (active) setError(extractRequestErrorMessage(cause));
          })
          .finally(() => {
            if (active) setLoading(false);
          });
      },
      keyword ? 200 : 0,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [attempt, keyword, loadOptions, page]);

  return (
    <div className={styles.sqlSourceControl}>
      <label htmlFor={id}>{label}</label>
      <Select<SourceSelection, SourceOption>
        id={id}
        disabled={disabled}
        filterOption={false}
        labelInValue
        loading={loading}
        notFoundContent={t("dataCatalog.viewEditor.sourceEmpty")}
        optionLabelProp="name"
        optionRender={(option) => (
          <ViewSourceOption source={option.data.resource} disabled={option.data.disabled} />
        )}
        options={options.filter((option) => !exclude.includes(option.value))}
        searchValue={keyword}
        showSearch
        value={selected ?? null}
        onChange={onSelect}
        onSearch={(value) => {
          if (value === keyword) return;
          setLoading(true);
          setError(undefined);
          setOptions([]);
          setHasMore(false);
          setKeyword(value);
          setPage(1);
        }}
      />
      {(hasMore || error) && (
        <AppButton
          htmlType="button"
          loading={loading}
          onClick={() => {
            if (loading) return;
            setLoading(true);
            setError(undefined);
            if (error) setAttempt((current) => current + 1);
            else setPage((current) => current + 1);
          }}
        >
          {t(error ? "common.retry" : "dataCatalog.viewEditor.sourceMore")}
        </AppButton>
      )}
      {error && <Alert role="alert" type="error" message={error} />}
    </div>
  );
}

export function SqlQuerySourcePicker({
  catalogId,
  tables,
  onTableAdded,
  renderActions,
}: {
  catalogId: string;
  tables: CatalogResource[];
  onTableAdded: (table: CatalogResource) => void;
  renderActions: (table: CatalogResource) => ReactNode;
}) {
  const { t } = useTranslation();
  const request = useRef(0);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    return () => {
      request.current++;
    };
  }, []);

  async function addTable(option: SourceSelection) {
    if (adding || tables.some((table) => table.id === option.value)) return;
    request.current += 1;
    const currentRequest = request.current;
    setAdding(true);
    setError(undefined);
    try {
      const table = await getCatalogResource(option.value);
      if (currentRequest !== request.current) return;
      if (!table || !isQueryableTable(table, catalogId)) {
        setError(t("dataCatalog.viewEditor.invalidSqlSource"));
        return;
      }
      onTableAdded(table);
    } catch (cause) {
      if (currentRequest === request.current) setError(extractRequestErrorMessage(cause));
    } finally {
      if (currentRequest === request.current) setAdding(false);
    }
  }

  return (
    <section className={`${styles.configSection} ${styles.configGroup}`}>
      <h2>{t("dataCatalog.viewEditor.sqlSourcePicker")}</h2>
      <SourceSelect
        catalogId={catalogId}
        disabled={adding}
        exclude={tables.map((table) => table.id)}
        label={t("dataCatalog.viewEditor.sqlSourceSearch")}
        onSelect={(option) => void addTable(option)}
      />
      {error && <Alert role="alert" type="error" message={error} />}
      {tables.length > 0 && (
        <ul className={styles.sqlSourceTables} role="list">
          {tables.map((table) => (
            <li key={table.id}>
              <div className={styles.sqlSourceRow}>
                <SqlQuerySourceIdentity
                  id={table.id}
                  name={table.name}
                  sourceIdentifier={table.sourceIdentifier}
                />
                {renderActions(table)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
