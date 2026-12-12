/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Alert, Button, Space, Typography } from "antd";
import { useTranslation } from "react-i18next";
import type { ApiResourcePreview } from "../types/api-resource";
import { ApiResourceDefinitionTables } from "./ApiResourceDefinitionTables";
import { LogicalViewPreviewRows } from "./LogicalViewPreviewRows";
import styles from "./ApiResourceEditor.module.css";

export function ApiResourceDraftPreview({
  preview,
  disabled,
  responseApplied,
  fieldsApplied,
  willApplySuccessStatus,
  onChooseRows,
  onApplyResponse,
  onApplyFields,
}: {
  preview: ApiResourcePreview;
  disabled: boolean;
  responseApplied?: boolean;
  fieldsApplied?: boolean;
  willApplySuccessStatus: boolean;
  onChooseRows: (path: string) => void;
  onApplyResponse: () => void;
  onApplyFields: () => void;
}) {
  const { t } = useTranslation();
  const { api_preview: observation, api_definition: definition } = preview;
  const rowPaths = observation.result_rows_candidates ?? [];
  return (
    <div className={styles.stack}>
      <Space wrap role="status">
        <Typography.Text strong>
          {t("dataCatalog.apiResource.draftPreview.observedStatus", {
            status: observation.status_code,
          })}
        </Typography.Text>
        {observation.content_type && (
          <Typography.Text code>{observation.content_type}</Typography.Text>
        )}
      </Space>
      {willApplySuccessStatus && (
        <Alert
          type="info"
          showIcon
          message={t("dataCatalog.apiResource.draftPreview.successStatusHint", {
            status: observation.status_code,
          })}
        />
      )}
      {observation.state !== "ready" && (
        <Alert
          type="warning"
          showIcon
          message={t(
            observation.state === "provide_schema" && !definition
              ? "dataCatalog.apiResource.draftPreview.noResponseBody"
              : `dataCatalog.apiResource.draftPreview.${observation.state}`,
          )}
        />
      )}
      {observation.state === "choose_result_rows" && rowPaths.length > 0 && (
        <Space wrap>
          {rowPaths.map((path) => (
            <Button key={path} disabled={disabled} onClick={() => onChooseRows(path)}>
              {t("dataCatalog.apiResource.draftPreview.usePath", {
                path: path || t("dataCatalog.apiResource.draftPreview.rootPath"),
              })}
            </Button>
          ))}
        </Space>
      )}
      {definition?.response.statuses[observation.status_code] && (
        <div className={styles.stack}>
          <Typography.Text strong>
            {t("dataCatalog.apiResource.draftPreview.candidateResponse")}
          </Typography.Text>
          <ApiResourceDefinitionTables name="response" value={definition.response} />
          <div>
            <Button disabled={disabled || responseApplied} onClick={onApplyResponse}>
              {t(
                responseApplied
                  ? "dataCatalog.apiResource.draftPreview.responseApplied"
                  : "dataCatalog.apiResource.draftPreview.applyResponse",
              )}
            </Button>
          </div>
        </div>
      )}
      {preview.schema_definition.length > 0 && (
        <div className={styles.stack}>
          <LogicalViewPreviewRows
            preview={{ schema: preview.schema_definition, rows: preview.entries }}
            label={t("dataCatalog.apiResource.draftPreview.sampleRows")}
            emptyMessage={t("dataCatalog.apiResource.draftPreview.noRows")}
          />
          <div>
            <Button disabled={disabled || fieldsApplied} onClick={onApplyFields}>
              {t(
                fieldsApplied
                  ? "dataCatalog.apiResource.draftPreview.fieldsApplied"
                  : "dataCatalog.apiResource.draftPreview.applyFields",
              )}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
