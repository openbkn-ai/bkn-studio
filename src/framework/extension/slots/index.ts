/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { AgentCypherSlots } from "@/framework/extension/slots/agent-cypher";
import type { ContextLoaderSlots } from "@/framework/extension/slots/context-loader";
import type { GraphSlots } from "@/framework/extension/slots/graph";
import type { KnVersionSlots } from "@/framework/extension/slots/kn-version";
import type { EvalSlots, HomeSlots } from "@/framework/extension/slots/home";
import type { NetworkDataSlots } from "@/framework/extension/slots/network-data";
import type { ObjectTypeSlots } from "@/framework/extension/slots/object-type";
import type { WorkspaceSlots } from "@/framework/extension/slots/workspace";

/**
 * Everything an extending build can plug into Studio's own screens, by name. One slot has one
 * implementation: the first installed extension that provides it wins. A screen reads a slot
 * with extensionSlot while it renders (never at module load, which may run before the
 * extensions register) and renders without the feature when no extension provides it.
 */
export type StudioSlots = WorkspaceSlots &
  ObjectTypeSlots &
  GraphSlots &
  NetworkDataSlots &
  AgentCypherSlots &
  ContextLoaderSlots &
  KnVersionSlots &
  HomeSlots &
  EvalSlots;
