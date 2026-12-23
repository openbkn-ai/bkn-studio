/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { TFunction } from "i18next";

import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { getIndexCapabilities } from "@/modules/data-catalog/services/index-capability.service";

export type AnalyzerCapabilitiesLoadState = "idle" | "loading" | "ready" | "empty" | "error";

export type AnalyzerCapabilitiesLoadResult = {
  errorMessage: string | null;
  options: string[];
  state: AnalyzerCapabilitiesLoadState;
};

/** Loads the server-owned analyzer snapshot without a client-side fallback. */
export async function loadAnalyzerCapabilities(): Promise<AnalyzerCapabilitiesLoadResult> {
  try {
    const capabilities = await getIndexCapabilities();
    if (capabilities.fulltextAnalyzers.length === 0) {
      return { state: "empty", options: [], errorMessage: null };
    }
    return { state: "ready", options: capabilities.fulltextAnalyzers, errorMessage: null };
  } catch (error) {
    return {
      state: "error",
      options: [],
      errorMessage: extractRequestErrorMessage(error),
    };
  }
}

export function findUnavailableAnalyzers(
  options: string[],
  candidates: Array<string | undefined | null>,
): string[] {
  const available = new Set(options);
  return [
    ...new Set(
      candidates
        .map((item) => item?.trim())
        .filter((item): item is string => Boolean(item && !available.has(item))),
    ),
  ];
}

export function resolveFulltextAnalyzers(
  fieldAnalyzers: Array<string | undefined>,
  resourceAnalyzer = "",
): string[] {
  const fallback = resourceAnalyzer.trim();
  return [
    ...new Set(fieldAnalyzers.map((analyzer) => analyzer?.trim() || fallback).filter(Boolean)),
  ];
}

export function getAnalyzerCapabilitiesError(
  t: TFunction,
  state: AnalyzerCapabilitiesLoadState,
  errorMessage: string | null,
  unavailableAnalyzers: string[],
): string | null {
  if (state === "loading" || state === "idle") {
    return t("dataCatalog.build.analyzersLoading");
  }
  if (state === "error") {
    return t("dataCatalog.build.analyzersLoadError", {
      message: errorMessage ?? t("dataCatalog.build.analyzersLoadErrorFallback"),
    });
  }
  if (state === "empty") {
    return t("dataCatalog.build.noAnalyzers");
  }
  if (unavailableAnalyzers.length > 0) {
    return t("dataCatalog.build.savedAnalyzerUnavailable", {
      analyzers: unavailableAnalyzers.join(", "),
    });
  }
  return null;
}
