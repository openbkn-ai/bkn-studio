/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { extractRequestErrorMessage, readErrorDetails } from "@/framework/request/error-message";

/**
 * A refused object type save as the user reads it. A generic refusal such as an invalid parameter
 * names what to fix only in its details, for example each property mapped to a field the resource
 * no longer has, so text details follow the description. Structured details are left out.
 */
export function objectTypeSaveErrorMessage(error: unknown): string {
  const description = extractRequestErrorMessage(error);
  const details = readErrorDetails(error);
  const detailText = typeof details === "string" ? details.trim() : "";
  return detailText && detailText !== description ? `${description} ${detailText}` : description;
}
