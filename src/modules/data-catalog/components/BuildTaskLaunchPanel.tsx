/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { ThunderboltOutlined } from "@ant-design/icons";
import { Alert } from "antd";
import { useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAppServices } from "@/framework/context/use-app-services";
import type { RequestErrorDetails } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { RequestErrorAlert } from "@/framework/ui/common/RequestErrorAlert";
import {
  BuildTaskConflictError,
  createBuildTask,
  listBuildTaskPage,
} from "@/modules/data-catalog/services/build-task.service";
import type {
  BuildTask,
  BuildTaskLaunchExecuteType,
  CatalogResource,
} from "@/modules/data-catalog/types/data-catalog";
import { extractBuildTaskErrorDetails } from "@/modules/data-catalog/lib/build-task-error";
import { supportsIndexBuild } from "@/modules/data-catalog/lib/resource-index-access";
import {
  buildKeyFieldValidators,
  decimalBuildSchemaIssues,
  invalidKeyFields,
  excludedBuildSchemaFields,
} from "@/modules/data-catalog/lib/build-guards";
import {
  hasPersistedBuildFeatures,
  indexFormValuesFromResource,
} from "@/modules/data-catalog/utils/resource-index-config";
import {
  findUnavailableAnalyzers,
  getAnalyzerCapabilitiesError,
  loadAnalyzerCapabilities,
  resolveFulltextAnalyzers,
  type AnalyzerCapabilitiesLoadResult,
} from "@/modules/data-catalog/utils/analyzer-capabilities";
import { isActiveBuildTask } from "@/modules/data-catalog/utils/build-task-guards";
import { listSmallModels } from "@/modules/model-resources/services/small-model.service";
import type { SmallModel } from "@/modules/model-resources/types/small-model";

import formStyles from "./BuildTaskFormPanel.module.css";

// Streaming-build backend support remains available; set this flag to true to restore the entry point when reopening it.
export const STREAMING_BUILD_ENTRY_ENABLED = false;
const EMPTY_KEY_FIELDS: string[] = [];

type BuildMethod = BuildTaskLaunchExecuteType | "streaming";

export type BuildTaskLaunchPanelProps = {
  active: boolean;
  disabledReason?: string;
  onGoConfigure: () => void;
  onStarted: (task: BuildTask) => void;
  resource: CatalogResource;
};

type BuildTaskLaunchError = RequestErrorDetails;

function formatEmbeddingModelDisplay(modelId: string | null | undefined, models: SmallModel[]) {
  const rawModel = modelId?.trim();
  if (!rawModel) {
    return "-";
  }

  const match = models.find((item) => item.modelId === rawModel || item.modelName === rawModel);
  const name = match?.modelName || rawModel;
  return match?.embeddingDim ? `${name} - ${match.embeddingDim}d` : name;
}

export function BuildTaskLaunchPanel({
  active,
  disabledReason,
  onGoConfigure,
  onStarted,
  resource,
}: BuildTaskLaunchPanelProps) {
  const { t } = useTranslation();
  const { message, modal } = useAppServices();
  const methodLabelId = useId();
  const executeHintId = useId();
  const feedbackId = useId();

  const [selectedBuildMethod, setBuildMethod] = useState<BuildMethod>("full");
  const supportsIncremental = supportsIndexBuild(resource, "incremental");
  const buildMethod = supportsIncremental ? selectedBuildMethod : "full";
  const [activeTaskLookup, setActiveTaskLookup] = useState<{
    resourceId: string;
    status: "loading" | "ready" | "error";
    task: BuildTask | null;
  }>({ resourceId: resource.id, status: "loading", task: null });
  const [error, setError] = useState<BuildTaskLaunchError | null>(null);
  const [models, setModels] = useState<SmallModel[]>([]);
  const [analyzerCapabilities, setAnalyzerCapabilities] =
    useState<AnalyzerCapabilitiesLoadResult | null>(null);
  const [saving, setSaving] = useState(false);

  const decimalIssues = decimalBuildSchemaIssues(resource);
  const decimalReadinessError =
    decimalIssues.length > 0
      ? t("dataCatalog.build.decimalSchemaUnsupported", {
          fields: decimalIssues
            .map(
              (field) =>
                `${field.name} (${field.type}${field.originalType ? `; ${field.originalType}` : ""})`,
            )
            .join(", "),
        })
      : null;
  const config = useMemo(() => indexFormValuesFromResource(resource), [resource]);
  const primaryKeyFields = config.primaryKeyFields ?? EMPTY_KEY_FIELDS;
  const incrementalFields = supportsIncremental
    ? (config.incrementalFields ?? EMPTY_KEY_FIELDS)
    : EMPTY_KEY_FIELDS;
  const hasResourceConfig = hasPersistedBuildFeatures(resource, supportsIncremental);
  const effectiveFulltextAnalyzers = useMemo(() => {
    const fieldAnalyzers = resource.schema.flatMap(({ features = [] }) =>
      features
        .filter((feature) => feature.featureType === "fulltext")
        .map(({ config }) => (typeof config?.analyzer === "string" ? config.analyzer : undefined)),
    );
    return resolveFulltextAnalyzers(fieldAnalyzers, resource.indexConfig?.defaultFulltextAnalyzer);
  }, [resource.schema, resource.indexConfig?.defaultFulltextAnalyzer]);
  const hasConfiguredAnalyzer = effectiveFulltextAnalyzers.length > 0;
  const missingBatchPrimaryKey = buildMethod !== "streaming" && primaryKeyFields.length === 0;
  const missingBatchIncrementalKey = buildMethod !== "streaming" && incrementalFields.length === 0;
  const canWritePublishedIndex =
    resource.localIndexStatus === "available" && Boolean(resource.localIndexName);
  let batchReadinessError: string | undefined;
  if (missingBatchPrimaryKey) {
    batchReadinessError = t("dataCatalog.build.primaryKeyRequired");
  } else if (buildMethod === "incremental") {
    if (missingBatchIncrementalKey) {
      batchReadinessError = t("dataCatalog.build.incrementalKeyRequired");
    } else if (resource.localIndexStatus === "readonly" && resource.localIndexName) {
      batchReadinessError = t("dataCatalog.build.incrementalRequiresFullRebuild");
    } else if (!canWritePublishedIndex) {
      batchReadinessError = t("dataCatalog.build.incrementalNeedsPublishedIndex");
    }
  }
  const excludedFields = useMemo(
    () => excludedBuildSchemaFields(resource.schema),
    [resource.schema],
  );
  const invalidConfiguredKeyFields = useMemo(() => {
    const keyFieldValidators = buildKeyFieldValidators(resource);
    return [
      ...invalidKeyFields(resource.schema, primaryKeyFields, keyFieldValidators.primary),
      ...invalidKeyFields(resource.schema, incrementalFields, keyFieldValidators.incremental),
    ];
  }, [incrementalFields, primaryKeyFields, resource]);
  const analyzerLabel =
    config.fulltextFields.length > 0 && config.fulltextAnalyzer
      ? t(`dataCatalog.build.analyzers.${config.fulltextAnalyzer}`, {
          defaultValue: config.fulltextAnalyzer,
        })
      : "-";
  const modelLabel =
    config.embeddingFields.length > 0
      ? formatEmbeddingModelDisplay(config.embeddingModel, models)
      : "-";
  const configSummary = t(
    supportsIncremental
      ? "dataCatalog.indexWorkspace.launchConfigSummary"
      : "dataCatalog.indexWorkspace.launchFullConfigSummary",
    {
      analyzer: analyzerLabel,
      primaryKey: primaryKeyFields.length,
      incremental: incrementalFields.length,
      embedding: config.embeddingFields.length,
      fulltext: config.fulltextFields.length,
      model: modelLabel,
    },
  );

  useEffect(() => {
    if (!active) {
      return;
    }

    let alive = true;
    void listSmallModels({ modelType: "embedding", page: 1, size: 200 })
      .then((result) => {
        if (alive) {
          setModels(result.items);
        }
      })
      .catch(() => {
        if (alive) {
          setModels([]);
        }
      });
    return () => {
      alive = false;
    };
  }, [active]);

  useEffect(() => {
    if (!active) {
      return;
    }
    let current = true;
    setBuildMethod("full");
    setError(null);
    setActiveTaskLookup({ resourceId: resource.id, status: "loading", task: null });
    void listBuildTaskPage(
      {
        direction: "desc",
        limit: 1,
        resourceId: resource.id,
        sort: "create_time",
        statuses: ["pending", "running", "stopping"],
      },
      { skipErrorToast: true },
    )
      .then((result) => {
        if (current) {
          setActiveTaskLookup({
            resourceId: resource.id,
            status: "ready",
            task: result.items[0] ?? null,
          });
        }
      })
      .catch(() => {
        if (current) {
          setActiveTaskLookup({ resourceId: resource.id, status: "error", task: null });
        }
      });
    return () => {
      current = false;
    };
  }, [active, resource.id]);

  useEffect(() => {
    if (!active || !hasConfiguredAnalyzer) return;

    let current = true;
    setAnalyzerCapabilities(null);
    void loadAnalyzerCapabilities().then((result) => {
      if (current) setAnalyzerCapabilities(result);
    });
    return () => {
      current = false;
    };
  }, [active, hasConfiguredAnalyzer, resource.id]);

  const lookupCurrent = activeTaskLookup.resourceId === resource.id;
  const existingActive = lookupCurrent ? activeTaskLookup.task : null;
  const taskStatusReady = lookupCurrent && activeTaskLookup.status === "ready";
  const actionsLocked = isActiveBuildTask(existingActive);
  const controlsDisabled = Boolean(disabledReason) || !taskStatusReady || actionsLocked;
  const analyzerState = analyzerCapabilities?.state ?? "loading";
  const analyzerReadinessError = hasConfiguredAnalyzer
    ? getAnalyzerCapabilitiesError(
        t,
        analyzerState,
        analyzerCapabilities?.errorMessage ?? null,
        findUnavailableAnalyzers(analyzerCapabilities?.options ?? [], effectiveFulltextAnalyzers),
      )
    : null;
  let block: { message: string; configure?: boolean; checking?: boolean } | undefined;
  if (disabledReason) {
    block = { message: disabledReason };
  } else if (actionsLocked) {
    block = {
      message: t(
        existingActive?.mode === "streaming"
          ? "dataCatalog.build.streamingActiveLocked"
          : "dataCatalog.build.activeTaskLocked",
      ),
    };
  } else if (decimalReadinessError) {
    block = { message: decimalReadinessError };
  } else if (invalidConfiguredKeyFields.length > 0) {
    block = {
      configure: true,
      message: t("dataCatalog.build.invalidKeyFields", {
        fields: invalidConfiguredKeyFields.join(", "),
      }),
    };
  } else if (!hasResourceConfig) {
    block = { message: t("dataCatalog.build.needConfigFirst"), configure: true };
  } else if (batchReadinessError) {
    block = {
      message: batchReadinessError,
      configure: missingBatchPrimaryKey || missingBatchIncrementalKey,
    };
  } else if (!taskStatusReady) {
    block =
      lookupCurrent && activeTaskLookup.status === "error"
        ? { message: t("dataCatalog.resourceWorkspace.taskStatusUnavailable") }
        : { message: t("dataCatalog.build.checkingTaskStatus"), checking: true };
  } else if (analyzerReadinessError) {
    block = {
      message: analyzerReadinessError,
      checking: analyzerState === "loading" || analyzerState === "idle",
      configure: analyzerState === "ready" || analyzerState === "empty",
    };
  }
  const fullBuildRisk =
    !block && supportsIncremental && buildMethod === "full" && missingBatchIncrementalKey
      ? t("dataCatalog.build.fullBuildWithoutIncrementalKey")
      : undefined;
  const feedback = block?.message ?? fullBuildRisk;
  const executeDescriptionIds = feedback ? `${executeHintId} ${feedbackId}` : executeHintId;

  const createTask = async () => {
    if (block || saving) return;
    setSaving(true);
    setError(null);
    try {
      const task = await createBuildTask({
        mode: buildMethod === "streaming" ? "streaming" : "batch",
        resourceId: resource.id,
        executeType: buildMethod === "streaming" ? undefined : buildMethod,
      });
      setActiveTaskLookup({ resourceId: resource.id, status: "ready", task });
      message.success(t("dataCatalog.build.created", { id: task.id }));
      onStarted(task);
    } catch (persistError) {
      if (persistError instanceof BuildTaskConflictError) {
        setError({ description: t("dataCatalog.build.conflict") });
      } else {
        setError(extractBuildTaskErrorDetails(persistError));
      }
    } finally {
      setSaving(false);
    }
  };

  const startBuild = () => {
    if (block || saving) return;

    void modal.confirm({
      cancelText: t("common.cancel"),
      content:
        excludedFields.length > 0
          ? t("dataCatalog.build.excludedSchemaFieldsConfirmContent", {
              fields: excludedFields
                .map((field) =>
                  field.originalType ? `${field.name} (${field.originalType})` : field.name,
                )
                .join(", "),
            })
          : t("dataCatalog.build.startBuildConfirmContent"),
      okText:
        excludedFields.length > 0
          ? t("dataCatalog.build.excludedSchemaFieldsConfirmOk")
          : t("dataCatalog.build.startBuild"),
      onOk: createTask,
      title:
        excludedFields.length > 0
          ? t("dataCatalog.build.excludedSchemaFieldsConfirmTitle")
          : t("dataCatalog.build.startBuildConfirmTitle"),
    });
  };

  if (!active) {
    return null;
  }

  const executeOptions: Array<{
    description: string;
    key: BuildMethod;
    label: string;
  }> = [
    {
      description: t("dataCatalog.build.executeFullDescription"),
      key: "full",
      label: t("dataCatalog.build.executeFullBuildLabel"),
    },
  ];
  if (supportsIncremental) {
    executeOptions.push({
      description: t("dataCatalog.build.executeIncrementalDescription"),
      key: "incremental",
      label: t("dataCatalog.build.executeIncrementalBuildLabel"),
    });
  }
  if (supportsIncremental && STREAMING_BUILD_ENTRY_ENABLED) {
    executeOptions.push({
      description: t("dataCatalog.build.streamingDescription"),
      key: "streaming",
      label: t("dataCatalog.build.streamingLabel"),
    });
  }
  const selectedExecuteOption =
    executeOptions.find((option) => option.key === buildMethod) ?? executeOptions[0];

  return (
    <div className={formStyles.launchBody}>
      {excludedFields.length > 0 ? (
        <Alert
          message={t("dataCatalog.build.excludedSchemaFieldsHint", {
            fields: excludedFields.map((field) => field.name).join(", "),
          })}
          showIcon
          type="warning"
        />
      ) : null}
      {hasResourceConfig ? (
        <div className={formStyles.launchConfigStrip}>
          <div className={formStyles.launchConfigMain}>
            <span className={formStyles.launchConfigTitle}>
              {t("dataCatalog.indexWorkspace.launchConfigTitle")}
            </span>
            <span className={formStyles.launchConfigText}>{configSummary}</span>
          </div>
          <AppButton onClick={onGoConfigure} size="small" type="link">
            {t("dataCatalog.indexWorkspace.editConfigLink")}
          </AppButton>
        </div>
      ) : null}

      <div className={formStyles.launchControls}>
        <div className={formStyles.launchBuildRow}>
          <div className={formStyles.launchBuildMethods}>
            <span className={formStyles.launchMethodLabel} id={methodLabelId}>
              {t("dataCatalog.build.launchMethod")}
            </span>
            <div
              aria-labelledby={methodLabelId}
              className={formStyles.executeRadioGroup}
              role="radiogroup"
            >
              {executeOptions.map((option) => (
                <label className={formStyles.executeRadio} key={option.key}>
                  <input
                    aria-describedby={
                      buildMethod === option.key ? executeDescriptionIds : undefined
                    }
                    checked={buildMethod === option.key}
                    disabled={controlsDisabled}
                    name={methodLabelId}
                    onChange={() => {
                      setBuildMethod(option.key);
                      setError(null);
                    }}
                    type="radio"
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          </div>
          <AppButton
            aria-describedby={block ? feedbackId : undefined}
            className={formStyles.launchBuildButton}
            disabled={Boolean(block)}
            icon={<ThunderboltOutlined aria-hidden />}
            loading={saving}
            onClick={startBuild}
            type="primary"
          >
            {t("dataCatalog.build.startBuild")}
          </AppButton>
        </div>
        <p className={formStyles.executeInlineHint} id={executeHintId}>
          {selectedExecuteOption.description}
        </p>
        {feedback ? (
          <Alert
            action={
              block?.configure || fullBuildRisk ? (
                <AppButton onClick={onGoConfigure} size="small" type="link">
                  {t("dataCatalog.indexWorkspace.viewConfig")}
                </AppButton>
              ) : undefined
            }
            message={<span id={feedbackId}>{feedback}</span>}
            showIcon
            type={block?.checking ? "info" : "warning"}
          />
        ) : null}
        {error ? <RequestErrorAlert error={error} onDismiss={() => setError(null)} /> : null}
      </div>
    </div>
  );
}
