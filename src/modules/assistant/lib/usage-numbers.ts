/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { formatNumber } from "@/framework/i18n/format";

/** Tokens as people speak of them in every language: 25.9M, 498.1K. */
export const tokens = (count: number) =>
  formatNumber(count, { locale: "en-US", notation: "compact", maximumFractionDigits: 1 });

/** The values of the texts `globalAssistant.chat.usage` and `usageShort`. */
export function usageNumbers(usage: {
  input_tokens?: number;
  cached_tokens?: number;
  output_tokens?: number;
}) {
  return {
    input: tokens(usage.input_tokens ?? 0),
    cached: tokens(usage.cached_tokens ?? 0),
    output: tokens(usage.output_tokens ?? 0),
    total: tokens((usage.input_tokens ?? 0) + (usage.output_tokens ?? 0)),
  };
}
