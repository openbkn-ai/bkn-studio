/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type {
  ContextLoaderEnv,
  ContextLoaderMode,
  ContextLoaderOp,
  KnDetail,
  McpAuth,
  TestDataFill,
} from "@/modules/knowledge-network/services/context-loader.service";

/**
 * Extension slots (Context Loader panel). The panel lists the tools the deployment reports; a
 * tool only an extending build carries gets its summary, example and test-data fill from here.
 */
export type ContextLoaderSlots = {
  /** Curated summaries and example arguments for tools only the extending build reports. */
  contextLoaderExtraOps: readonly ContextLoaderOp[];
  /** Test-data fill for operations the extension owns. */
  contextLoaderTestData: {
    opIds: readonly string[];
    /**
     * A message is returned instead of a fill when the network has nothing to fill from. In MCP
     * mode Studio narrows the body to the arguments the reported tool declares.
     */
    fill(context: {
      op: ContextLoaderOp;
      mode: ContextLoaderMode;
      /** The network as Context Loader names it, for the request being filled. */
      knId: string;
      /** The network's bkn-backend id, for product reads the fill makes. */
      networkId: string;
      env: ContextLoaderEnv;
      auth?: McpAuth;
      detail: KnDetail;
      signal?: AbortSignal;
    }): Promise<TestDataFill | { warning: string } | null>;
  };
};
