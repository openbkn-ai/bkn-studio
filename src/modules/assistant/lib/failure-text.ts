/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import i18n from "@/app/locales/i18n";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { BknAgentExecutionError } from "@/shared/agent-stream";

/** Why a request to the assistant failed: its own words, or that it cannot be reached. */
export function failureText(error: unknown) {
  if (error instanceof BknAgentExecutionError) {
    return error.status >= 500 && !error.code
      ? i18n.t("globalAssistant.unavailable")
      : error.message;
  }
  const response = (error as { response?: { status: number; data?: unknown } }).response;
  const answered = response && (response.status < 500 || typeof response.data === "object");
  return answered ? extractRequestErrorMessage(error) : i18n.t("globalAssistant.unavailable");
}
