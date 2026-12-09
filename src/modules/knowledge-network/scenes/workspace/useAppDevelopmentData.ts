/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useMemo, useState } from "react";

import { CAPABILITIES } from "@/framework/entitlement/capabilities";
import { useCapability } from "@/framework/entitlement/use-entitlement";
import { useRuntimeConfig } from "@/framework/context/use-runtime-config";
import { extensionSlot } from "@/framework/extension/registry";
import type { WorkspaceAppDevelopmentExtras } from "@/framework/extension/slots/workspace";
import {
  cypherCall,
  queryObjectsCall,
  searchCall,
  type SampleRow,
  type ToolCall,
} from "@/modules/knowledge-network/services/app-development-examples";
import {
  fetchOAuthEndpoints,
  fetchPlatformVersion,
} from "@/modules/knowledge-network/services/app-development.service";
import type { OsdkRelation } from "@/modules/knowledge-network/services/app-development-osdk";
import type { OAuthEndpoints } from "@/modules/knowledge-network/services/app-development-render";
import {
  listMcpTools,
  type ContextLoaderEnv,
  type McpAuth,
  type McpToolDef,
} from "@/modules/knowledge-network/services/context-loader.service";
import { getObjectTypeDefinitions } from "@/modules/knowledge-network/services/network-schema.service";
import {
  listKnowledgeNetworkObjectTypes,
  queryObjectTypeInstances,
} from "@/modules/knowledge-network/services/object-type.service";
import { listKnowledgeNetworkRelationTypes } from "@/modules/knowledge-network/services/relation-type.service";

export type AppDevelopmentData = {
  platformVersion: string | null;
  /** null when the platform's tool definitions could not be read. */
  tools: McpToolDef[] | null;
  queryObjects: {
    call: ToolCall;
    objectTypeId: string;
    name: string;
    filtered: boolean;
    /** The sample instance, for the typed-package and agent examples too. */
    row: SampleRow | null;
    /** Property ids from the network's schema. */
    properties: string[];
    /** A relation that starts here and reaches data, for following it from the typed package. */
    relation?: OsdkRelation;
  } | null;
  /** Object types with data behind them, in the network's order, for the sample app's side list. */
  objectTypes: Array<{ id: string; name: string }>;
  cypher: { call: ToolCall; name: string; anchored: boolean } | null;
  search: { call: ToolCall; name: string } | null;
  /** Examples of the Dynamic Model; each is undefined, and not shown, in a build without it. */
  metric?: WorkspaceAppDevelopmentExtras["metric"];
  action?: WorkspaceAppDevelopmentExtras["action"];
  fn?: WorkspaceAppDevelopmentExtras["fn"];
  /** null when the platform's OAuth metadata could not be read. */
  oauth: OAuthEndpoints | null;
};

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: AppDevelopmentData };

function settled<T>(result: PromiseSettledResult<T>): T | null {
  return result.status === "fulfilled" ? result.value : null;
}

async function loadAppDevelopmentData(
  env: ContextLoaderEnv,
  auth: McpAuth,
  networkId: string,
  metricsAvailable: boolean,
  signal: AbortSignal,
): Promise<AppDevelopmentData> {
  // The network's model and its rows come from the product's own reads. The tool list is the one
  // read here that is about MCP: the page checks its examples against the platform's tools.
  const [objectTypesResult, relationTypesResult, versionResult, toolsResult, oauth] =
    await Promise.allSettled([
      listKnowledgeNetworkObjectTypes(networkId, { skipErrorToast: true }),
      listKnowledgeNetworkRelationTypes(networkId, { skipErrorToast: true }),
      fetchPlatformVersion(),
      listMcpTools(env, auth, signal),
      fetchOAuthEndpoints(signal),
    ]);
  if (objectTypesResult.status === "rejected") throw objectTypesResult.reason;
  if (relationTypesResult.status === "rejected") throw relationTypesResult.reason;
  const objectTypes = objectTypesResult.value;
  const relationTypes = relationTypesResult.value.map((item) => ({
    id: item.id,
    name: item.name || item.id,
    sourceId: item.sourceObjectTypeId,
    targetId: item.targetObjectTypeId,
  }));
  const knId = env.knId;

  const samples = new Map<string, Promise<SampleRow | null>>();
  const sample = (objectTypeId: string) => {
    let row = samples.get(objectTypeId);
    if (!row) {
      row = queryObjectTypeInstances(networkId, objectTypeId, {
        limit: 1,
        needTotal: false,
        signal,
      })
        .then(({ rows }) => rows[0] ?? null)
        .catch(() => null);
      samples.set(objectTypeId, row);
    }
    return row;
  };

  const queryable = objectTypes.filter((objectType) => objectType.dataSource?.id);
  const queryableIds = new Set(queryable.map((objectType) => objectType.id));
  const nameOf = (objectTypeId: string) =>
    objectTypes.find((objectType) => objectType.id === objectTypeId)?.name || objectTypeId;
  /** A relation from here whose far end has data, so following it returns rows. */
  const relationFrom = (objectTypeId: string, except?: string) =>
    relationTypes.find(
      (item) =>
        item.sourceId === objectTypeId && item.id !== except && queryableIds.has(item.targetId),
    );

  // Properties are shown for the first queryable object type and the far end of its relation
  // only, so only their definitions are read.
  const firstQueryable = queryable.at(0);
  const definitionIds = firstQueryable
    ? [
        ...new Set(
          [firstQueryable.id, relationFrom(firstQueryable.id)?.targetId].filter(
            (id): id is string => Boolean(id),
          ),
        ),
      ]
    : [];
  const definitions = definitionIds.length
    ? await getObjectTypeDefinitions(networkId, definitionIds).catch(() => [])
    : [];
  const propertiesOf = (objectTypeId: string) =>
    (definitions.find((definition) => definition.id === objectTypeId)?.data_properties ?? [])
      .map((property) => property.name)
      .filter((name): name is string => Boolean(name));

  const osdkRelation = (objectTypeId: string): OsdkRelation | undefined => {
    const first = relationFrom(objectTypeId);
    if (!first) return undefined;
    const next = relationFrom(first.targetId, first.id);
    return {
      id: first.id,
      name: first.name,
      targetId: first.targetId,
      targetName: nameOf(first.targetId),
      targetProperties: propertiesOf(first.targetId),
      next: next ? { id: next.id, name: next.name, targetName: nameOf(next.targetId) } : undefined,
    };
  };

  const queryObjects = async () => {
    const objectType = firstQueryable;
    if (!objectType) return null;
    const row = await sample(objectType.id);
    const { call, filtered } = queryObjectsCall(knId, objectType.id, row);
    return {
      call,
      objectTypeId: objectType.id,
      name: objectType.name || objectType.id,
      filtered,
      row,
      properties: propertiesOf(objectType.id),
      relation: osdkRelation(objectType.id),
    };
  };

  const cypher = async () => {
    const relation = relationTypes.find(
      (item) => queryableIds.has(item.sourceId) && queryableIds.has(item.targetId),
    );
    if (!relation) return null;
    const [sourceRow, targetRow] = await Promise.all([
      sample(relation.sourceId),
      sample(relation.targetId),
    ]);
    const { call, anchored } = cypherCall(knId, relation, sourceRow, targetRow);
    return { call, name: relation.name, anchored };
  };

  const searchable = objectTypes.find(
    (objectType) => objectType.indexStatus?.state === "available",
  );
  const search = searchable
    ? {
        call: searchCall(knId, searchable.name || searchable.id),
        name: searchable.name || searchable.id,
      }
    : null;

  const loadExtras = extensionSlot("workspaceLoadAppDevelopmentExtras");
  const extras = async (): Promise<WorkspaceAppDevelopmentExtras> =>
    loadExtras
      ? loadExtras({
          auth,
          env,
          metricsAvailable,
          networkId,
          queryableObjectTypeIds: queryable.map((objectType) => objectType.id),
          sample,
          signal,
        }).catch(() => ({}))
      : {};

  const [queryObjectsData, cypherData, extrasData] = await Promise.all([
    queryObjects(),
    cypher(),
    extras(),
  ]);

  return {
    platformVersion: settled(versionResult),
    tools: settled(toolsResult),
    queryObjects: queryObjectsData,
    objectTypes: queryable.map((objectType) => ({
      id: objectType.id,
      name: objectType.name || objectType.id,
    })),
    cypher: cypherData,
    search,
    ...extrasData,
    oauth: settled(oauth),
  };
}

/** Everything the page renders, read once per network; nothing here writes. */
export function useAppDevelopmentData(networkId: string, knId: string) {
  const runtimeConfig = useRuntimeConfig();
  const metricsAvailable =
    useCapability(CAPABILITIES.OBJECT_METRICS, "professional") === "available";
  const [state, setState] = useState<State>({ status: "loading" });

  const auth = useMemo<McpAuth>(
    () => ({
      getToken: () => runtimeConfig.auth.tokenManager.getAccessToken() ?? "",
      refresh: () => runtimeConfig.auth.tokenManager.refreshAccessToken(),
    }),
    [runtimeConfig],
  );
  const env = useMemo<ContextLoaderEnv>(
    () => ({ base: window.location.origin, token: auth.getToken?.() ?? "", knId }),
    [auth, knId],
  );

  useEffect(() => {
    if (!networkId || !knId) return;
    const controller = new AbortController();
    setState({ status: "loading" });
    loadAppDevelopmentData(env, auth, networkId, metricsAvailable, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ status: "ready", data });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          message: error instanceof Error ? error.message : String(error),
        });
      });
    return () => controller.abort();
  }, [auth, env, knId, metricsAvailable, networkId]);

  return { state, env, auth };
}
