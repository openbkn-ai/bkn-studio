/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { AssistantRouteMeta } from "@/shared/assistant";

export type ConsoleRouteMeta = {
  descriptionKey?: string;
  menuKey?: string;
  titleKey?: string;
};

export type AppRouteHandle = {
  assistant?: AssistantRouteMeta;
  console?: ConsoleRouteMeta;
};
