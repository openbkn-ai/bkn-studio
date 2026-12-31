/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  type BoundDatasets,
  listBoundDatasets,
} from "@/modules/knowledge-network/services/knowledge-network.service";
import type { KnowledgeNetworkObjectTypeRecord } from "@/modules/knowledge-network/types/knowledge-network";

import styles from "./ObjectTypeDeletion.module.css";

const PREFIX = "knowledgeNetwork.objectTypeDeletion";

/** The Datasets that stay when several object types, or a whole network, are deleted. */
export function KeptDatasets({
  networkId,
  objectTypes,
}: {
  networkId: string;
  /** Every object type of the network when absent. */
  objectTypes?: ReadonlyArray<Pick<KnowledgeNetworkObjectTypeRecord, "dataSource">>;
}) {
  const { t } = useTranslation();
  const [bound, setBound] = useState<BoundDatasets>();

  useEffect(() => {
    let active = true;
    setBound(undefined);
    void listBoundDatasets(networkId, objectTypes)
      .catch(() => ({ complete: false, datasets: [] }))
      .then((value) => active && setBound(value));
    return () => {
      active = false;
    };
  }, [networkId, objectTypes]);

  if (!bound) {
    return <p className={styles.note}>{t(`${PREFIX}.loading`)}</p>;
  }
  return (
    <div className={`${styles.section} ${styles.kept}`}>
      {bound.datasets.length ? (
        <>
          <p>{t(`${PREFIX}.keptDatasets`, { total: bound.datasets.length })}</p>
          <ul className={styles.list}>
            {bound.datasets.map(({ id, name, rowCount }) => (
              <li key={id}>
                {t(`${PREFIX}.dataset`, { name })} ·{" "}
                {/^\d+$/.test(String(rowCount))
                  ? t(`${PREFIX}.rows`, { rows: Number(rowCount).toLocaleString() })
                  : t(`${PREFIX}.rowsUnknown`)}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {bound.complete ? null : (
        <p className={styles.note}>{t(`${PREFIX}.keptDatasetsIncomplete`)}</p>
      )}
    </div>
  );
}
