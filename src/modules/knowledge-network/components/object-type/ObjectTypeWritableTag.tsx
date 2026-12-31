/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Tag, Tooltip } from "antd";
import { useTranslation } from "react-i18next";

import type { KnowledgeNetworkObjectTypeRecord } from "@/modules/knowledge-network/types/knowledge-network";

/** Whether actions can write the object type, and why not; nothing when that is not known. */
export function ObjectTypeWritableTag({
  objectType: { readOnlyReason, writable },
}: {
  objectType: Pick<KnowledgeNetworkObjectTypeRecord, "readOnlyReason" | "writable">;
}) {
  const { t } = useTranslation();
  if (writable === undefined) {
    return null;
  }
  const hint = writable
    ? t("knowledgeNetwork.objectTypeDataset.writableHint")
    : readOnlyReason
      ? t(`knowledgeNetwork.objectTypeDataset.readOnlyReason.${readOnlyReason}`)
      : undefined;
  return (
    <Tooltip title={hint}>
      <Tag color={writable ? "success" : undefined}>
        {writable
          ? t("knowledgeNetwork.objectTypeDataset.writable")
          : t("knowledgeNetwork.objectTypeDataset.readOnly")}
      </Tag>
    </Tooltip>
  );
}
