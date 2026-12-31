/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Alert, Checkbox, Input, Modal } from "antd";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAppServices } from "@/framework/context/use-app-services";
import { useDefinitionDeleteRefusal } from "@/modules/knowledge-network/components/definition-declarations/definition-delete-refusal";
import modalStyles from "@/modules/knowledge-network/components/network/KnowledgeNetworkFormModal.module.css";
import {
  deleteKnowledgeNetworkObjectType,
  getObjectTypeDeletionImpact,
  type ObjectTypeDeletionImpact,
  type ObjectTypeUser,
} from "@/modules/knowledge-network/services/knowledge-network.service";

import { DataResourceUsageList } from "./DataResourceUsageList";
import styles from "./ObjectTypeDeletion.module.css";

const PREFIX = "knowledgeNetwork.objectTypeDeletion";

type ObjectTypeDeleteModalProps = {
  networkId: string;
  objectType: { id: string; name: string };
  onClose: () => void;
  onDeleted: () => void;
};

/** Says what deleting one object type affects, and deletes its Dataset only when that is chosen. */
export function ObjectTypeDeleteModal({
  networkId,
  objectType,
  onClose,
  onDeleted,
}: ObjectTypeDeleteModalProps) {
  const { t } = useTranslation();
  const { message } = useAppServices();
  const showDeleteError = useDefinitionDeleteRefusal();
  const { id, name } = objectType;
  // Null when it could not be read: the object type can be deleted, its Dataset then stays.
  const [impact, setImpact] = useState<ObjectTypeDeletionImpact | null>();
  const [withDataset, setWithDataset] = useState(false);
  const [typedName, setTypedName] = useState("");
  const [deleting, setDeleting] = useState(false);

  const readImpact = useCallback(
    () => getObjectTypeDeletionImpact(networkId, id).catch(() => null),
    [id, networkId],
  );

  useEffect(() => {
    let active = true;
    void readImpact().then((value) => active && setImpact(value));
    return () => {
      active = false;
    };
  }, [readImpact]);

  const dataset = impact?.dataset;
  const deletesDataset = withDataset && Boolean(dataset?.deletable);
  // A count that is not known may be any.
  const asksForName = deletesDataset && dataset?.rowCount !== 0;
  const users = [
    ...(impact?.relationTypes ?? []).map((user) => ({ ...user, label: "relationType" })),
    ...(impact?.actionTypes ?? []).map((user) => ({ ...user, label: "actionType" })),
  ];
  const blocking = users.filter((user) => user.blocksDeletion);
  const affected = users.filter((user) => !user.blocksDeletion);

  const reportDeletion = (
    outcome: Awaited<ReturnType<typeof deleteKnowledgeNetworkObjectType>>,
  ) => {
    const values = { dataset: dataset?.name, name };
    if (deletesDataset && !outcome?.deleted) {
      const key = outcome?.keptReason === "in_use" ? "deletedDatasetInUse" : "deletedDatasetFailed";
      void message.warning(t(`${PREFIX}.${key}`, values));
      return;
    }
    const key = deletesDataset ? "deletedWithDataset" : dataset ? "deletedDatasetKept" : "deleted";
    void message.success(t(`${PREFIX}.${key}`, values));
  };

  const submit = async () => {
    setDeleting(true);
    try {
      reportDeletion(
        await deleteKnowledgeNetworkObjectType(networkId, id, { deleteDataset: deletesDataset }),
      );
    } catch (error) {
      showDeleteError(error, [objectType]);
      // Something has changed since the dialog opened: show how it is now.
      setImpact(await readImpact());
      setDeleting(false);
      return;
    }
    onDeleted();
  };

  const renderUsers = (title: string, items: Array<ObjectTypeUser & { label: string }>) =>
    items.length ? (
      <div className={styles.section}>
        <h4>{t(`${PREFIX}.${title}`, { total: items.length })}</h4>
        <ul className={styles.list}>
          {items.map((item) => (
            <li key={`${item.label}/${item.id}`}>
              {t(`${PREFIX}.${item.label}`, { name: item.name })}
            </li>
          ))}
        </ul>
      </div>
    ) : null;

  return (
    <Modal
      centered
      className={modalStyles.businessModal}
      closable={!deleting}
      maskClosable={!deleting}
      okButtonProps={{
        danger: true,
        disabled:
          impact === undefined ||
          blocking.length > 0 ||
          (asksForName && typedName.trim() !== name.trim()),
      }}
      okText={t(deletesDataset ? `${PREFIX}.okWithDataset` : "common.delete")}
      cancelButtonProps={{ disabled: deleting }}
      cancelText={t("common.cancel")}
      confirmLoading={deleting}
      onCancel={onClose}
      onOk={() => void submit()}
      open
      title={t(`${PREFIX}.title`, { name })}
      width={560}
    >
      <div className={styles.body}>
        <p>{t(`${PREFIX}.irreversible`)}</p>
        {impact === undefined ? <p className={styles.note}>{t(`${PREFIX}.loading`)}</p> : null}
        {impact === null ? <Alert message={t(`${PREFIX}.failed`)} type="warning" /> : null}
        {renderUsers("blocking", blocking)}
        {renderUsers("affected", affected)}
        {dataset ? (
          <div className={styles.section}>
            <h4>{t(`${PREFIX}.data`)}</h4>
            <p>
              {[
                t(`${PREFIX}.dataset`, { name: dataset.name }),
                ...(dataset.catalogName
                  ? [t(`${PREFIX}.catalog`, { name: dataset.catalogName })]
                  : []),
                dataset.rowCount === undefined
                  ? t(`${PREFIX}.rowsUnknown`)
                  : t(`${PREFIX}.rows`, { rows: dataset.rowCount.toLocaleString() }),
              ].join(" · ")}
            </p>
            <div className={styles.option}>
              <Checkbox
                checked={deletesDataset}
                disabled={!dataset.deletable || blocking.length > 0 || deleting}
                onChange={(event) => setWithDataset(event.target.checked)}
              >
                {t(`${PREFIX}.withDataset`)}
              </Checkbox>
              <div className={styles.optionDetails}>
                <p className={styles.note}>
                  {t(
                    dataset.keptReason
                      ? `${PREFIX}.keptReason.${dataset.keptReason}`
                      : `${PREFIX}.${deletesDataset ? "withDatasetOn" : "withDatasetOff"}`,
                  )}
                </p>
                {dataset.keptReason === "in_use" ? (
                  <DataResourceUsageList usages={dataset.usages} />
                ) : null}
                {asksForName ? (
                  <label>
                    {t(`${PREFIX}.confirmName`, { name })}
                    <Input
                      disabled={deleting}
                      onChange={(event) => setTypedName(event.target.value)}
                      value={typedName}
                    />
                  </label>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
