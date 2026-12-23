/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Button, Empty, Input, Pagination, Select, Tag } from "antd";
import { useTranslation } from "react-i18next";

import type { BusinessPath } from "../../../utils/business-path-search";
import type { KnowledgeNetworkPreviewGraph } from "../../../types/knowledge-network";
import styles from "./BusinessPathExplorer.module.css";

export type PathDetailTarget = { kind: "object_type" | "relation_type"; id: string };

export function BusinessPathList({
  paths,
  total,
  selectedPath,
  graph,
  page,
  keyword,
  sort,
  length,
  lengths,
  onKeyword,
  onSort,
  onLength,
  onPage,
  onSelect,
  onDetail,
}: {
  paths: BusinessPath[];
  total: number;
  selectedPath?: BusinessPath;
  graph: KnowledgeNetworkPreviewGraph;
  page: number;
  keyword: string;
  sort: "asc" | "desc";
  length?: number;
  lengths: number[];
  onKeyword: (value: string) => void;
  onSort: (value: "asc" | "desc") => void;
  onLength: (value?: number) => void;
  onPage: (page: number) => void;
  onSelect: (path: BusinessPath) => void;
  onDetail: (target: PathDetailTarget) => void;
}) {
  const { t } = useTranslation();
  const key = "knowledgeNetwork.businessPath";
  const names = new Map(graph.nodes.map((node) => [node.id, node.name]));
  const relations = new Map(graph.edges.map((edge) => [edge.id, edge]));
  const name = (id: string) => names.get(id) ?? id;
  const pageSize = 20;
  return (
    <aside className={styles.pathAside}>
      <div className={styles.listHeader}>
        <strong>{t(`${key}.paths`)}</strong>
        <span className={styles.muted}>
          {t(`${key}.filteredCount`, { count: paths.length, total })}
        </span>
      </div>
      <Input.Search
        allowClear
        aria-label={t(`${key}.filter`)}
        placeholder={t(`${key}.filter`)}
        value={keyword}
        onChange={(event) => onKeyword(event.target.value)}
      />
      <div className={styles.listFilters}>
        <Select
          size="small"
          value={sort}
          onChange={onSort}
          aria-label={t(`${key}.sort`)}
          options={[
            { value: "asc", label: t(`${key}.shortest`) },
            { value: "desc", label: t(`${key}.longest`) },
          ]}
        />
        <Select
          size="small"
          allowClear
          value={length}
          onChange={onLength}
          aria-label={t(`${key}.lengthFilter`)}
          placeholder={t(`${key}.lengthFilter`)}
          options={lengths.map((value) => ({ value, label: t(`${key}.hops`, { count: value }) }))}
        />
      </div>
      {paths.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t(`${key}.emptyList`)} />
      ) : (
        <div className={styles.pathList}>
          {paths.slice((page - 1) * pageSize, page * pageSize).map((path, index) => (
            <button
              type="button"
              key={path.id}
              className={`${styles.pathItem} ${selectedPath?.id === path.id ? styles.pathItemSelected : ""}`}
              aria-pressed={selectedPath?.id === path.id}
              onClick={() => onSelect(path)}
            >
              <span className={styles.pathItemMeta}>
                <strong>
                  {t(`${key}.pathNumber`, { number: (page - 1) * pageSize + index + 1 })}
                </strong>
                <span>{t(`${key}.hops`, { count: path.steps.length })}</span>
              </span>
              <span className={styles.pathSequence}>{path.nodeIds.map(name).join(" → ")}</span>
              <span
                className={styles.pathRelationNames}
                title={path.steps
                  .map((step) => relations.get(step.relationId)?.name ?? step.relationId)
                  .join(" → ")}
              >
                {path.steps
                  .map((step) => relations.get(step.relationId)?.name ?? step.relationId)
                  .join(" → ")}
              </span>
              {path.steps.some((step) => step.traversal === "reverse") && (
                <Tag color="gold">
                  {t(`${key}.reverseCount`, {
                    count: path.steps.filter((step) => step.traversal === "reverse").length,
                  })}
                </Tag>
              )}
            </button>
          ))}
        </div>
      )}
      {paths.length > pageSize && (
        <Pagination
          size="small"
          simple
          current={page}
          pageSize={pageSize}
          total={paths.length}
          onChange={onPage}
        />
      )}
      {selectedPath && (
        <div className={styles.steps}>
          <strong>{t(`${key}.pathSteps`)}</strong>
          <Button
            type="link"
            className={styles.detailLink}
            onClick={() => onDetail({ kind: "object_type", id: selectedPath.nodeIds[0] })}
          >
            {t(`${key}.startNode`, { name: name(selectedPath.nodeIds[0]) })}
          </Button>
          <ol className={styles.stepList}>
            {selectedPath.steps.map((step, index) => {
              const relation = relations.get(step.relationId);
              return (
                <li key={`${index}-${step.relationId}`}>
                  <div className={styles.stepRelation}>
                    <Tag color={step.traversal === "reverse" ? "gold" : "blue"}>
                      {t(`${key}.${step.traversal}`)}
                    </Tag>
                    <Button
                      type="link"
                      className={styles.detailLink}
                      onClick={() => onDetail({ kind: "relation_type", id: step.relationId })}
                    >
                      {relation?.name ?? step.relationId}
                    </Button>
                  </div>
                  {relation && (
                    <div className={styles.muted}>
                      {name(relation.sourceId)} → {name(relation.targetId)}
                    </div>
                  )}
                  <Button
                    type="link"
                    className={styles.detailLink}
                    onClick={() => onDetail({ kind: "object_type", id: step.toId })}
                  >
                    {name(step.toId)}
                  </Button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </aside>
  );
}
