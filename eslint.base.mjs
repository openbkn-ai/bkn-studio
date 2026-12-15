/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export const ignoreConfig = {
  ignores: ["dist", "node_modules", "scripts/**", "tests/e2e/**"],
};

export const reactPluginConfig = {
  plugins: {
    "react-hooks": reactHooks,
    "react-refresh": reactRefresh,
  },
  rules: {
    ...reactHooks.configs.recommended.rules,
    "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
  },
};

const baseRestrictedSyntax = [
  {
    message:
      "Do not gate visibility based on license features[]: authorization is edition-based, and features are transmitted but never evaluated. Use useCapability() / CapabilityGate (framework/entitlement). See ee-design.md §3.2.",
    selector:
      "CallExpression[callee.property.name=/^(includes|indexOf|some|find|filter)$/][callee.object.property.name='features']",
  },
  {
    message:
      "Static Modal dialogs ignore the app theme. Use modal from useAppServices() (framework/context/use-app-services).",
    selector:
      "CallExpression[callee.object.name='Modal'][callee.property.name=/^(confirm|info|success|error|warning)$/]",
  },
];

// Pages read the product APIs (bkn-backend, ontology-query), never Context Loader (MCP). Context
// Loader answers are shaped for agents: they narrow past size limits (get_kn_detail drops to a
// navigation shell on large networks) and follow the agent's restrictions, which a person using
// a page neither sees nor expects. Only features that must use MCP may call it: the MCP debug
// console, the Agent, and app development's live examples of the Context Loader API. Type imports
// stay open everywhere; they call nothing.
const CONTEXT_LOADER_MESSAGE =
  "Pages read product APIs (bkn-backend, ontology-query), not Context Loader: its answers are shaped for agents and narrow on large networks. Only MCP features (debug console, Agent, app development's Context Loader examples) may call it; see contextLoaderCallers in eslint.base.mjs.";

const contextLoaderPathSyntax = [
  {
    message: CONTEXT_LOADER_MESSAGE,
    // esquery regexes cannot hold an escaped "/", so it is written \\x2F.
    selector: "Literal[value=/\\x2Fagent-retrieval\\x2F/]",
  },
  {
    message: CONTEXT_LOADER_MESSAGE,
    selector: "TemplateElement[value.raw=/\\x2Fagent-retrieval\\x2F/]",
  },
];

/** Files that may call Context Loader, each because its feature is MCP itself. */
const contextLoaderCallers = [
  "src/modules/knowledge-network/services/context-loader.service.ts",
  // The MCP debug console.
  "src/modules/knowledge-network/scenes/ExperienceScene.tsx",
  "src/modules/knowledge-network/scenes/ContextLoaderIntegrationPanel.tsx",
  // The Agent: its tools are the MCP tools, its turns run through the managed lifecycle.
  "src/modules/knowledge-network/components/agent-chat/AgentConfigDrawer.tsx",
  "src/modules/knowledge-network/services/bkn-lifecycle.service.ts",
  // App development teaches the Context Loader API: its examples check the real MCP tool list
  // and its "try it" boxes run the very call they show.
  "src/modules/knowledge-network/scenes/workspace/useAppDevelopmentData.ts",
  "src/modules/knowledge-network/services/app-development.service.ts",
];

/** Files that name Context Loader's address: its client and the setup it shows developers. */
const contextLoaderAddressHolders = [
  "src/modules/knowledge-network/services/context-loader.service.ts",
  "src/modules/knowledge-network/scenes/ExperienceScene.tsx",
  "src/modules/knowledge-network/services/mcp-client-config.ts",
  "src/modules/knowledge-network/services/app-development-examples.ts",
  "src/modules/knowledge-network/scenes/workspace/appDevelopmentContent.ts",
];

const testFiles = ["src/**/*.test.{ts,tsx}", "src/test/**"];

export const contextLoaderBoundaryConfigs = [
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [...contextLoaderCallers, ...testFiles],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              allowTypeImports: true,
              group: ["**/services/context-loader.service"],
              message: CONTEXT_LOADER_MESSAGE,
            },
          ],
        },
      ],
    },
  },
  {
    files: [...contextLoaderAddressHolders, ...testFiles],
    rules: {
      "no-restricted-syntax": ["error", ...baseRestrictedSyntax],
    },
  },
];

export function createTypeScriptConfig({ typeChecked }) {
  return {
    extends: [
      js.configs.recommended,
      ...(typeChecked ? tseslint.configs.recommendedTypeChecked : tseslint.configs.recommended),
    ],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2023,
      globals: globals.browser,
      ...(typeChecked
        ? {
            parserOptions: {
              project: ["./tsconfig.app.json", "./tsconfig.node.json"],
              tsconfigRootDir: import.meta.dirname,
            },
          }
        : {}),
    },
    ...reactPluginConfig,
    rules: {
      ...reactPluginConfig.rules,
      // Studio never imports enterprise code. The enterprise image builds this repository
      // with its own extensions registered through `@/app/extensions/installed` (see
      // framework/extension/registry.ts); an import in the other direction would stop the
      // public repository from building on its own. `@ee/` is that build's source alias.
      "no-restricted-imports": [
        "error",
        {
          // antd's static feedback renders outside the React tree, so it ignores the app theme
          // (dark mode, corner radius, primary colour) and locale.
          paths: [
            {
              importNames: ["message", "notification"],
              message:
                "Static antd feedback ignores the app theme. Use message from useAppServices() (framework/context/use-app-services).",
              name: "antd",
            },
          ],
          patterns: [
            {
              group: ["@ee/*", "**/openbkn-ee/**"],
              message:
                "Studio must not import enterprise code. Enterprise features register through @/app/extensions/installed in the enterprise build.",
            },
          ],
        },
      ],
      // Never gate visibility based on a license's features[].
      //
      // Authorization is evaluated by **edition** (server-side
      // entitlement.AtLeast). The license's features[] is transmitted but never
      // evaluated: it is the original data for display and audit reconciliation.
      // Using it for visibility gates reintroduces fine-grained authorization
      // through a back door in the least enforceable layer: anyone can change a
      // frontend condition, and it can expose an entry that inevitably returns
      // 404 in a real "community image + professional license" deployment (the
      // license contains a key while the image lacks the corresponding code).
      // 10.211.55.4 is currently such a deployment.
      //
      // The server enforces this discipline in two places (the API documentation
      // and the Features() doc comment). This is the third, and the only place
      // that can enforce it automatically. Use useCapability() for
      // capability-based visibility. See bkn-docs docs/shared/licensing/
      // ee-design.md §3.2.
      //
      // This only catches shapes such as `x.features.includes(...)`; it cannot
      // catch a destructured bare `features`. The type boundary covers that case:
      // useEntitlement does not expose features.
      "no-restricted-syntax": ["error", ...baseRestrictedSyntax, ...contextLoaderPathSyntax],
      ...(typeChecked
        ? {
            "@typescript-eslint/no-unsafe-argument": "warn",
            "@typescript-eslint/no-unsafe-assignment": "warn",
            "@typescript-eslint/no-unsafe-member-access": "warn",
            "@typescript-eslint/no-unsafe-return": "warn",
            "@typescript-eslint/restrict-template-expressions": "warn",
          }
        : {}),
    },
  };
}
