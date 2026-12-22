/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Alert, Descriptions, Drawer, Spin } from "antd";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { isRequestForbidden, isRequestNotFound } from "@/framework/request/error-message";
import { definitionDetailPath } from "../../definition-declarations/definition-path";
import { getKnowledgeNetworkObjectTypeDetail } from "../../../services/knowledge-network.service";
import { getKnowledgeNetworkRelationTypeDetail } from "../../../services/relation-type.service";
import type { ObjectTypeDetail, RelationTypeDetail } from "../../../types/knowledge-network";
import type { PathDetailTarget } from "./BusinessPathList";

export function BusinessPathDetail({
  networkId,
  target,
  onClose,
  onInvalid,
}: {
  networkId: string;
  target: PathDetailTarget;
  onClose: () => void;
  onInvalid: () => void;
}) {
  const { t } = useTranslation();
  const key = "knowledgeNetwork.businessPath";
  const [detail, setDetail] = useState<ObjectTypeDetail | RelationTypeDetail>();
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    const load =
      target.kind === "object_type"
        ? getKnowledgeNetworkObjectTypeDetail
        : getKnowledgeNetworkRelationTypeDetail;
    void load(networkId, target.id)
      .then((value) => {
        if (cancelled) return;
        if (!value) onInvalid();
        else setDetail(value);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        if (isRequestForbidden(reason) || isRequestNotFound(reason)) onInvalid();
        else setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [networkId, target.id, target.kind, onInvalid]);
  return (
    <Drawer open onClose={onClose} title={t(`${key}.details`)} width={480}>
      {loading ? (
        <Spin />
      ) : error ? (
        <Alert type="error" message={t(`${key}.detailError`)} />
      ) : detail ? (
        <>
          <Descriptions
            column={1}
            size="small"
            items={[
              { key: "name", label: t(`${key}.name`), children: detail.name },
              { key: "id", label: "ID", children: detail.id },
              {
                key: "description",
                label: t(`${key}.description`),
                children: detail.description || "—",
              },
              ...("sourceObjectTypeId" in detail
                ? [
                    {
                      key: "source",
                      label: t(`${key}.source`),
                      children: detail.sourceObjectTypeName || detail.sourceObjectTypeId,
                    },
                    {
                      key: "target",
                      label: t(`${key}.target`),
                      children: detail.targetObjectTypeName || detail.targetObjectTypeId,
                    },
                  ]
                : []),
            ]}
          />
          <Link to={definitionDetailPath(networkId, target)}>{t(`${key}.openDefinition`)}</Link>
        </>
      ) : null}
    </Drawer>
  );
}
