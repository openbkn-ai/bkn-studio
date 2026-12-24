/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

export const homeZhCN = {
  home: {
    description: "OpenBKN 首页",
    engineering: {
      install: {
        copied: "安装命令已复制",
        copyCommand: "复制命令",
        copyFailed: "复制失败，请手动复制命令",
        description: "按项目需要安装对应 Skill。安装完成后，重启 Agent 会话即可使用。",
        title: "获取 OpenBKN Skills",
        trigger: "获取 Skills",
      },
      labels: {
        output: "主要产物",
        scenario: "适用场景",
      },
      skillNameSeparator: "：",
      skills: {
        creator: {
          output: "可运行的知识网络、数据绑定与校验结果、交付报告。",
          scenario:
            "已确认需求或建模方案，需要创建、更新、绑定数据、校验、测试、发布或根据反馈持续改进。",
          title: "业务知识网络构建&验证 Skill",
        },
        ontologyBuilder: {
          output: "业务可评审的本体建模方案，明确对象、关系等业务语义的设计。",
          scenario: "已有 PRD、流程说明或业务材料，需要在正式创建前确认知识网络如何表达业务语义。",
          title: "业务知识网络设计 Skill",
        },
        requirement: {
          output: "场景中心 PRD、验收用例和 BKN Creator 交接摘要。",
          scenario:
            "访谈纪要、PRD、流程说明或初步想法尚未整理，需要先明确业务目标、范围、规则和验收标准。",
          title: "需求澄清 Skill",
        },
      },
    },
    greeting: {
      afternoon: "下午好，{{name}}",
      afternoonAnonymous: "下午好",
      evening: "晚上好，{{name}}",
      eveningAnonymous: "晚上好",
      morning: "早上好，{{name}}",
      morningAnonymous: "早上好",
    },
    introduction:
      "欢迎使用 OpenBKN。面向各类企业智能体，OpenBKN 以本体驱动构建业务知识网络，统一组织企业的数据、逻辑、行动与风险，让智能体的创造性与企业业务的确定性相结合，支撑准确、安全、可靠的分析、执行与决策。",
    aboutOpenBkn: {
      title: "了解 OpenBKN",
      description: "了解 OpenBKN 定位、开源协议及生态",
      website: "访问官网 ↗",
      github: "GitHub 点 Star",
    },
    pathLabel: "构建路径",
    paths: {
      engineering: {
        description:
          "从业务材料出发，使用 AI Skills 完成需求澄清、设计和构建验证，形成可持续迭代的业务知识网络。",
        heading: "AI Skills 辅助构建业务知识网络",
        title: "AI Skills 构建",
      },
      platform: {
        description:
          "从平台环境与业务数据出发，依次完成环境准备、数据准备和知识网络建模；再验证业务效果并开放调用，形成可用、可持续演进的业务知识网络。",
        heading: "手动构建知识网络",
        title: "手动构建",
      },
      sample: {
        description: "选择官方样例，将数据和知识网络安装到当前环境后开始体验。",
        heading: "安装官方样例",
        title: "一键体验",
      },
    },
    sample: {
      uninstallProgress: "正在卸载：{{stage}}",
      uninstall: "卸载样例",
      retryUninstall: "继续清理",
      continueCleanupTitle: "继续清理 {{name}} {{version}} 的样例资源",
      historicalConflict:
        "数据库 {{database}} 属于此样例的历史安装（版本 {{version}}）。点击“继续清理”可确认是否删除历史数据。",
      historicalCleanupTitle: "确认删除「{{name}}」的历史样例数据？",
      historicalCleanupWarning:
        "请先确认没有其他安装实例依赖此库。将永久删除历史版本 {{version}} 的数据库 {{database}}、对应的临时库和专属数据库账号。所有新增或修改的业务数据都将丢失，无法恢复。离线包将保留。",
      cleanupFailed: "清理失败安装",
      cleanupFailedTitle: "清理 {{name}} {{version}} 的失败安装",
      cleanupFailedWarning:
        "将删除这次失败安装已创建的样例资源和数据，包括其中的用户修改。只清理确认属于该样例的资源；归属不明或冲突时停止。原失败记录将保留；清理成功后可以重新安装已导入的离线包。清理未完成时可继续清理。",
      uninstallTitle: "卸载 {{name}} {{version}}",
      uninstallWarning:
        "卸载将永久删除该样例的数据、知识网络和发布的能力，包括其中的用户修改。历史安装记录将保留。只清理属于该样例的资源；完成后可重新安装新版本。",
      uninstallStages: {
        knowledge: "删除知识网络",
        capabilities: "删除发布的能力",
        discover: "删除数据源",
        database: "删除样例库和存储",
        verify: "验证清理结果",
      },

      actions: {
        collapse: "收起",
        expand: "展开",
        openBusinessSystem: "打开业务系统",
        failureDetails: "查看失败详情",
        refreshProgress: "重新查询状态",
        cancel: "取消",
        install: "安装",
        open: "打开知识网络",
        progress: "查看进度",
        retry: "重试",
        start: "开始安装",
      },
      adminHint: "需要管理员",
      confirm: {
        changed: "样例版本已变化，请重新点击安装查看确认信息。",
        body: "将在当前环境创建该样例的数据资源和知识网络，并完成安装验证。",
        catalog: "Catalog 名称 {{catalog}}",
        irreversible: "安装成功后可打开知识网络。暂不支持自动升级和卸载。",
        namespace: "样例库命名空间 {{namespace}}",
        network: "知识网络 {{network}}",
        title: "安装「{{name}}」{{version}}",
      },
      conflictHint: "请核对冲突资源的归属和配置，解决冲突后再重试。",
      empty: "当前没有可安装的样例",
      refreshSource: "刷新样例",
      downloadOffline: "下载离线包",
      downloadFailed: "样例下载失败，请",
      downloadFailedAfterLink: "后导入。",
      catalogNotPublished: "官方版本目录尚未发布，现有内置样例仍可使用。",
      lastRefresh: "最后成功刷新：{{time}}",
      latestVersion: "最新发布 {{version}}",
      selectVersion: "查看版本",
      publishedAt: "发布于 {{time}}",
      refreshStatus: {
        rate_limited: "刚刚已尝试刷新，请稍后再试。",
        updated: "样例目录已更新",
        unchanged: "暂无目录更新",
        failed: "刷新官方目录失败，请重试或者",
        not_refreshed: "尚未扫描官方版本目录",
      },
      notesTitle: "版本说明 · {{version}}",
      notesLoading: "正在读取版本说明",
      notesFailed: "暂时无法读取该版本说明，请重新加载后再安装。",
      notesLocale: "说明语言：{{locale}}",
      historyTitle: "安装记录",
      historyMore: "更多",
      historyDialogTitle: "{{name}} · 安装与卸载记录",
      historyLoading: "正在读取安装记录",
      historyFailed: "暂时无法读取安装记录",
      historyPartial: "部分早期安装记录缺失，无法还原完整历史。",
      errors: {
        uninstall_interrupted: "卸载被中断，请继续清理后再安装。",
        uninstall_failed: "卸载未完成，请继续卸载。",
        ownership_receipt_missing: "旧安装记录缺少资源归属清单，无法自动卸载。",
        already_installed: "该样例已经安装",
        runtime_upgrade_required: "当前安装服务尚不支持此版本，可先查看版本说明。",
        release_withdrawn: "此版本已撤回，不可新安装。",
        already_installing: "该样例正在安装，请查看现有任务进度。",
        version_changed: "样例版本或清单已变化，请重新加载并确认。重试必须使用原版本制品。",
        database_not_ready: "样例库没有通过就绪检查",
        discover_incomplete: "数据资源没有扫全",
        forbidden: "需要管理员安装",
        image_unavailable: "样例数据库镜像暂时拉不下来",
        install_failed: "安装没有完成，现场已保留",
        install_interrupted: "安装因服务重启而中断，已完成的步骤和资源已保留，可重试原任务。",
        ownership_conflict: "同名知识网络已存在，而且不是这次安装创建的。已有网络不会被改动。",
        database_conflict: "样例数据库的归属或连接信息与本次安装不匹配，无法继续使用该库。",
        service_conflict: "业务服务的配置或归属与本次安装不匹配，请检查服务和数据库连接配置。",
        resource_conflict: "无法确认样例资源归属，已停止操作。请联系管理员核对资源。",
        database_busy: "样例数据库仍有连接或正在清理，请确认其他服务已停止使用后再重试。",
        service_not_ready: "业务服务未就绪，请检查服务部署、镜像和数据库连接。",
        sample_data_unavailable: "样例数据没有准备完成",
        source_rejected: "样例来源不是官方仓库或版本不一致",
        storage_class_missing: "集群还没有可用的默认存储",
        status_unknown: "请求连接中断，安装结果尚未确认。请重新加载目录并查询状态后再操作。",
        use_retry: "请从失败的安装继续，不要重新添加",
        verify_failed: "安装验证未通过，已创建的资源已保留",
      },
      installedMeta: "安装于 {{time}} · 版本 {{version}}。",
      installedVersion: "已安装 {{version}}",
      versionUnknown: "版本未记录",
      llmNote: "提问前如果还没有配置大模型，先到手动构建里完成配置；这不影响本次安装结果。",
      loadFailed: "暂时无法读取样例目录",
      cachedCatalog: "当前保留上次读取的目录，信息可能尚未更新。",
      progressUnavailable: "暂时无法获取安装状态。保留最后已知状态，这不表示安装失败。",
      loading: "正在读取样例目录",
      reload: "重新加载",
      importPackage: "导入离线包",
      importing: "正在导入…",
      importDatabaseIncompatible:
        "此电商离线包使用的数据库与当前版本不兼容，请导入使用 ecommerce_ops_cn 的新版样例包。",
      importPackageConflict: "已导入同一样例的另一份离线包。请先移除旧包，再导入新包。",
      importFailed: "离线样例包导入失败，请检查包版本、摘要和平台兼容性。",
      offlineImported: "已导入离线包",
      installProgress: "安装进度：{{stage}}",
      offlinePackagesTitle: "已导入离线包",
      removeOffline: "删除离线包",
      offlineDeleting: "删除中…",
      offlineDeleteFailed: "离线包删除失败，请稍后重试。",
      languageFilter: "样例语言",
      languageAll: "全部",
      languageChinese: "中文",
      languageEnglish: "英文",
      noLanguageMatches: "当前语言下没有样例，可切换到“全部”查看。",
      viewSample: "查看样例",
      hiddenOfflinePackages: "另有 {{count}} 个离线包被语言筛选隐藏。",
      showAllLanguages: "显示全部离线包",
      sourceLabel: "来源",
      sourceName: "openbkn-ai/bkn-samples",
      stages: {
        capabilities: "发布能力",
        database: "准备样例库",
        discover: "扫描数据资源",
        knowledge: "导入并绑定知识网络",
        verify: "验证安装",
      },
      stageState: {
        failed: "失败",
        pending: "未开始",
        running: "进行中",
        succeeded: "已完成",
      },
      status: {
        uninstalling: "卸载中",
        uninstall_failed: "卸载未完成",
        uninstalled: "已卸载",
        conflict: "资源冲突",
        failed: "安装失败",
        installed: "已安装",
        installing: "安装中",
        not_installed: "未安装",
        unavailable: "不可安装",
      },
      tables_one: "{{count}} 张表",
      tables_other: "{{count}} 张表",
      unavailableBanner: "样例清单与镜像版本不一致，或来源不是官方仓库。当前没有可安装的样例。",
      versionLabel: "版本 {{version}}",
    },
    platform: {
      configuration: "配置内容",
      configurationLabel: "配置内容：",
      details: "查看配置说明",
      impact: "未配置影响",
      impactLabel: "未配置影响：",
      noPermission: "当前账号没有该操作权限，请联系管理员。",
      optional: "可选",
      required: "本阶段操作",
      role: "作用",
      roleLabel: "作用：",
      stages: {
        data: {
          detail:
            "将业务数据接入平台并同步到数据目录；再按资源用途补全业务语义、构建检索索引，沉淀为可建模、可查询的数据资产。",
          required: {
            connection: {
              description:
                "配置数据源类型、地址、认证信息和库范围，并通过连接测试确认平台可访问目标业务数据。",
              impact:
                "平台无法读取目标业务数据，后续探查、语义理解、索引构建和基于资源的知识网络建模均无法开展。",
              outcome: "平台获得稳定的数据访问通道，可继续发现并准备业务资源。",
              summary: "建立平台访问业务数据的连接并完成连通性验证。",
              title: "配置数据连接",
            },
            discovery: {
              description:
                "为数据连接立即执行或创建定时探查计划，将库、表、视图及字段结构同步到数据目录，并持续发现新增或失效资源。",
              impact:
                "数据目录中没有可用的资源和字段结构，后续无法选择资源进行语义理解、索引构建或对象类建模。",
              outcome: "平台获得可用的业务数据资源及其最新结构，为后续建模提供可选资源。",
              summary: "将业务数据的资源和字段结构同步到数据目录。",
              title: "执行数据探查",
            },
            indexBuild: {
              description:
                "针对需要全文检索、向量检索或知识问答的资源，在数据目录中配置并执行索引构建任务。",
              impact:
                "不影响资源浏览和基础建模；但该资源不能提供依赖索引的全文检索、向量检索和知识问答能力。",
              outcome: "数据资源具备面向检索和问答的索引能力，可被相关检索链路使用。",
              summary: "按需为检索和问答资源构建索引。",
              title: "构建索引任务",
            },
            semanticUnderstanding: {
              description:
                "在数据目录中选择资源执行语义理解，并审核系统为资源和字段生成的业务名称、说明及语义建议。",
              impact:
                "不影响直接使用资源建模；但资源仍以原始库表和字段呈现，理解数据含义与建立业务模型需要更多人工判断。",
              outcome: "资源和字段获得可读、可审核的业务语义，降低后续建模和使用成本。",
              summary: "按需生成并审核资源与字段的业务语义。",
              title: "执行数据语义理解",
            },
          },
          summary: "准备业务数据资源",
          title: "数据准备",
        },
        environment: {
          detail:
            "先确定参与人员可访问的模块和操作范围，再设置系统默认的大模型与检索模型，为问答、语义理解和检索能力提供基础。",
          required: {
            largeModel: {
              description:
                "在模型管理中接入可用的大语言模型（LLM），测试可用性后设置为系统默认模型。",
              impact:
                "ContextLoader 无法自动获得用于理解问题、组织上下文和生成回答的默认模型，智能问答及相关模型能力不可用。",
              outcome: "ContextLoader 可自动使用默认 LLM 理解业务问题、组织上下文并生成回答。",
              summary: "设置系统默认 LLM，支撑问题理解和回答生成。",
              title: "配置大模型",
            },
            permission: {
              description:
                "在系统管理中为参与成员配置用户、角色及资源操作权限，明确谁可以管理数据、模型、知识网络和执行工具。",
              impact:
                "成员无法按职责进入所需模块或执行必要操作，团队只能共享高权限账号，协作和审计风险增加。",
              outcome: "成员可按职责协作完成数据治理、建模、验证和运维，权限边界清晰可审计。",
              summary: "配置用户、角色和操作权限，建立可审计的协作边界。",
              title: "配置用户与权限",
            },
            smallModel: {
              description:
                "在模型管理中分别接入并设置 embedding 与 reranker 的系统默认模型，必要时先完成连通性测试。",
              impact:
                "未配置 embedding 时，资源无法向量化，语义召回不可用；未配置 reranker 时，召回结果无法按相关性重排序。",
              outcome:
                "embedding 将内容和查询转为向量以支持语义召回；reranker 对召回结果进行相关性重排序。",
              summary: "设置默认检索模型，支撑语义召回和结果排序。",
              title: "配置小模型",
            },
          },
          summary: "准备用户权限与模型能力",
          title: "环境准备",
        },
        model: {
          detail:
            "先创建承载业务范围的知识网络。对象类将数据资源字段组织为业务对象，关系类描述对象之间的关联，逻辑属性用 Cypher 基于对象和关系计算派生值；概念分组按主题归类对象类，并可在检索时限定召回范围。",
          detailWithDynamicModel:
            "先创建承载业务范围的知识网络。对象类将数据资源字段组织为业务对象，关系类描述对象之间的关联，逻辑属性用 Cypher 基于对象和关系计算派生值，行动类定义可触发的业务操作，对象指标固化统一的业务度量口径；概念分组按主题归类对象类，并可在检索时限定召回范围，执行工具为行动类提供实际调用能力。",
          required: {
            actionType: {
              description:
                "选择绑定对象类，定义触发条件和影响声明，绑定执行工具，并将工具参数映射为对象属性、固定值或运行时输入。",
              impact: "知识网络只能查询和分析信息，无法把业务意图落实为实际业务操作。",
              outcome: "可将业务意图转化为带对象上下文、可校验并可执行的行动能力。",
              summary: "定义业务操作及其对象上下文和执行映射。",
              title: "配置行动类",
            },
            conceptGroup: {
              description:
                "按业务主题归类对象类；在智能问答和知识检索时可选择概念分组，将概念召回限定在对应的业务范围内。",
              impact:
                "不影响对象和关系的基础能力；但检索会在完整知识网络中召回，主题聚焦较弱，大型网络中更容易引入无关概念。",
              outcome: "可按业务主题组织对象类，并在检索时缩小召回范围，提高结果的相关性。",
              summary: "按业务主题组织对象类，并限定知识召回范围。",
              title: "配置概念分组",
            },
            metric: {
              description:
                "基于已配置的对象类，选择统计属性和聚合方式，并配置单位、过滤条件、分组与时间维度；按需设置分析维度，支持趋势、同比、占比和下钻分析。",
              impact:
                "无法以统一口径进行对象指标查询和分析，智能问答或业务分析只能基于原始属性理解数据，难以稳定复用业务度量结果。",
              outcome:
                "可在对象指标数据查询中按时间、维度和条件进行分析，并复用同一对象指标定义获得一致结果。",
              summary: "固化统一、可解释、可复用的业务度量口径。",
              title: "配置对象指标",
            },
            network: {
              description: "创建或选择一个承载业务范围的知识网络。",
              impact: "业务对象、问答配置和调用能力没有统一的业务边界，无法形成可管理的交付单元。",
              outcome: "业务模型、问答与对外调用可在同一知识网络内管理。",
              summary: "创建承载业务模型与能力的知识网络。",
              title: "配置知识网络",
            },
            objectType: {
              description:
                "选择已接入的数据资源，定义业务对象的数据属性、主键和标题键，并映射到资源字段；按需添加用 Cypher 计算的逻辑属性。",
              impact:
                "原始数据无法组织为稳定的业务对象，关系、逻辑属性以及面向对象的查询都缺少可靠的属性基础。",
              outcome:
                "形成可理解、可查询、可复用的业务对象语义，为关系、逻辑属性和查询提供对象与属性基础。",
              summary: "定义业务对象、属性及其数据映射。",
              title: "配置对象类",
            },
            relationType: {
              description:
                "选择起点和终点对象类，定义二者的业务关系，并通过对象属性直连或数据资源字段映射建立关联规则。",
              impact:
                "对象之间的关联无法被统一表达，跨对象查询、关系子图和基于关系的业务理解会受到限制。",
              outcome: "可沿已定义的关系关联对象数据，支持跨对象查询、关系分析和图谱浏览。",
              summary: "定义业务对象之间的关联语义与映射规则。",
              title: "配置关系类",
            },
          },
          summary: "组织业务语义并配置可调用能力",
          title: "知识网络建模",
        },
        validate: {
          detail:
            "知识网络构建后，按交付场景选择验证业务回答、MCP 工具调用和调用依据；需要接入外部智能体时，再配置平台级调用方式。",
          required: {
            chat: {
              description:
                "在目标知识网络中提出真实业务问题，检查回答是否命中业务语义、使用了正确的知识和数据，并满足预期。",
              impact: "无法从业务使用者视角验证答案质量，交付前难以及时发现知识覆盖或回答偏差。",
              outcome: "确认知识网络可回答目标业务问题，并据此补充或调整知识网络配置。",
              title: "智能问答",
            },
            integration: {
              description:
                "把 WorkBuddy、Claude Code、Cursor 等外部智能体接入平台的 MCP 服务：配置里只填地址，首次连接时在浏览器登录一次，之后自动续期；脚本和服务也可以用 API Key、CLI 或 SDK 接入。",
              impact: "外部智能体平台无法接入 OpenBKN，已构建的知识网络不能在目标智能体中使用。",
              outcome: "外部智能体可按配置方式发现并调用 OpenBKN 平台能力。",
              title: "对接智能体平台",
            },
            mcpDebug: {
              description:
                "在 MCP 调试中选择工具、填写请求参数并运行，验证平台 MCP 服务是否可发现，以及工具调用是否返回当前知识网络的预期结果。",
              impact:
                "无法在接入外部智能体前确认 MCP 协议、工具参数和返回结果是否正确，问题会延后暴露。",
              outcome: "确认 MCP 服务和工具调用链路可用，并获得可用于外部接入的请求示例。",
              title: "MCP 服务调试",
            },
            traceAnalysis: {
              description:
                "对已发生的业务问答或工具调用，查看请求、知识与数据证据、执行轨迹和结果，定位异常或解释结果来源。",
              impact:
                "结果异常、回答偏差或调用失败时，难以定位是请求、知识、数据还是执行环节的问题。",
              outcome: "可追溯业务结果的完整依据和执行路径，为问题排查与交付验收提供证据。",
              title: "业务溯源分析",
            },
          },
          summary: "验证效果并开放调用",
          title: "验证与交付",
        },
      },
    },
    tagline: "首页",
    title: "首页",
  },
} as const;
