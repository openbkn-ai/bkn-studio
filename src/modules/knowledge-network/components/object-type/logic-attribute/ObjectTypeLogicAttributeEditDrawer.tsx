/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { RobotOutlined, TableOutlined } from "@ant-design/icons";
import {
  Alert,
  Col,
  Drawer,
  Form,
  Input,
  Row,
  Segmented,
  Select,
  Table,
  type TableColumnProps,
} from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAppServices } from "@/framework/context/use-app-services";
import { AppButton } from "@/framework/ui/common/AppButton";
import { CypherEditor } from "@/modules/knowledge-network/components/cypher/CypherEditor";
import {
  generateCypher,
  type CypherAgentTexts,
} from "@/modules/knowledge-network/cypher/cypher-ai";
import type { CypherCompletionSchema } from "@/modules/knowledge-network/cypher/cypher-completion";
import {
  cypherParameterReference,
  scanCypherParameters,
} from "@/modules/knowledge-network/cypher/cypher-parameters";
import { cypherName } from "@/modules/knowledge-network/cypher/cypher-samples";
import { errorMarkFrom, type CypherErrorMark } from "@/modules/knowledge-network/cypher/error-mark";
import {
  isPropertyDisplayNameWithinLimit,
  PROPERTY_DISPLAY_NAME_COUNT,
  PROPERTY_DISPLAY_NAME_MAX_LENGTH,
} from "@/modules/knowledge-network/lib/resource-constraints";
import {
  coerceSampleValue,
  logicValueFrom,
} from "@/modules/knowledge-network/lib/logic-statement-trial";
import { runCypherQuery } from "@/modules/knowledge-network/cypher/cypher-query.service";
import { cancelExecution } from "@/modules/knowledge-network/services/bkn-agent-execution.service";
import { getKnowledgeNetwork } from "@/modules/knowledge-network/services/network.service";
import { getObjectTypeSampleData } from "@/modules/knowledge-network/services/object-type.service";
import {
  IDENTIFIER_PATTERN,
  VALUE_FROM_OPTIONS,
  buildDefaultLogicStatement,
  isEmptyExceptZero,
  localStatementProblem,
  syncLogicParameters,
} from "./constants";
import {
  cellText,
  anchorCondition,
  compileLogicSpec,
  emptyLogicSpec,
  logicAgentMessage,
  logicHopOptions,
  logicLabel,
  parseLogicStatement,
  type LogicBuilderSpec,
} from "./logic-builder";
import { LogicDataViewer, type LogicDataViewerType } from "./LogicDataViewer";
import { LogicPropertyBuilder } from "./LogicPropertyBuilder";
import { useLogicPropertySchema, type LogicSchemaProperty } from "./useLogicPropertySchema";
import type {
  ObjectTypeDataProperty,
  ObjectTypeLogicParameter,
  ObjectTypeLogicParameterValueFrom,
  ObjectTypeLogicProperty,
} from "@/modules/knowledge-network/types/knowledge-network";

import styles from "./ObjectTypeLogicAttributeEditDrawer.module.css";

type SettingItem = ObjectTypeLogicParameter & {
  error?: Record<string, string>;
};

/**
 * What a new property starts with when another page drafted it, such as a business rule turned
 * into a logic property: its names and comment, and the request for the Cypher Agent.
 */
export type LogicPropertyDraft = {
  comment?: string;
  displayName?: string;
  name?: string;
  /** Filled into the AI request; the person starts the generation. */
  request?: string;
};

type ObjectTypeLogicAttributeEditDrawerProps = {
  allData: ObjectTypeDataProperty[];
  attrInfo: ObjectTypeLogicProperty;
  /** Starts a new property (one without a name) from this draft. */
  draft?: LogicPropertyDraft;
  logicFields: ObjectTypeLogicProperty[];
  networkId?: string;
  objectTypeId?: string;
  onClose: () => void;
  onOk: (data: ObjectTypeLogicProperty) => void;
  open: boolean;
  title?: string;
};

type LogicAttributeFormValues = {
  comment?: string;
  displayName?: string;
  name?: string;
};

type TrialState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "done"; value: unknown }
  | { message: string; status: "error" };

/** A statement is built with the form or written as Cypher. */
type EditMode = "builder" | "cypher";

type AiState =
  | { status: "idle" }
  | { status: "running"; tool?: string }
  | { status: "done" }
  | { message: string; status: "error" };

function createParameterId() {
  return `param-${Math.random().toString(36).slice(2, 10)}`;
}

function formatTrialValue(value: unknown) {
  if (value === null || value === undefined) return "null";
  return typeof value === "string" ? value : JSON.stringify(value);
}

export function ObjectTypeLogicAttributeEditDrawer({
  allData,
  attrInfo,
  draft,
  logicFields,
  networkId = "",
  objectTypeId = "",
  onClose,
  onOk,
  open,
  title,
}: ObjectTypeLogicAttributeEditDrawerProps) {
  const { t } = useTranslation();
  const { message, modal, runtimeConfig } = useAppServices();
  const [form] = Form.useForm<LogicAttributeFormValues>();
  const [settingList, setSettingList] = useState<SettingItem[]>([]);
  const [statement, setStatement] = useState("");
  const [statementError, setStatementError] = useState<string | null>(null);
  const [errorMark, setErrorMark] = useState<CypherErrorMark | null>(null);
  const [checking, setChecking] = useState(false);
  const [knId, setKnId] = useState("");
  /** Sample values the user typed, by parameter; they win over the instance read below. */
  const [samples, setSamples] = useState<Record<string, string>>({});
  /** One instance of the object type, whose property values are the samples until one is typed. */
  const [sampleRow, setSampleRow] = useState<Record<string, unknown> | null>(null);
  const [trial, setTrial] = useState<TrialState>({ status: "idle" });
  const [mode, setMode] = useState<EditMode>("builder");
  const [spec, setSpec] = useState<LogicBuilderSpec>(() => emptyLogicSpec("expression"));
  const [aiText, setAiText] = useState("");
  const [ai, setAi] = useState<AiState>({ status: "idle" });
  /** The object type the data viewer shows, while it is open. */
  const [viewing, setViewing] = useState<string | null>(null);
  const [base] = useState(() => (typeof window !== "undefined" ? window.location.origin : ""));
  const isDisplayNameManuallyEdited = useRef(false);
  // Counts what a trial answer must still match: any edit, reopening or new run moves it on.
  const trialSeq = useRef(0);
  // The generation in flight, if any; a newer one or closing the drawer replaces it.
  const aiRun = useRef<{ controller: AbortController; runId?: string } | null>(null);
  // The starter statement the Cypher tab put in for a form not yet complete, if any.
  const starterStatement = useRef<string | null>(null);
  const invalidateTrial = () => {
    trialSeq.current += 1;
    setTrial({ status: "idle" });
  };
  const isAddMode = !attrInfo?.name;
  // A saved `tool` source is retired: it is shown, not edited.
  const isRetiredTool = attrInfo?.dataSource?.type === "tool";

  const dataProperties = useMemo(
    () => allData.filter((item) => !logicFields.some((logic) => logic.name === item.name)),
    [allData, logicFields],
  );
  const primaryKeys = useMemo(
    () => dataProperties.filter((item) => item.primaryKey).map((item) => item.name),
    [dataProperties],
  );
  const canRun = Boolean(objectTypeId && networkId);
  const statementContext = useMemo(
    () => ({ objectTypeId, primaryKeys }),
    [objectTypeId, primaryKeys],
  );
  // Parameters of the condition that finds the current instance, for a form not yet complete.
  const anchorOnly = `WHERE ${anchorCondition(primaryKeys)}`;

  const schema = useLogicPropertySchema({
    networkId,
    objectTypeId,
    open: open && !isRetiredTool,
  });
  const currentProperties = useMemo<LogicSchemaProperty[]>(
    () =>
      dataProperties.map((item) => ({
        displayName: item.displayName,
        name: item.name,
        type: item.type,
      })),
    [dataProperties],
  );
  const hopOptions = useMemo(
    () => logicHopOptions(objectTypeId, schema.relations),
    [objectTypeId, schema.relations],
  );
  const relatedProperties = (id: string) =>
    id === objectTypeId ? currentProperties : (schema.properties[id] ?? []);
  // What Cypher editing starts from: the title property, else any property that is no key.
  const defaultProperty =
    dataProperties.find((item) => item.displayKey && !item.primaryKey)?.name ??
    dataProperties.find((item) => !item.primaryKey)?.name ??
    primaryKeys[0];

  const valueFromOptions = useMemo(
    () =>
      VALUE_FROM_OPTIONS.map((item) => ({
        label: t(`knowledgeNetwork.${item.labelKey}`),
        value: item.value,
      })),
    [t],
  );

  const objectTypePropertyNameSet = useMemo(
    () => new Set(dataProperties.map((item) => item.name)),
    [dataProperties],
  );

  const propertyOptions = useMemo(
    () =>
      dataProperties.map((item) => ({
        label: item.displayName || item.name,
        value: item.name,
      })),
    [dataProperties],
  );

  const completionSchema = useMemo<CypherCompletionSchema>(() => {
    const objectTypes = new Map<string, string>();
    if (objectTypeId) objectTypes.set(objectTypeId, objectTypeId);
    for (const relation of schema.relations) {
      objectTypes.set(
        relation.sourceObjectTypeId,
        relation.sourceObjectTypeName || relation.sourceObjectTypeId,
      );
      objectTypes.set(
        relation.targetObjectTypeId,
        relation.targetObjectTypeName || relation.targetObjectTypeId,
      );
    }
    const properties: CypherCompletionSchema["properties"] = { ...schema.properties };
    if (objectTypeId) properties[objectTypeId] = currentProperties;
    return {
      objectTypes: [...objectTypes].map(([id, name]) => ({ id, name })),
      properties,
      relationTypes: schema.relations.map((relation) => ({
        id: relation.id,
        name: relation.name || relation.id,
        sourceId: relation.sourceObjectTypeId,
        targetId: relation.targetObjectTypeId,
      })),
    };
  }, [currentProperties, objectTypeId, schema.properties, schema.relations]);

  /** The current object type and those its relations lead to, as the data viewer lists them. */
  const viewerTypes = useMemo<LogicDataViewerType[]>(() => {
    if (!objectTypeId) return [];
    const names = new Map<string, string>();
    for (const relation of schema.relations) {
      names.set(relation.sourceObjectTypeId, relation.sourceObjectTypeName || "");
      names.set(relation.targetObjectTypeId, relation.targetObjectTypeName || "");
    }
    const related = [...names.keys()].filter((id) => id && id !== objectTypeId);
    return [
      {
        id: objectTypeId,
        name: names.get(objectTypeId) || objectTypeId,
        properties: currentProperties,
      },
      ...related.map((id) => ({
        id,
        name: names.get(id) || id,
        properties: schema.properties[id] ?? [],
      })),
    ];
  }, [currentProperties, objectTypeId, schema.properties, schema.relations]);

  /** Takes an instance's values as the samples of the parameters bound to its properties. */
  const pickSample = (row: Record<string, unknown>) => {
    const picked: Record<string, string> = {};
    for (const item of settingList) {
      if (item.valueFrom === "property" && typeof item.value === "string") {
        picked[item.name] = cellText(row[item.value]);
      }
    }
    invalidateTrial();
    setSamples((current) => ({ ...current, ...picked }));
  };
  const takesSample = settingList.some((item) => item.valueFrom === "property");

  const tokenProvider = useMemo(
    () => ({
      getToken: () => runtimeConfig.auth.tokenManager.getAccessToken() ?? "",
      refresh: () => runtimeConfig.auth.tokenManager.refreshAccessToken(),
    }),
    [runtimeConfig],
  );

  const stopAi = () => {
    const run = aiRun.current;
    aiRun.current = null;
    if (!run) return;
    run.controller.abort();
    if (run.runId) {
      void cancelExecution({ base, tokenProvider, runId: run.runId }).catch(() => undefined);
    }
  };

  useEffect(() => {
    // Opening or closing starts afresh: no answer, sample or in-flight run carries over.
    trialSeq.current += 1;
    stopAi();
    setAi({ status: "idle" });
    setAiText("");
    setSamples({});
    setTrial({ status: "idle" });
    setErrorMark(null);
    setViewing(null);
    starterStatement.current = null;
    if (!open) {
      form.resetFields();
      setSettingList([]);
      setStatement("");
      setStatementError(null);
      setErrorMark(null);
      setSamples({});
      setTrial({ status: "idle" });
      return;
    }
    isDisplayNameManuallyEdited.current = false;
    // Relations need a saved object type; before that only an expression can be built.
    const startKind = objectTypeId ? "aggregate" : "expression";

    if (attrInfo?.dataSource?.type === "cypher") {
      form.setFieldsValue({
        comment: attrInfo.comment,
        displayName: attrInfo.displayName,
        name: attrInfo.name,
      });
      const saved = attrInfo.dataSource.statement ?? "";
      // A statement in one of the form's shapes opens in the form; any other opens as Cypher.
      const parsed = parseLogicStatement(saved, {
        objectTypeId,
        parameters: attrInfo.parameters ?? undefined,
        primaryKeys,
      });
      setSpec(parsed ?? emptyLogicSpec(startKind));
      setMode(parsed ? "builder" : "cypher");
      setStatement(saved);
      setSettingList(attrInfo.parameters ?? []);
    } else if (attrInfo?.name) {
      // A retired `tool` source: shown as it was saved.
      form.setFieldsValue({
        comment: attrInfo.comment,
        displayName: attrInfo.displayName,
        name: attrInfo.name,
      });
      setSettingList(attrInfo.parameters ?? []);
    } else {
      form.resetFields();
      if (draft) {
        form.setFieldsValue({
          comment: draft.comment,
          displayName: draft.displayName,
          name: draft.name,
        });
        if (draft.displayName) isDisplayNameManuallyEdited.current = true;
        setAiText(draft.request ?? "");
      }
      setSpec(emptyLogicSpec(startKind));
      setMode("builder");
      setStatement("");
      setStatementError(null);
      setSettingList(
        syncLogicParameters({
          createId: createParameterId,
          current: [],
          primaryKeys,
          statement: `WHERE ${anchorCondition(primaryKeys)}`,
        }),
      );
    }
    // The statement and bindings start once per opening; later changes come from the user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attrInfo, form, open]);

  // A generation still running when the drawer goes away is stopped on the server too.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => stopAi(), []);

  useEffect(() => {
    if (!open || !networkId || isRetiredTool) return;
    let cancelled = false;
    void getKnowledgeNetwork(networkId, { skipErrorToast: true })
      .then((network) => {
        if (!cancelled && network) setKnId(network.identifier || network.id);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isRetiredTool, networkId, open]);

  useEffect(() => {
    setSampleRow(null);
    if (!open || !networkId || !objectTypeId || isRetiredTool) return;
    let cancelled = false;
    void getObjectTypeSampleData(networkId, objectTypeId)
      .then((preview) => {
        if (!cancelled) setSampleRow(preview?.rows[0] ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isRetiredTool, networkId, objectTypeId, open]);

  /** Puts a statement in place; its parameters are read from `parameterSource`. */
  const applyStatement = (value: string, parameterSource = value) => {
    setStatement(value);
    setStatementError(null);
    setErrorMark(null);
    invalidateTrial();
    setSettingList((current) =>
      syncLogicParameters({
        createId: createParameterId,
        current,
        primaryKeys,
        statement: parameterSource,
      }),
    );
  };

  const compileSpec = (next: LogicBuilderSpec) => {
    // An expression and peers read the current object type; the other kinds the related objects.
    const properties =
      next.kind === "expression" || next.kind === "peers"
        ? currentProperties
        : next.hop
          ? relatedProperties(next.hop.objectTypeId)
          : [];
    const propertyTypes = Object.fromEntries(
      properties.map((item) => [item.name, item.type ?? ""]),
    );
    return compileLogicSpec(next, { ...statementContext, propertyTypes });
  };

  const handleSpecChange = (next: LogicBuilderSpec) => {
    setSpec(next);
    const compiled = compileSpec(next);
    applyStatement(compiled ?? "", compiled ?? anchorOnly);
  };

  const switchMode = (next: EditMode) => {
    if (next === mode) return;
    if (next === "cypher") {
      setMode("cypher");
      if (!statement.trim()) {
        const starter = buildDefaultLogicStatement({
          objectTypeId,
          primaryKeys,
          property: defaultProperty,
        });
        starterStatement.current = starter;
        applyStatement(starter);
      }
      return;
    }
    const starter = starterStatement.current;
    starterStatement.current = null;
    if (starter !== null && statement === starter) {
      // The starter left as it was: back to the form as it was, not to a form read from it.
      setMode("builder");
      handleSpecChange(spec);
      return;
    }
    const parsed = parseLogicStatement(statement, { ...statementContext, parameters: settingList });
    if (parsed) {
      setSpec(parsed);
      setMode("builder");
      return;
    }
    // The statement is no form: going back means building it from the form again.
    void modal.confirm({
      cancelText: t("common.cancel"),
      content: t("knowledgeNetwork.objectTypeLogicBuilder.switchContent"),
      okText: t("knowledgeNetwork.objectTypeLogicBuilder.switchOk"),
      onOk: () => {
        setMode("builder");
        handleSpecChange(spec);
      },
      title: t("knowledgeNetwork.objectTypeLogicBuilder.switchTitle"),
    });
  };

  const agentTexts = useMemo<CypherAgentTexts>(
    () => ({
      busy: t("knowledgeNetwork.cypherQuery.agent.busy"),
      failed: t("knowledgeNetwork.cypherQuery.agent.failed"),
      forbidden: t("knowledgeNetwork.cypherQuery.agent.forbidden"),
      network: t("knowledgeNetwork.cypherQuery.agent.network"),
      notReady: t("knowledgeNetwork.cypherQuery.agent.notReady"),
      timeout: t("knowledgeNetwork.cypherQuery.agent.timeout"),
    }),
    [t],
  );

  const handleGenerate = async () => {
    const description = aiText.trim();
    if (!description || !canRun || !knId) return;
    stopAi();
    const run: { controller: AbortController; runId?: string } = {
      controller: new AbortController(),
    };
    aiRun.current = run;
    setAi({ status: "running" });
    const label = cypherName(logicLabel(objectTypeId));
    const anchor = anchorCondition(primaryKeys);
    const parameters = scanCypherParameters(anchor)
      .names.map((name) => cypherParameterReference(name))
      .join(", ");
    const k = (name: string) => `knowledgeNetwork.objectTypeLogicAi.${name}`;
    const prompt = logicAgentMessage(
      {
        answer: t(k("answer")),
        contract: t(k("contract")),
        current: t(k("current")),
        request: t(k("request"), { description, label }),
        rules: [
          t(k("anchor"), { anchor, label, parameters }),
          t(k("shape")),
          t(k("trial")),
          t(k("fidelity")),
        ],
      },
      statement,
    );
    try {
      const generated = await generateCypher(
        {
          base,
          knId,
          message: prompt,
          onRun: (runId) => {
            run.runId = runId;
          },
          onTool: (tool) => {
            if (aiRun.current === run) setAi({ status: "running", tool });
          },
          signal: run.controller.signal,
          tokenProvider,
        },
        agentTexts,
      );
      if (aiRun.current !== run) return;
      aiRun.current = null;
      if (!generated.query) {
        // An answer with no query may say what the platform's Cypher cannot express.
        setAi({ message: generated.answer.trim() || t(k("noQuery")), status: "error" });
        return;
      }
      // An answer in one of the form's shapes is shown in the form.
      // Bindings kept by name carry over to the answer, so they decide what finds the instance.
      const parsed = parseLogicStatement(generated.query, {
        ...statementContext,
        parameters: settingList,
      });
      if (parsed) setSpec(parsed);
      setMode(parsed ? "builder" : "cypher");
      applyStatement(generated.query);
      setAi({ status: "done" });
    } catch (error) {
      if (aiRun.current !== run) return;
      aiRun.current = null;
      if (run.controller.signal.aborted) return;
      setAi({
        message: error instanceof Error ? error.message : String(error),
        status: "error",
      });
    }
  };

  const updateSettingData = (id: string, updateValue: Partial<SettingItem>) => {
    invalidateTrial();
    setSettingList((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...updateValue, error: {} } : item)),
    );
  };

  const validateParams = () => {
    let hasError = false;
    const next = settingList.map((item) => {
      const valueError =
        item.valueFrom === "property"
          ? typeof item.value !== "string" || !item.value
            ? t("knowledgeNetwork.objectTypeLogicValueRequired")
            : !objectTypePropertyNameSet.has(item.value)
              ? t("knowledgeNetwork.objectTypeLogicAttributeMatchedPropertyMissing")
              : ""
          : item.valueFrom === "const" && isEmptyExceptZero(item.value)
            ? t("knowledgeNetwork.objectTypeLogicValueRequired")
            : "";
      if (valueError) hasError = true;
      return { ...item, error: { value: valueError } };
    });
    setSettingList(next);
    return hasError;
  };

  /** The sample a parameter shows: what was typed, else the read instance's bound property. */
  const sampleText = (item: SettingItem) => {
    const typed = samples[item.name];
    if (typed !== undefined) return typed;
    if (item.valueFrom !== "property" || typeof item.value !== "string") return "";
    return cellText(sampleRow?.[item.value]);
  };

  const sampleFor = (item: SettingItem): unknown => {
    const propertyType =
      item.valueFrom === "property"
        ? dataProperties.find((property) => property.name === item.value)?.type
        : item.type;
    const raw = item.valueFrom === "const" ? String(item.value ?? "") : sampleText(item);
    return coerceSampleValue(raw, propertyType);
  };

  /** What is wrong before anything is sent: an unfinished form, or the statement's own check. */
  const localProblem = () => {
    if (mode === "builder" && !statement.trim()) {
      return t("knowledgeNetwork.objectTypeLogicBuilder.incomplete");
    }
    const local = localStatementProblem(statement);
    return local ? t(`knowledgeNetwork.${local}`) : null;
  };

  /** Plans the statement (`explain`) or runs it with the sample values; null when it passes. */
  const runStatement = async (explain: boolean, seq?: number): Promise<TrialState | null> => {
    const local = localProblem();
    if (local) return { message: local, status: "error" };
    if (!canRun) return null;
    const parameters = Object.fromEntries(settingList.map((item) => [item.name, sampleFor(item)]));
    try {
      const run = await runCypherQuery({
        networkId,
        explain,
        parameters,
        query: statement,
      });
      if (!run.ok) {
        if (seq === undefined || seq === trialSeq.current) {
          setErrorMark(errorMarkFrom(run.error.message, statement));
        }
        return { message: run.error.message, status: "error" };
      }
      if (explain) return null;
      const outcome = logicValueFrom(run.result);
      if (!outcome.ok) {
        return {
          message: t(
            outcome.reason === "columns"
              ? "knowledgeNetwork.objectTypeLogicStatementOneColumn"
              : "knowledgeNetwork.objectTypeLogicStatementOneRow",
          ),
          status: "error",
        };
      }
      return { status: "done", value: outcome.value };
    } catch (error) {
      return { message: error instanceof Error ? error.message : String(error), status: "error" };
    }
  };

  const handleTrial = async () => {
    setErrorMark(null);
    const seq = ++trialSeq.current;
    setTrial({ status: "running" });
    const answer = (await runStatement(false, seq)) ?? { status: "idle" as const };
    if (seq === trialSeq.current) setTrial(answer);
  };

  const handleSubmit = async () => {
    try {
      await form.validateFields();
    } catch {
      return;
    }
    const local = localProblem();
    if (local) {
      setStatementError(local);
      return;
    }
    if (settingList.length > 0 && validateParams()) {
      void message.error(t("knowledgeNetwork.objectTypeLogicAttributeFillParameters"));
      return;
    }
    if (canRun) {
      setChecking(true);
      const problem = await runStatement(true);
      setChecking(false);
      if (problem?.status === "error") {
        setStatementError(problem.message);
        return;
      }
    }

    const formValues = form.getFieldsValue(true) as LogicAttributeFormValues;
    onOk({
      comment: formValues.comment,
      dataSource: { statement, type: "cypher" },
      displayName: formValues.displayName ?? "",
      name: formValues.name ?? "",
      parameters: settingList.map((item) => {
        const { error, children, source, ...parameter } = item;
        void error;
        void children;
        void source;
        return parameter;
      }),
      type: "cypher",
    });
  };

  const parameterColumns: TableColumnProps<SettingItem>[] = [
    {
      dataIndex: "name",
      key: "name",
      render: (value: string) => <code>{`$${value}`}</code>,
      title: t("common.name"),
      width: 180,
    },
    {
      dataIndex: "valueFrom",
      key: "valueFrom",
      render: (_, record) => (
        <Select
          aria-label={t("knowledgeNetwork.objectTypeLogicValueFrom")}
          onChange={(valueFrom: ObjectTypeLogicParameterValueFrom) => {
            updateSettingData(record.id, { value: undefined, valueFrom });
          }}
          options={valueFromOptions}
          placeholder={t("knowledgeNetwork.pleaseSelect")}
          style={{ width: "100%" }}
          value={record.valueFrom}
        />
      ),
      title: t("knowledgeNetwork.objectTypeLogicValueFrom"),
      width: 156,
    },
    {
      dataIndex: "value",
      key: "value",
      render: (_, record) => {
        if (record.valueFrom === "input") {
          return <Input disabled style={{ width: "100%" }} />;
        }
        if (record.valueFrom === "const") {
          return (
            <Input
              aria-label={t("knowledgeNetwork.objectTypeLogicValue")}
              onChange={(event) => updateSettingData(record.id, { value: event.target.value })}
              placeholder={t("knowledgeNetwork.pleaseInput")}
              status={record.error?.value ? "error" : undefined}
              style={{ width: "100%" }}
              value={record.value as string | undefined}
            />
          );
        }
        return (
          <Select
            aria-label={t("knowledgeNetwork.objectTypeLogicValue")}
            filterOption={(input, option) =>
              String(option?.label ?? "")
                .toLowerCase()
                .includes(input.toLowerCase())
            }
            onChange={(value) => updateSettingData(record.id, { value })}
            options={propertyOptions}
            placeholder={t("knowledgeNetwork.pleaseSelect")}
            showSearch
            status={record.error?.value ? "error" : undefined}
            style={{ width: "100%" }}
            value={(record.value as string | undefined) || undefined}
          />
        );
      },
      title: t("knowledgeNetwork.objectTypeLogicValue"),
      width: 260,
    },
    {
      key: "sample",
      render: (_, record) =>
        record.valueFrom === "const" ? null : (
          <Input
            aria-label={t("knowledgeNetwork.objectTypeLogicTrialSample")}
            disabled={!canRun}
            onChange={(event) => {
              invalidateTrial();
              setSamples((current) => ({ ...current, [record.name]: event.target.value }));
            }}
            placeholder={t("knowledgeNetwork.objectTypeLogicTrialSamplePlaceholder")}
            value={sampleText(record)}
          />
        ),
      title: t("knowledgeNetwork.objectTypeLogicTrialSample"),
    },
  ];

  const retiredColumns: TableColumnProps<SettingItem>[] = [
    { dataIndex: "name", key: "name", title: t("common.name") },
    {
      dataIndex: "valueFrom",
      key: "valueFrom",
      title: t("knowledgeNetwork.objectTypeLogicValueFrom"),
    },
    {
      dataIndex: "value",
      key: "value",
      render: (value?: string | number | boolean) =>
        isEmptyExceptZero(value) ? "--" : String(value),
      title: t("knowledgeNetwork.objectTypeLogicValue"),
    },
  ];

  const aiAvailable = canRun && Boolean(knId);

  return (
    <Drawer
      className={styles.drawer}
      destroyOnHidden
      footer={
        <div className={styles.footer}>
          <AppButton onClick={onClose}>
            {isRetiredTool ? t("common.close") : t("common.cancel")}
          </AppButton>
          {isRetiredTool ? null : (
            <AppButton loading={checking} onClick={() => void handleSubmit()} type="primary">
              {t("common.ok")}
            </AppButton>
          )}
        </div>
      }
      maskClosable={false}
      onClose={onClose}
      open={open}
      title={title}
      width={1000}
    >
      {isRetiredTool ? (
        <Alert
          className={styles.notice}
          message={t("knowledgeNetwork.objectTypeLogicToolRetired")}
          showIcon
          type="warning"
        />
      ) : null}
      <Form disabled={isRetiredTool} form={form} layout="vertical">
        <Row gutter={16}>
          <Col span={8}>
            <Form.Item
              label={t("knowledgeNetwork.objectTypePropertyName")}
              name="name"
              rules={[
                { message: t("knowledgeNetwork.pleaseInput"), required: true },
                {
                  message: t("knowledgeNetwork.objectTypeIdPattern"),
                  pattern: IDENTIFIER_PATTERN,
                },
              ]}
            >
              <Input
                disabled={!isAddMode}
                onChange={(event) => {
                  if (!isDisplayNameManuallyEdited.current) {
                    form.setFieldValue("displayName", event.target.value);
                  }
                }}
                placeholder={t("knowledgeNetwork.pleaseInput")}
              />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item
              label={t("knowledgeNetwork.objectTypePropertyDisplayName")}
              name="displayName"
              rules={[
                { message: t("knowledgeNetwork.pleaseInput"), required: true },
                {
                  validator: (_rule, value?: string) =>
                    isPropertyDisplayNameWithinLimit(value ?? "")
                      ? Promise.resolve()
                      : Promise.reject(
                          new Error(
                            t("knowledgeNetwork.objectTypePropertyDisplayNameMaxLength", {
                              max: PROPERTY_DISPLAY_NAME_MAX_LENGTH,
                            }),
                          ),
                        ),
                },
              ]}
            >
              <Input
                count={PROPERTY_DISPLAY_NAME_COUNT}
                disabled={!isAddMode}
                onChange={() => {
                  isDisplayNameManuallyEdited.current = true;
                }}
                placeholder={t("knowledgeNetwork.pleaseInput")}
                showCount
              />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item label={t("knowledgeNetwork.objectTypePropertyType")}>
              <Input
                disabled
                value={t(
                  isRetiredTool
                    ? "knowledgeNetwork.objectTypeLogicAttributeTypeTool"
                    : "knowledgeNetwork.objectTypeLogicAttributeTypeCypher",
                )}
              />
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={16}>
          <Col span={24}>
            <Form.Item label={t("common.description")} name="comment">
              <Input.TextArea
                autoSize={{ maxRows: 7, minRows: 3 }}
                maxLength={1000}
                placeholder={t("knowledgeNetwork.pleaseInput")}
                showCount
              />
            </Form.Item>
          </Col>
        </Row>
      </Form>

      {isRetiredTool ? (
        <>
          <div className={styles.settingTitle}>
            {t("knowledgeNetwork.objectTypeLogicAttributeResource")}
          </div>
          <p className={styles.settingHint}>
            {[
              attrInfo.dataSource?.name,
              attrInfo.dataSource?.toolId,
              attrInfo.dataSource?.resultPath,
            ]
              .filter(Boolean)
              .join(" · ") || "--"}
          </p>
          <Table
            columns={retiredColumns}
            dataSource={settingList}
            pagination={false}
            rowKey="id"
            size="small"
          />
        </>
      ) : (
        <>
          <div className={styles.sectionHead}>
            <div className={styles.settingTitle}>
              {t("knowledgeNetwork.objectTypeLogicDefinition")}
            </div>
            <Segmented<EditMode>
              aria-label={t("knowledgeNetwork.objectTypeLogicDefinition")}
              onChange={switchMode}
              options={[
                {
                  label: t("knowledgeNetwork.objectTypeLogicBuilder.modeBuilder"),
                  value: "builder",
                },
                { label: t("knowledgeNetwork.objectTypeLogicBuilder.modeCypher"), value: "cypher" },
              ]}
              size="small"
              value={mode}
            />
          </div>

          <div className={styles.ai}>
            <Input
              aria-label={t("knowledgeNetwork.objectTypeLogicAi.input")}
              disabled={!aiAvailable || ai.status === "running"}
              onChange={(event) => setAiText(event.target.value)}
              onPressEnter={() => void handleGenerate()}
              placeholder={t(
                aiAvailable
                  ? "knowledgeNetwork.objectTypeLogicAi.placeholder"
                  : "knowledgeNetwork.objectTypeLogicAi.unavailable",
              )}
              prefix={<RobotOutlined className={styles.aiIcon} />}
              value={aiText}
            />
            {ai.status === "running" ? (
              <AppButton
                onClick={() => {
                  stopAi();
                  setAi({ status: "idle" });
                }}
              >
                {t("knowledgeNetwork.objectTypeLogicAi.stop")}
              </AppButton>
            ) : (
              <AppButton
                disabled={!aiAvailable || !aiText.trim()}
                onClick={() => void handleGenerate()}
              >
                {t("knowledgeNetwork.objectTypeLogicAi.generate")}
              </AppButton>
            )}
          </div>
          {ai.status === "running" ? (
            <p className={styles.aiStatus} role="status">
              {ai.tool
                ? t("knowledgeNetwork.objectTypeLogicAi.workingTool", { name: ai.tool })
                : t("knowledgeNetwork.objectTypeLogicAi.working")}
            </p>
          ) : null}
          {ai.status === "done" ? (
            <p className={styles.aiStatus} role="status">
              {t("knowledgeNetwork.objectTypeLogicAi.done")}
            </p>
          ) : null}
          {ai.status === "error" ? (
            <div className={`${styles.fieldError} ${styles.aiError}`} role="alert">
              {ai.message}
            </div>
          ) : null}

          {mode === "builder" ? (
            <>
              <LogicPropertyBuilder
                currentProperties={currentProperties}
                hopOptions={hopOptions}
                loading={schema.loading}
                onChange={handleSpecChange}
                onViewData={canRun ? setViewing : undefined}
                primaryKeys={primaryKeys}
                relatedProperties={relatedProperties}
                relationsAvailable={Boolean(objectTypeId)}
                spec={spec}
              />
              {statement ? (
                <div className={styles.preview}>
                  <div className={styles.previewTitle}>
                    {t("knowledgeNetwork.objectTypeLogicBuilder.preview")}
                  </div>
                  <pre data-testid="logic-statement-preview">{statement}</pre>
                </div>
              ) : null}
            </>
          ) : (
            <>
              <p className={styles.settingHint}>
                {t("knowledgeNetwork.objectTypeLogicStatementHint")}
              </p>
              <CypherEditor
                ariaLabel={t("knowledgeNetwork.objectTypeLogicStatement")}
                errorMark={errorMark}
                maxHeight={320}
                minHeight={140}
                onChange={(value) => applyStatement(value)}
                onHistory={() => undefined}
                onRun={() => void handleTrial()}
                schema={completionSchema}
                value={statement}
              />
            </>
          )}
          {statementError ? (
            <div className={styles.fieldError} role="alert">
              {statementError}
            </div>
          ) : null}

          <div className={styles.sectionHead} style={{ marginTop: 16 }}>
            <div className={styles.settingTitle}>
              {t("knowledgeNetwork.objectTypeLogicAttributeSetting")}
            </div>
            {canRun ? (
              <AppButton
                icon={<TableOutlined />}
                onClick={() => setViewing(objectTypeId ?? null)}
                size="small"
                type="link"
              >
                {t("knowledgeNetwork.objectTypeLogicData.view")}
              </AppButton>
            ) : null}
          </div>
          <Table
            columns={parameterColumns}
            dataSource={settingList}
            locale={{ emptyText: t("knowledgeNetwork.objectTypeLogicNoParameters") }}
            pagination={false}
            rowKey="id"
            size="small"
          />

          <div className={styles.trial}>
            <AppButton
              disabled={!canRun}
              loading={trial.status === "running"}
              onClick={() => void handleTrial()}
            >
              {t("knowledgeNetwork.objectTypeLogicTrialRun")}
            </AppButton>
            {!canRun ? (
              <span className={styles.settingHint}>
                {t("knowledgeNetwork.objectTypeLogicTrialUnavailable")}
              </span>
            ) : null}
            {trial.status === "done" ? (
              <span className={styles.trialResult}>
                {t("knowledgeNetwork.objectTypeLogicTrialResult")}
                <code data-testid="logic-trial-value">{formatTrialValue(trial.value)}</code>
              </span>
            ) : null}
            {trial.status === "error" ? (
              <div className={styles.fieldError} role="alert">
                {trial.message}
              </div>
            ) : null}
          </div>
        </>
      )}
      {canRun && networkId && objectTypeId ? (
        <LogicDataViewer
          currentObjectTypeId={objectTypeId}
          networkId={networkId}
          objectTypeId={viewing ?? objectTypeId}
          objectTypes={viewerTypes}
          onClose={() => setViewing(null)}
          onPick={takesSample ? pickSample : undefined}
          open={viewing !== null}
        />
      ) : null}
    </Drawer>
  );
}
