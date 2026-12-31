/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { DataResourceUsageList } from "@/modules/knowledge-network/components/object-type/DataResourceUsageList";
import {
  type DataResourceUsages,
  getDataResourceUsages,
} from "@/modules/knowledge-network/services/knowledge-network.service";

/** The object types and relation types that lose their data with the resource; nothing if unknown. */
export function ResourceUsages({ resourceId }: { resourceId: string }) {
  const { t } = useTranslation();
  const [usages, setUsages] = useState<DataResourceUsages>();

  useEffect(() => {
    let active = true;
    void getDataResourceUsages(resourceId).then(
      (value) => active && setUsages(value),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [resourceId]);

  if (!usages || (!usages.entries.length && !usages.hasHidden)) {
    return null;
  }
  return (
    <div>
      <div>{t("knowledgeNetwork.objectTypeDeletion.usages")}</div>
      <DataResourceUsageList usages={usages} />
    </div>
  );
}
