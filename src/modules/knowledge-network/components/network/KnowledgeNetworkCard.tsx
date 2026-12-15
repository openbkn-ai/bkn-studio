/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  ClockCircleOutlined,
  DeploymentUnitOutlined,
  EllipsisOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { Dropdown, Tooltip, type MenuProps } from "antd";
import { useEffect, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { useCapability } from "@/framework/entitlement/use-entitlement";
import { extensionSlot } from "@/framework/extension/registry";
import { MarkdownText } from "@/framework/ui/common/MarkdownText";
import type {
  KnowledgeNetworkExportFormat,
  KnowledgeNetworkRecord,
} from "@/modules/knowledge-network/types/knowledge-network";

import {
  formatKnowledgeNetworkUpdateTime,
  getKnowledgeNetworkCardMenuKeys,
  getKnowledgeNetworkExportMenuKey,
  KNOWLEDGE_NETWORK_EXPORT_FORMATS,
  parseKnowledgeNetworkExportMenuKey,
} from "./knowledge-network-card";
import styles from "./KnowledgeNetworkCard.module.css";

type KnowledgeNetworkCardProps = {
  onAuthorize: (record: KnowledgeNetworkRecord) => void;
  onCheck: (record: KnowledgeNetworkRecord) => void;
  onDelete: (record: KnowledgeNetworkRecord) => void;
  onEdit: (record: KnowledgeNetworkRecord) => void;
  onExport: (record: KnowledgeNetworkRecord, format: KnowledgeNetworkExportFormat) => void;
  onOpen: (record: KnowledgeNetworkRecord) => void;
  canRequestPermission?: boolean;
  onRequestPermission?: (record: KnowledgeNetworkRecord) => void;
  record: KnowledgeNetworkRecord;
};

export function KnowledgeNetworkCard({
  onAuthorize,
  onCheck,
  onDelete,
  onEdit,
  onExport,
  onOpen,
  canRequestPermission = true,
  onRequestPermission = () => undefined,
  record,
}: KnowledgeNetworkCardProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const sourceAction = extensionSlot("workspaceRunningVersionSourceAction");
  const sourceAvailable = useCapability(sourceAction?.capability ?? "") === "available";
  const [menuOpen, setMenuOpen] = useState(false);
  const [source, setSource] = useState<{ networkId: string; path: string }>();
  const sourcePath =
    menuOpen && sourceAvailable && source?.networkId === record.id ? source.path : undefined;

  useEffect(() => {
    if (!menuOpen || !sourceAvailable || !sourceAction) return;
    let active = true;
    void sourceAction
      .resolve(record.id)
      .then((path) => {
        if (active && path) setSource({ networkId: record.id, path });
      })
      .catch(() => {
        if (active) setSource(undefined);
      });
    return () => {
      active = false;
    };
  }, [menuOpen, record.id, sourceAction, sourceAvailable]);

  const description = record.description || t("knowledgeNetwork.noDescription");
  const updateTime = formatKnowledgeNetworkUpdateTime(record.updateTime);
  const dropdownItems: MenuProps["items"] = getKnowledgeNetworkCardMenuKeys(
    record,
    canRequestPermission,
  ).map((key) => ({
    key,
    ...(key === "delete" ? { danger: true } : {}),
    label:
      key === "view"
        ? t("common.detail")
        : key === "edit"
          ? t("common.edit")
          : key === "export"
            ? t("knowledgeNetwork.export")
            : key === "check"
              ? t("knowledgeNetwork.declarations.networkCheck.action")
              : key === "authorize"
                ? t("knowledgeNetwork.authorizeAction")
                : key === "request-permission"
                  ? t("knowledgeNetwork.requestPermission")
                  : t("common.delete"),
    // Export is the one entry that fans out: the same network leaves either as
    // the JSON view or as the BKN package, so the format is picked here rather
    // than in a dialog after the click.
    ...(key === "export"
      ? {
          children: KNOWLEDGE_NETWORK_EXPORT_FORMATS.map((format) => ({
            key: getKnowledgeNetworkExportMenuKey(format),
            label: t(
              format === "json" ? "knowledgeNetwork.exportJson" : "knowledgeNetwork.exportBkn",
            ),
          })),
        }
      : {}),
  }));
  if (sourcePath && sourceAction) {
    dropdownItems.splice(1, 0, { key: "running-version-source", label: t(sourceAction.labelKey) });
  }

  return (
    <article
      className={styles.card}
      style={{ "--network-accent": record.color || "#2e68ff" } as CSSProperties}
      onClick={() => onOpen(record)}
      role="button"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          onOpen(record);
        }
      }}
    >
      <div className={styles.header}>
        <div className={styles.titleRow}>
          <span className={styles.iconBox} style={{ color: record.color || "#1d4ed8" }}>
            <DeploymentUnitOutlined />
          </span>
          <div className={styles.titleContent}>
            <div className={styles.titleText}>{record.name}</div>
            <Tooltip
              classNames={{ root: styles.descriptionTooltip }}
              title={record.description ? <MarkdownText text={record.description} /> : description}
            >
              <div className={styles.description}>{description}</div>
            </Tooltip>
          </div>
        </div>
        <Dropdown
          menu={{
            items: dropdownItems,
            onClick: ({ key, domEvent }) => {
              domEvent.stopPropagation();
              setMenuOpen(false);
              setSource(undefined);

              if (key === "running-version-source") {
                if (sourcePath) void navigate(sourcePath);
                return;
              }

              if (key === "edit") {
                onEdit(record);
                return;
              }

              const exportFormat = parseKnowledgeNetworkExportMenuKey(key);

              if (exportFormat) {
                onExport(record, exportFormat);
                return;
              }

              if (key === "check") {
                onCheck(record);
                return;
              }

              if (key === "authorize") {
                onAuthorize(record);
                return;
              }

              if (key === "request-permission") {
                onRequestPermission(record);
                return;
              }

              if (key === "delete") {
                onDelete(record);
                return;
              }

              onOpen(record);
            },
          }}
          overlayClassName={styles.cardMenu}
          // The menu popup is a React child of the card, so clicks inside it
          // bubble to the card's own handler. Leaf items stop that themselves in
          // onClick, but a submenu parent fires no onClick at all — without this
          // wrapper, opening the export formats would open the workspace instead.
          popupRender={(menu) => <div onClick={(event) => event.stopPropagation()}>{menu}</div>}
          trigger={["click"]}
          open={menuOpen}
          onOpenChange={(open) => {
            setSource(undefined);
            setMenuOpen(open);
          }}
        >
          <button
            className={styles.moreButton}
            onClick={(event) => {
              event.stopPropagation();
            }}
            type="button"
          >
            <EllipsisOutlined />
          </button>
        </Dropdown>
      </div>
      <div className={styles.footer}>
        <Tooltip title={t("common.updatedBy")}>
          <span className={`${styles.metaItem} ${styles.footerLeft}`}>
            <UserOutlined />
            <span>{record.updaterName || "--"}</span>
          </span>
        </Tooltip>
        <Tooltip title={t("common.updateTime")}>
          <span className={styles.metaItem}>
            <ClockCircleOutlined />
            <span>{updateTime}</span>
          </span>
        </Tooltip>
      </div>
    </article>
  );
}
