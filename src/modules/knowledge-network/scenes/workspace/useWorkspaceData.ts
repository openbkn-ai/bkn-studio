/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { extractRequestErrorMessage } from "@/framework/request/error-message";
import {
  getKnowledgeNetwork,
  getKnowledgeNetworkStatistics,
  listKnowledgeNetworkRecentObjects,
} from "@/modules/knowledge-network/services/knowledge-network.service";
import { logServiceFallback } from "@/modules/knowledge-network/services/shared/runtime";
import type {
  KnowledgeNetworkRecord,
  KnowledgeNetworkRecentObject,
} from "@/modules/knowledge-network/types/knowledge-network";
import type { KnowledgeNetworkStatistics } from "@/modules/knowledge-network/types/network";

/**
 * Counts a section read itself (an extension's list totals) win over what the statistics call
 * says, for as long as this network and version stay on screen.
 */
function withStatistics(
  detail: KnowledgeNetworkRecord,
  patch: Partial<KnowledgeNetworkStatistics>,
): KnowledgeNetworkRecord {
  return Object.keys(patch).length === 0
    ? detail
    : { ...detail, statistics: { ...detail.statistics, ...patch } };
}

/**
 * `reloadKey` changes when what the workspace reads changes under it, such as the version of a
 * versioned network on screen; everything is loaded again then.
 */
export function useWorkspaceData(networkId: string, reloadKey = "") {
  const [detail, setDetail] = useState<KnowledgeNetworkRecord | null>(null);
  const [recentObjects, setRecentObjects] = useState<KnowledgeNetworkRecentObject[]>([]);
  const [detailLoading, setDetailLoading] = useState(true);
  const [recentLoading, setRecentLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [sectionError, setSectionError] = useState<string | null>(null);
  const recentLoadedRef = useRef(false);
  const appliedStatisticsRef = useRef<Partial<KnowledgeNetworkStatistics>>({});
  // Counts that arrived before the network did; merged into it once, when it loads.
  const pendingStatisticsRef = useRef<Partial<KnowledgeNetworkStatistics> | null>(null);
  const detailRequestRef = useRef(0);
  const detailRef = useRef<KnowledgeNetworkRecord | null>(null);
  detailRef.current = detail;

  const clearSectionCache = useCallback(() => {
    recentLoadedRef.current = false;
    appliedStatisticsRef.current = {};
    pendingStatisticsRef.current = null;
  }, []);

  const applyStatistics = useCallback((patch: Partial<KnowledgeNetworkStatistics>) => {
    appliedStatisticsRef.current = { ...appliedStatisticsRef.current, ...patch };
    const current = detailRef.current;
    if (!current) {
      pendingStatisticsRef.current = { ...pendingStatisticsRef.current, ...patch };
      return;
    }

    pendingStatisticsRef.current = null;
    const next = withStatistics(current, patch);
    detailRef.current = next;
    setDetail(next);
  }, []);

  const loadRecentObjects = useCallback(
    async (options?: { force?: boolean }) => {
      if (!networkId) {
        return;
      }

      if (!options?.force && recentLoadedRef.current) {
        return;
      }

      setRecentLoading(true);
      setSectionError(null);

      try {
        setRecentObjects(await listKnowledgeNetworkRecentObjects(networkId));
        recentLoadedRef.current = true;
      } catch (error) {
        logServiceFallback("useWorkspaceData.overview.recentObjects", error);
        setRecentObjects([]);
        setSectionError(extractRequestErrorMessage(error));
      } finally {
        setRecentLoading(false);
      }
    },
    [networkId],
  );

  const loadDetail = useCallback(async () => {
    if (!networkId) {
      return;
    }

    const requestId = detailRequestRef.current + 1;
    detailRequestRef.current = requestId;
    setDetailLoading(true);
    setDetailError(null);

    try {
      const fetched = await getKnowledgeNetwork(networkId, { skipErrorToast: true });
      if (detailRequestRef.current !== requestId) {
        return;
      }
      const pending = pendingStatisticsRef.current;
      pendingStatisticsRef.current = null;
      const merged = fetched && pending ? withStatistics(fetched, pending) : fetched;
      detailRef.current = merged;
      setDetail(merged);

      void getKnowledgeNetworkStatistics(networkId)
        .then((statistics) => {
          if (!statistics || detailRequestRef.current !== requestId) {
            return;
          }
          const current = detailRef.current;
          if (!current || current.id !== networkId) {
            return;
          }
          const withStatisticsLoaded = withStatistics(
            { ...current, statistics },
            appliedStatisticsRef.current,
          );
          detailRef.current = withStatisticsLoaded;
          setDetail(withStatisticsLoaded);
        })
        .catch((error) => {
          logServiceFallback("useWorkspaceData.statistics", error);
        });
    } catch (error) {
      if (detailRequestRef.current !== requestId) {
        return;
      }
      detailRef.current = null;
      setDetail(null);
      setDetailError(extractRequestErrorMessage(error));
    } finally {
      if (detailRequestRef.current === requestId) {
        setDetailLoading(false);
      }
    }
  }, [networkId]);

  useEffect(() => {
    clearSectionCache();
    setRecentObjects([]);
    void loadDetail();
  }, [clearSectionCache, loadDetail, networkId, reloadKey]);

  const loadWorkspaceData = useCallback(async () => {
    clearSectionCache();
    await loadDetail();
  }, [clearSectionCache, loadDetail]);

  return {
    applyStatistics,
    detail,
    detailError,
    detailLoading,
    loadError: detailError,
    loadWorkspaceData,
    loadRecentObjects,
    recentObjects,
    recentLoading,
    /** Reads the network again, such as its draft state after a write that changed the draft. */
    reloadDetail: loadDetail,
    sectionError,
  };
}
