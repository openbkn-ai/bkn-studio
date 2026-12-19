/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import {
  loadBusinessPathTopology,
  type ExplorationTopology,
} from "../../../services/business-path-topology.service";
import type {
  BusinessPath,
  PathQuery,
  PathSearchStatus,
  PathWorkerRequest,
  PathWorkerResponse,
} from "../../../utils/business-path-search";

export function useBusinessPathExplorer(networkId: string) {
  const [topology, setTopology] = useState<ExplorationTopology>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [revision, setRevision] = useState(0);
  const workerRef = useRef<Worker | null>(null);
  const [paths, setPaths] = useState<BusinessPath[]>([]);
  const [status, setStatus] = useState<PathSearchStatus | "idle">("idle");

  const terminate = useCallback(() => {
    workerRef.current?.terminate();
    workerRef.current = null;
  }, []);

  const clearSearch = useCallback(() => {
    terminate();
    setPaths([]);
    setStatus("idle");
  }, [terminate]);

  const reload = useCallback(() => {
    clearSearch();
    setTopology(undefined);
    setLoading(true);
    setLoadError(false);
    setRevision((current) => current + 1);
  }, [clearSearch]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError(false);
    setTopology(undefined);
    clearSearch();
    void loadBusinessPathTopology(networkId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setTopology(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [networkId, revision, clearSearch]);

  useEffect(() => terminate, [terminate]);

  function send(message: PathWorkerRequest) {
    workerRef.current?.postMessage(message);
  }

  function start(query: PathQuery) {
    clearSearch();
    if (!topology) return;
    try {
      const worker = new Worker(
        new URL("../../../utils/business-path-search.worker.ts", import.meta.url),
        { type: "module" },
      );
      workerRef.current = worker;
      setStatus("running");
      worker.onmessage = ({ data }: MessageEvent<PathWorkerResponse>) => {
        if (workerRef.current !== worker) return;
        if (data.paths.length) setPaths((current) => [...current, ...data.paths]);
        setStatus(data.status);
        if (["complete", "limited", "error"].includes(data.status)) terminate();
      };
      worker.onerror = () => {
        if (workerRef.current !== worker) return;
        setStatus("error");
        terminate();
      };
      send({ kind: "start", graph: topology.graph, query });
    } catch {
      terminate();
      setStatus("error");
    }
  }

  return {
    topology,
    loading,
    loadError,
    paths,
    status,
    reload,
    clearSearch,
    start,
    stop: () => send({ kind: "pause" }),
    resume: () => {
      if (workerRef.current) {
        setStatus("running");
        send({ kind: "resume" });
      }
    },
  };
}
