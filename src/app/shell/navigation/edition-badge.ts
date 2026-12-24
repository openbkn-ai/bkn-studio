/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { CAPABILITIES } from "@/framework/entitlement/capabilities";
import { capabilityReportedByEndpoint } from "@/modules/subscription/capability-catalog";

// These routes use RequireEdition because bkn-safe does not report their capabilities.
// Let EditionBadge use the same licence check, even with an empty capability list.
export function shouldAlwaysShowEditionBadge(item: { paidCapability?: string }) {
  if (
    item.paidCapability === CAPABILITIES.EXECUTION_FACTORY ||
    item.paidCapability === CAPABILITIES.BUSINESS_PROVENANCE
  ) {
    return false;
  }
  return !item.paidCapability || !capabilityReportedByEndpoint(item.paidCapability);
}
