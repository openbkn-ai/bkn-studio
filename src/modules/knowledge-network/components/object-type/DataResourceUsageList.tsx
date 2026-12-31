/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";

import type { DataResourceUsages } from "@/modules/knowledge-network/services/knowledge-network.service";

import styles from "./ObjectTypeDeletion.module.css";

const PREFIX = "knowledgeNetwork.objectTypeDeletion";

/** Who reads their data from a resource, in every knowledge network. */
export function DataResourceUsageList({
  usages: { entries, hasHidden },
}: {
  usages: DataResourceUsages;
}) {
  const { t } = useTranslation();
  return (
    <>
      {entries.length ? (
        <ul className={styles.list}>
          {entries.map(({ branch, id, kind, name, networkId, networkName }) => (
            <li key={[networkId, branch, kind, id].join("/")}>
              {[
                t(`${PREFIX}.${kind === "object_type" ? "objectType" : "relationType"}`, { name }),
                t(`${PREFIX}.network`, { name: networkName }),
                ...(branch === "main"
                  ? []
                  : [branch === "draft" ? t(`${PREFIX}.branchDraft`) : branch]),
              ].join(" · ")}
            </li>
          ))}
        </ul>
      ) : null}
      {hasHidden ? <p>{t(`${PREFIX}.hiddenUsages`)}</p> : null}
    </>
  );
}
