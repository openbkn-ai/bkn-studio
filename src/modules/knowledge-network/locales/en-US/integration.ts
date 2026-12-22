/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

export const integrationPart = {
  integration: {
    title: "Integrate OpenBKN capabilities",
    description:
      "Provide a unified integration entry for agent platforms and business systems. MCP is for agent tool calls, CLI is for terminals and agents, and SDK is for building apps on a knowledge network.",
    descriptionHelpLabel: "View integration method help",
    modeLabel: "Integration method",
    tabsAriaLabel: "Knowledge network integration methods",
    tabs: {
      mcp: "MCP integration",
      cli: "CLI integration",
      sdk: "SDK integration",
    },
    mcpWorkspace: {
      tabsAriaLabel: "MCP integration workspace",
      tabs: {
        connect: "Client setup",
        debug: "Tool debugging",
      },
      guide: {
        heading: "Debug MCP tools online",
        description:
          "Call the MCP tools the platform offers agents, and see each tool's parameters, request and result. Before connecting a client, check here that the tools work on this knowledge network.",
        steps: {
          pick: "Pick the knowledge network to debug on the right. Its tools load.",
          tool: "Pick a tool in the list on the left and read its API doc. Auto-fill builds a request from the network's actual structure and sample rows.",
          run: "Run it to see the result. Request debug has this call's cURL command, to repeat it in a terminal.",
        },
        eyebrow: "MCP tools/call",
        title: "Choose a knowledge network",
        open: "Start debugging",
      },
      networkLabel: "Knowledge network",
      networkLoading: "Loading knowledge networks…",
      openNetwork: "View knowledge network",
      retry: "Retry",
      loadFailedTitle: "Failed to load knowledge networks",
      loadFailedDescription: "The available knowledge networks could not be loaded. Please retry.",
      networkUnavailableDescription:
        "The knowledge network in this link does not exist or is not accessible to the current account. Select another network.",
      querySetting: {
        title: "Query settings",
        description: "Saved per knowledge network. Applies to every MCP client.",
        label: "Query sources directly",
        help: "When on, exact instance queries that agents run on this knowledge network over MCP (object instance, subgraph and logic property queries) read the data sources directly instead of the local index. Results are current, but queries may be slower and add load to the data sources. Full-text, vector and semantic search and metric queries still use the index, and actions are not affected.",
        readOnly: "You need edit permission on this knowledge network to change this.",
        enabled: "On: exact MCP instance queries now read the data sources directly",
        disabled: "Off: exact MCP instance queries now use the local index",
      },
    },
    packageLabel: "View npm package",
    copy: "Copy",
    copyFailed: "Copy failed. Please copy the code manually.",
    cli: {
      guideTitle: "Use OpenBKN from the CLI",
      guideDescription:
        "Use this for local terminals, CI/CD, and agents with shell access. OAuth account sessions are the default way to access platform capabilities without custom API protocol handling.",
      steps: {
        install: "Install @openbkn/bkn-sdk globally to get the openbkn command.",
        token: "Sign in with an OpenBKN account; the CLI stores and refreshes the OAuth session.",
        context:
          "Use bkn list to get a knowledge network ID, then call platform or context commands as needed.",
        skill:
          "After installing the OpenBKN Skill for an agent, use natural language to choose the corresponding command.",
      },
      title: "CLI examples",
      ariaLabel: "CLI examples",
      successMessage: "CLI example copied",
      examples: {
        setup: {
          label: "Install and authenticate",
          title: "Install OpenBKN CLI and sign in with an account",
          code: `npm install -g @openbkn/bkn-sdk

export BKN_BASE_URL="{{platformOrigin}}"
# Scenario 1: Local terminal sign-in in a browser
openbkn auth login "$BKN_BASE_URL"

# Scenario 2: Headless non-interactive account/password sign-in (choose one)
# openbkn auth login "$BKN_BASE_URL" -u "<account>" -p "<password>"

# Verify the session and list accessible knowledge networks
openbkn auth status
openbkn bkn list --limit 10`,
        },
        context: {
          label: "Knowledge network query",
          title: "Common scenarios: search models, query instances, and discover tools",
          code: `# Scenario 1: Search knowledge models
openbkn context search-schema <kn-id> "Find order-related objects and relations"

# Scenario 2: Query object instances
openbkn context query-object-instance <kn-id> --args '{
  "ot_id": "order",
  "limit": 20
}'

# Scenario 3: Discover available tools
openbkn context tools <kn-id>`,
        },
        "agent-skill": {
          label: "Agent skill",
          title: "Install OpenBKN skill for agents with terminal access",
          code: `npm install -g @openbkn/bkn-sdk
npx skills add openbkn-ai/bkn-sdk@openbkn -g -y

export BKN_BASE_URL="{{platformOrigin}}"
# Sign in once, then reuse the stored OAuth session.
openbkn auth login "$BKN_BASE_URL"
openbkn help all`,
        },
      },
    },
    // The knowledge network picker shared by the SDK tab and tool debugging.
    networkPicker: {
      searchPlaceholder: "Search knowledge networks by name",
      loading: "Loading knowledge networks…",
      loadFailed: "Could not load knowledge networks.",
      retry: "Retry",
      noNetworks: "No knowledge networks yet.",
      noMatch: "No matching knowledge networks.",
    },
    // The SDK tab only links on: SDK examples are generated per network, on its App development page.
    sdk: {
      guideTitle: "Build apps on a knowledge network",
      guideDescription:
        "SDK examples are generated from each knowledge network's actual structure, on its App development page: querying objects, running Cypher, semantic search and more, each in Python, TypeScript and REST.",
      steps: {
        pick: "Pick a knowledge network on the right and open its App development page.",
        start:
          "On its App development page, get a token, install the SDK and generate the network's ontology SDK.",
        examples:
          "Copy the example for each capability, or download the full Q&A web app example. The whole page also exports as Markdown for a developer or a coding agent.",
      },
      eyebrow: "Python / TypeScript / REST",
      open: "Open app development",
      title: "Choose a knowledge network",
    },
  },
} as const;
