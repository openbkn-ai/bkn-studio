/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

export const homeEnUS = {
  home: {
    description: "OpenBKN home",
    engineering: {
      install: {
        copied: "Install command copied",
        copyCommand: "Copy command",
        copyFailed: "Copy failed. Please copy the command manually.",
        description:
          "Install the skills needed for your project. Restart the agent session after installation.",
        title: "Get OpenBKN skills",
        trigger: "Get skills",
      },
      labels: {
        output: "Primary output",
        scenario: "Use when",
      },
      skillNameSeparator: ":",
      skills: {
        creator: {
          output:
            "A runnable knowledge network, data bindings and validation results, and a delivery report.",
          scenario:
            "Requirements or the modeling scheme are ready and you need to create, update, bind data, validate, test, publish, or improve from feedback.",
          title: "Business knowledge network construction and validation skill",
        },
        ontologyBuilder: {
          output:
            "A business-reviewable ontology design that defines objects, relations, and other business semantics.",
          scenario:
            "You have a PRD, process description, or business materials and need to agree how the knowledge network represents business semantics before creation.",
          title: "Business knowledge network design skill",
        },
        requirement: {
          output: "A scenario-centered PRD, acceptance cases, and a BKN Creator handoff summary.",
          scenario:
            "Interview notes, a PRD, process documents, or early ideas need to be organized into business goals, scope, rules, and acceptance criteria.",
          title: "Requirement clarification skill",
        },
      },
    },
    greeting: {
      afternoon: "Good afternoon, {{name}}",
      afternoonAnonymous: "Good afternoon",
      evening: "Good evening, {{name}}",
      eveningAnonymous: "Good evening",
      morning: "Good morning, {{name}}",
      morningAnonymous: "Good morning",
    },
    introduction:
      "Welcome to OpenBKN. For all types of enterprise agents, OpenBKN builds business knowledge networks driven by ontology, uniformly organizing the enterprise's data, logic, actions and risks, combining the creativity of agents with the certainty of enterprise business, and supporting accurate, secure and reliable analysis, execution and decision-making.",
    aboutOpenBkn: {
      title: "Learn about OpenBKN",
      description: "Learn about OpenBKN's positioning, open-source licensing, and ecosystem",
      website: "Visit website ↗",
      github: "Star on GitHub",
    },
    pathLabel: "Build path",
    paths: {
      engineering: {
        description:
          "Start from business materials and use AI skills for requirement clarification, design, construction, and validation to build an iteratively improvable business knowledge network.",
        heading: "Build a business knowledge network with AI skills",
        title: "AI skills build",
      },
      platform: {
        description:
          "Start with the platform environment and business data. Prepare the environment and data, then model the knowledge network; validate business outcomes and expose capabilities for invocation to create a usable, continuously evolving business knowledge network.",
        heading: "Build a knowledge network manually",
        title: "Manual build",
      },
      sample: {
        description:
          "Choose an official sample and install its data and knowledge network into this environment to get started.",
        heading: "Install an official sample",
        title: "One-click experience",
      },
    },
    sample: {
      uninstallProgress: "Uninstalling: {{stage}}",
      uninstall: "Uninstall sample",
      retryUninstall: "Continue cleanup",
      continueCleanupTitle: "Continue cleaning up resources for {{name}} {{version}}",
      historicalConflict:
        "Database {{database}} belongs to an earlier installation of this sample (version {{version}}). Continue cleanup to review deletion.",
      historicalCleanupTitle: "Delete historical sample data for {{name}}?",
      historicalCleanupWarning:
        "Check that no other installation uses this database. Cleanup will permanently delete database {{database}} from version {{version}}, its staging database and dedicated account. All added or edited records will be lost. This cannot be undone. The offline package will be kept.",
      cleanupFailed: "Clean up failed installation",
      cleanupFailedTitle: "Clean up the failed installation of {{name}} {{version}}",
      cleanupFailedWarning:
        "This deletes sample resources and data created by the failed installation, including user changes. Only resources confirmed to belong to this sample are removed; cleanup stops if ownership is unclear or conflicting. The original failure remains in history. After cleanup succeeds, you can install an imported offline package. If cleanup is incomplete, you can continue it.",
      uninstallTitle: "Uninstall {{name}} {{version}}",
      uninstallWarning:
        "Uninstall permanently removes this sample's data, knowledge network and published capabilities, including user changes. Installation history is retained. Only resources owned by this sample are removed. You can install a new version after cleanup completes.",
      uninstallStages: {
        knowledge: "Delete knowledge network",
        capabilities: "Delete published capabilities",
        discover: "Delete data source",
        database: "Delete sample database and storage",
        verify: "Verify cleanup",
      },

      actions: {
        collapse: "Collapse",
        expand: "Expand",
        openBusinessSystem: "Open business system",
        failureDetails: "View failure details",
        refreshProgress: "Refresh status",
        cancel: "Cancel",
        install: "Install",
        open: "Open knowledge network",
        progress: "View progress",
        retry: "Retry",
        start: "Start installation",
      },
      adminHint: "Administrator required",
      confirm: {
        changed: "The sample version has changed. Select Install again to review the confirmation.",
        body: "This creates the sample's data resources and knowledge network in this environment and verifies the installation.",
        catalog: "Catalog name {{catalog}}",
        irreversible:
          "After installation, you can open the knowledge network. Automatic upgrades and uninstall are not yet supported.",
        namespace: "Sample database namespace {{namespace}}",
        network: "Knowledge network {{network}}",
        title: "Install {{name}} {{version}}",
      },
      conflictHint: "Check resource ownership and configuration before retrying.",
      empty: "No samples are available to install",
      refreshSource: "Refresh samples",
      downloadOffline: "download an offline package",
      downloadFailed: "Sample download failed. Please ",
      downloadFailedAfterLink: " and import it.",
      catalogNotPublished:
        "The official version catalog is not published yet. Bundled samples remain available.",
      lastRefresh: "Last successful refresh: {{time}}",
      latestVersion: "Latest published {{version}}",
      selectVersion: "View version",
      publishedAt: "Published at {{time}}",
      refreshStatus: {
        rate_limited: "A refresh was attempted recently. Please try again shortly.",
        updated: "The sample catalog was updated",
        unchanged: "No catalog updates",
        failed: "Unable to refresh the official catalog. Retry or ",
        not_refreshed: "The official version catalog has not been scanned",
      },
      notesTitle: "Release notes · {{version}}",
      notesLoading: "Loading release notes",
      notesFailed: "Release notes could not be loaded. Reload them before installing.",
      notesLocale: "Notes language: {{locale}}",
      historyTitle: "Installation records",
      historyMore: "More",
      historyDialogTitle: "{{name}} · Installation and uninstall records",
      historyLoading: "Loading installation records",
      historyFailed: "Installation records could not be loaded",
      historyPartial:
        "Some earlier installation records are missing. Complete history cannot be reconstructed.",
      errors: {
        uninstall_interrupted:
          "Uninstall was interrupted. Continue cleanup before installing again.",
        uninstall_failed: "Uninstall incomplete. Resume cleanup.",
        ownership_receipt_missing:
          "The legacy installation has no ownership receipt; automatic uninstall is unavailable.",
        already_installed: "This sample is already installed",
        runtime_upgrade_required:
          "The current installer does not support this version yet. You can view its release notes.",
        release_withdrawn: "This version was withdrawn and cannot be installed.",
        already_installing: "This sample is being installed. Check the existing task's progress.",
        version_changed:
          "The sample version or manifest changed. Reload and confirm again. Retries require the original artifacts.",
        database_not_ready: "The sample database did not pass the readiness check",
        discover_incomplete: "Data resources were not fully discovered",
        forbidden: "An administrator is required to install",
        image_unavailable: "The sample database image cannot be pulled right now",
        install_failed: "Installation did not finish. Existing resources were kept.",
        database_conflict:
          "The sample database ownership or connection settings do not match this installation.",
        service_conflict:
          "Check business service ownership, configuration and database connection settings.",
        resource_conflict:
          "The operation stopped because resource ownership could not be verified. Contact an administrator.",
        database_busy:
          "The sample database has open connections or cleanup is pending. Check that other services have stopped using it before retrying.",
        service_not_ready:
          "The business service is not ready. Check its deployment, image and database connection.",
        ownership_conflict:
          "A knowledge network with the same name already exists and was not created by this installer. The existing network is left unchanged.",
        sample_data_unavailable: "The sample data is not ready",
        source_rejected:
          "The sample source is not the official repository, or the version does not match",
        storage_class_missing: "The cluster has no default storage class",
        status_unknown:
          "The connection was interrupted, so the installation result is unknown. Reload the catalog and check its status before taking another action.",
        use_retry: "Continue the failed installation instead of adding it again",
        verify_failed: "Installation validation failed. Created resources were kept.",
        install_interrupted:
          "Installation was interrupted by a service restart. Completed steps and resources were kept; retry the original task.",
      },
      installedMeta: "Installed at {{time}} · version {{version}}.",
      installedVersion: "Installed {{version}}",
      versionUnknown: "Version not recorded",
      llmNote:
        "If no large language model is configured, configure one under Manual build before asking questions. This does not affect the installation result.",
      loadFailed: "The sample catalog could not be loaded",
      cachedCatalog: "The last loaded catalog is shown. Its information may be out of date.",
      progressUnavailable:
        "The installation status could not be retrieved. The last known status is kept; this does not mean installation failed.",
      loading: "Loading the sample catalog",
      reload: "Reload",
      importPackage: "Import offline package",
      importing: "Importing…",
      importDatabaseIncompatible:
        "This ecommerce package targets an incompatible database. Import the updated package for ecommerce_ops_cn.",
      importPackageConflict:
        "Another package for this sample is already imported. Remove it before importing the new one.",
      importFailed:
        "The offline sample package could not be imported. Check its version, digest, and platform compatibility.",
      offlineImported: "Offline package imported",
      installProgress: "Installation progress: {{stage}}",
      offlinePackagesTitle: "Imported offline packages",
      removeOffline: "Remove package",
      offlineDeleting: "Removing…",
      offlineDeleteFailed: "The offline package could not be removed. Try again later.",
      languageFilter: "Sample language",
      languageAll: "All",
      languageChinese: "Chinese",
      languageEnglish: "English",
      noLanguageMatches: "No samples match this language. Select All to see every sample.",
      viewSample: "View sample",
      hiddenOfflinePackages: "{{count}} other offline packages are hidden by the language filter.",
      showAllLanguages: "Show all packages",
      sourceLabel: "Source",
      sourceName: "openbkn-ai/bkn-samples",
      stages: {
        capabilities: "Publish capabilities",
        database: "Prepare the sample database",
        discover: "Scan data resources",
        knowledge: "Import and bind the knowledge network",
        verify: "Verify installation",
      },
      stageState: {
        failed: "Failed",
        pending: "Not started",
        running: "In progress",
        succeeded: "Completed",
      },
      status: {
        uninstalling: "Uninstalling",
        uninstall_failed: "Uninstall incomplete",
        uninstalled: "Uninstalled",
        conflict: "Resource conflict",
        failed: "Install failed",
        installed: "Installed",
        installing: "Installing",
        not_installed: "Not installed",
        unavailable: "Unavailable",
      },
      tables_one: "{{count}} table",
      tables_other: "{{count}} tables",
      unavailableBanner:
        "The sample manifest does not match the image version, or the source is not the official repository. Nothing can be installed.",
      versionLabel: "Version {{version}}",
    },
    platform: {
      configuration: "Configuration",
      configurationLabel: "Configuration:",
      details: "View configuration details",
      impact: "If not configured",
      impactLabel: "If not configured:",
      noPermission:
        "Your account does not have permission for this action. Contact an administrator.",
      optional: "Optional",
      required: "Stage actions",
      role: "Purpose",
      roleLabel: "Purpose:",
      stages: {
        data: {
          detail:
            "Connect business data and synchronize it to the data directory. Then enrich business semantics and build retrieval indexes where needed, turning it into data assets that can be modeled and queried.",
          required: {
            connection: {
              description:
                "Configure the data source type, address, credentials, and database scope, then test the connection to confirm that the platform can access the target business data.",
              impact:
                "The platform cannot read target business data, so discovery, semantic understanding, index building, and resource-based knowledge network modeling cannot proceed.",
              outcome:
                "The platform has a reliable data access path and can continue discovering and preparing business resources.",
              summary: "Create a platform-to-data connection and verify connectivity.",
              title: "Configure a data connection",
            },
            discovery: {
              description:
                "Run discovery immediately or create a schedule for a data connection to synchronize databases, tables, views, and fields to the data directory, while continuing to discover added or stale resources.",
              impact:
                "The data directory has no available resources or field structures, so semantic understanding, index building, and object type modeling cannot select a resource.",
              outcome:
                "The platform has available business data resources and current structures to use in subsequent modeling.",
              summary: "Synchronize business resources and field structures to the data directory.",
              title: "Run data discovery",
            },
            indexBuild: {
              description:
                "For resources that need full-text retrieval, vector retrieval, or knowledge Q&A, configure and run an index build task in the data directory.",
              impact:
                "Resource browsing and basic modeling still work, but the resource cannot provide index-dependent full-text retrieval, vector retrieval, or knowledge Q&A.",
              outcome:
                "The data resource has indexes for retrieval and Q&A and can be used by the relevant retrieval paths.",
              summary: "Build indexes for retrieval and Q&A resources when needed.",
              title: "Build index tasks",
            },
            semanticUnderstanding: {
              description:
                "Select a resource in the data directory, run semantic understanding, and review the suggested business names, descriptions, and semantics for resources and fields.",
              impact:
                "Direct modeling still works, but resources remain raw databases, tables, and fields, requiring more manual effort to understand their business meaning and build the model.",
              outcome:
                "Resources and fields gain readable, reviewable business semantics that lower the cost of subsequent modeling and use.",
              summary:
                "Generate and review business semantics for resources and fields when needed.",
              title: "Run semantic understanding",
            },
          },
          summary: "Prepare business data resources",
          title: "Data preparation",
        },
        environment: {
          detail:
            "First establish the modules and operations that each participant can access, then set the default large and retrieval models needed for Q&A, semantic understanding, and retrieval.",
          required: {
            largeModel: {
              description:
                "Connect an available large language model (LLM) in model management, test it, and set it as the system default.",
              impact:
                "ContextLoader has no default model for understanding questions, organizing context, and generating answers, so intelligent Q&A and related model capabilities are unavailable.",
              outcome:
                "ContextLoader can automatically use the default LLM to understand business questions, organize context, and generate answers.",
              summary:
                "Set the system default LLM for question understanding and answer generation.",
              title: "Configure a large model",
            },
            permission: {
              description:
                "Use system management to configure users, roles, and resource operation permissions, defining who can manage data, models, knowledge networks, and execution tools.",
              impact:
                "Members cannot access the modules or operations needed for their role. Teams must share highly privileged accounts, increasing collaboration and audit risk.",
              outcome:
                "Members can collaboratively govern data, model, validate, and operate within clear, auditable permission boundaries.",
              summary:
                "Configure users, roles, and operation permissions for auditable collaboration.",
              title: "Configure users and permissions",
            },
            smallModel: {
              description:
                "Connect and set the system defaults for embedding and reranker models separately in model management, testing connectivity when needed.",
              impact:
                "Without embedding, resources cannot be vectorized and semantic recall is unavailable. Without reranker, recalled results cannot be reordered by relevance.",
              outcome:
                "Embedding turns content and queries into vectors for semantic recall; reranker reorders recalled results by relevance.",
              summary: "Set default retrieval models for semantic recall and result ranking.",
              title: "Configure small models",
            },
          },
          summary: "Prepare user access and model capabilities",
          title: "Prepare the environment",
        },
        model: {
          detail:
            "First create a knowledge network for the business scope. Object types turn resource fields into business objects, relation types describe the connections between objects, and logical attributes derive values with Cypher over objects and relations. Concept groups organize object types by theme and can limit the retrieval scope.",
          detailWithDynamicModel:
            "First create a knowledge network for the business scope. Object types turn resource fields into business objects, relation types describe the connections between objects, logical attributes derive values with Cypher over objects and relations, action types define triggerable business operations, and metrics establish consistent measurement definitions. Concept groups organize object types by theme and can limit the retrieval scope, while execution tools provide the actual invocation capability for action types.",
          required: {
            actionType: {
              description:
                "Select a bound object type, define trigger conditions and impact declarations, bind an execution tool, and map tool parameters from object properties, fixed values, or runtime input.",
              impact:
                "The knowledge network can query and analyze information only; it cannot turn business intent into actual business operations.",
              outcome:
                "Business intent becomes a validated, executable action with object context.",
              summary: "Define business operations with object context and execution mappings.",
              title: "Configure action types",
            },
            conceptGroup: {
              description:
                "Group object types by business theme. Intelligent Q&A and knowledge retrieval can select a concept group to limit concept recall to the corresponding business scope.",
              impact:
                "Object and relation capabilities still work, but retrieval searches the whole knowledge network with weaker topical focus, increasing the chance of irrelevant concepts in large networks.",
              outcome:
                "Object types can be organized by business theme, while retrieval narrows its recall to improve relevance.",
              summary: "Group object types by theme and limit knowledge recall scope.",
              title: "Configure concept groups",
            },
            metric: {
              description:
                "Based on a configured object type, select the measured property and aggregation, then configure units, filters, grouping, and time dimensions. Add analysis dimensions as needed for trend, year-over-year, proportion, and drill-down analysis.",
              impact:
                "Metric queries and analysis cannot use a consistent business definition. Q&A and analysis can only rely on raw properties, making business measurements difficult to reuse reliably.",
              outcome:
                "Analyze metrics by time, dimension, and condition in metric data queries, and reuse the same definition for consistent results.",
              summary: "Establish consistent, explainable, reusable business measurements.",
              title: "Configure metrics",
            },
            network: {
              description: "Create or select a knowledge network for the business scope.",
              impact:
                "Business objects, Q&A configuration, and invocation have no common business boundary and cannot become a manageable delivery unit.",
              outcome:
                "Models, Q&A, and external calls can be managed within one knowledge network.",
              summary: "Create a knowledge network that carries business models and capabilities.",
              title: "Configure a knowledge network",
            },
            objectType: {
              description:
                "Select an onboarded data resource, define the business object's data attributes, primary key, and display key, map them to resource fields, and optionally add logical attributes computed with Cypher.",
              impact:
                "Raw data cannot be organized into stable business objects, leaving relations, logical attributes, and object-based queries without a reliable attribute foundation.",
              outcome:
                "Creates understandable, queryable, reusable business object semantics that provide the object and attribute foundation for relations, logical attributes, and queries.",
              summary: "Define business objects, attributes, and data mappings.",
              title: "Configure object types",
            },
            relationType: {
              description:
                "Select source and target object types, define their business relationship, and establish association rules through direct object-property links or data-resource field mappings.",
              impact:
                "Connections between objects cannot be expressed consistently, limiting cross-object queries, relation subgraphs, and relationship-based understanding.",
              outcome:
                "Object data can be connected through defined relations, supporting cross-object queries, relation analysis, and graph browsing.",
              summary: "Define association semantics and mapping rules between business objects.",
              title: "Configure relation types",
            },
          },
          summary: "Organize business semantics and configure invocable capabilities",
          title: "Model the knowledge network",
        },
        validate: {
          detail:
            "After building the knowledge network, choose the checks needed for business answers, MCP tool calls, and invocation evidence. Configure platform-level access when an external agent needs to use OpenBKN.",
          required: {
            chat: {
              description:
                "Ask real business questions in the target knowledge network and check whether answers match the intended semantics, use the correct knowledge and data, and meet expectations.",
              impact:
                "Answer quality cannot be validated from a business-user perspective, so knowledge coverage gaps and answer deviations may be found too late.",
              outcome:
                "Confirm that the knowledge network answers the target business questions, then refine its configuration as needed.",
              title: "Intelligent Q&A",
            },
            integration: {
              description:
                "Connect agents such as WorkBuddy, Claude Code or Cursor to the platform's MCP service: put only its URL in the config, sign in once in the browser on first connect, and the agent renews its access on its own. Scripts and services can use an API key, the CLI or the SDK instead.",
              impact:
                "External agent platforms cannot connect to OpenBKN, leaving the built knowledge networks unavailable in the target agent.",
              outcome:
                "External agents can discover and invoke OpenBKN platform capabilities through the configured method.",
              title: "Connect an agent platform",
            },
            mcpDebug: {
              description:
                "Select an MCP tool, provide request parameters, and run it to verify that the platform MCP service is discoverable and returns the expected result for the current knowledge network.",
              impact:
                "MCP protocol, tool parameters, and results cannot be checked before external agent integration, so problems are discovered later.",
              outcome:
                "Confirm that the MCP service and tool invocation path work, with request examples ready for external integration.",
              title: "MCP service debugging",
            },
            traceAnalysis: {
              description:
                "For an executed business Q&A or tool call, inspect the request, knowledge and data evidence, execution trace, and result to explain the outcome or locate an issue.",
              impact:
                "When results are unexpected, answers are off target, or calls fail, it is difficult to identify whether the issue is in the request, knowledge, data, or execution.",
              outcome:
                "Trace the complete evidence and execution path behind a business result for troubleshooting and delivery acceptance.",
              title: "Business provenance analysis",
            },
          },
          summary: "Validate and expose capabilities",
          title: "Validate and deliver",
        },
      },
    },
    tagline: "Home",
    title: "Home",
  },
} as const;
