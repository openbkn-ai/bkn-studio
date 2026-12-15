/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/**
 * 付费能力名。**必须走常量,不许写字面量。**
 *
 * 打错一个字的后果是静默的:`useCapability("rbac_bassic")` 不会报错,只会永远返回
 * not-installed,于是那个入口在所有部署上都不显示,而且没有任何地方会红。常量至少
 * 让它变成一个编译错误。
 *
 * 名字与后端各插座的 Capability 常量一一对应(`adminwrite.Capability` 等)。权威
 * 字典在 license-server `docs/design/license-service.md` §1.5;这里只是镜像,新增
 * 能力先改那边。
 *
 * 注意它们**不是**证书里的 feature key——虽然拼写相同。授权按档位判,这些字符串
 * 只是"哪个能力"的标识,不参与任何授权判定。
 */
export const CAPABILITIES = {
  /** Action execution governance; Enterprise and higher, implemented by governance. */
  ACTION_GOVERNANCE: "action_governance",
  PERMISSION_MATRIX: "permission_matrix",
  /** Third-party SSO; Enterprise and higher. */
  SSO: "sso",
  /** 自定义角色/部门/权限的写入面。专业档起。 */
  RBAC_BASIC: "rbac_basic",
  /** 对象细粒度授权、显式 allow / deny 与来源级撤销。专业档起。 */
  PERM_FINE_GRAINED: "perm_fine_grained",
  /** 企业对象规则兼容层与属性级权限。企业档起。 */
  PERM_OBJECT_LEVEL: "perm_object_level",
  /**
   * 业务溯源:证据链、数据溯源、业务语义图、Resolver、交互式追溯与导出。企业档起。
   *
   * 由 bkn-trace 实现(走临时分叉 `bkn-foundry-ee`),**不在 bkn-safe 的装配表里**——
   * 所以 `/api/safe/v1/capabilities` 永远不会报它。别拿它去门控导航:那会把这个页面
   * 永久隐藏(ee-design.md §6「A 答不了 B」)。它今天只用于版本页的在售清单。
   */
  BUSINESS_PROVENANCE: "business_provenance",
  /** 认证/高级数据源连接器（专业版 SQL Server、Oracle；企业版另含 SAP HANA）。由 Vega 实现。 */
  CONNECTOR_CERTIFIED: "connector_certified",
  /** Vega 衍生逻辑视图。专业档起，由 EE Vega 实现。 */
  VEGA_LOGICAL_VIEW: "vega_logic_view",
  /**
   * 图探索:实例级图探索页与独立看图页。专业档起。
   *
   * 代码不在本仓——它在企业版前端镜像里,经 `@/app/extensions/installed` 注册进来;社区
   * 构建没有这个页面。bkn-safe-ee 把它登记进装配表,所以 `/api/safe/v1/capabilities`
   * 报得出它,入口照常按 `capabilityState()` 判。
   */
  GRAPH_EXPLORER: "graph_explorer",
  /** Eval 质量评测。专业档起；页面由社区 Studio 提供，执行服务由企业版提供。 */
  EVAL: "eval",
  /** 对象指标的定义、版本、发布、绑定、查询与试算。专业档起。 */
  OBJECT_METRICS: "object_metrics",
  /**
   * 业务知识:知识网络的业务规则(第二步起含术语表),经 Context Loader 交给 Agent。专业档起。
   *
   * 页面在企业版前端镜像里,经扩展注册到工作区侧栏的「业务知识」分组;bkn-safe-ee 登记装配表。
   * 社区构建保留入口与许可提示页。登记表里目前是 planned,发布时再进能力目录(capability-catalog)。
   */
  BUSINESS_KNOWLEDGE: "business_knowledge",
  /**
   * 知识库:接入文件来源,管理内容版本,解析、切片与原文定位。专业档起。
   *
   * 与图探索同一种做法:页面代码在企业版前端镜像里,经 `@/app/extensions/installed` 注册;
   * bkn-safe-ee 登记装配表,入口按 `capabilityState()` 判。社区构建保留专业版入口及许可提示页,实际知识库页面仍由扩展提供。登记表里目前是 planned,发布时再进能力目录(capability-catalog)。
   *
   * BKN 项目里的知识库扩展(概念模型抽取、实体识别与链接、属性关系事件抽取、知识融合)也按它门控,
   * 不另设 key(bkn-foundry#2522):同为专业档,扩展本就依赖知识库。三态见 `bkn-project-kb-mode.ts`。
   */
  KNOWLEDGE_BASE: "knowledge_base",
  /**
   * 应用工坊(Workshop):在知识网络上搭建业务应用。企业档起(2026-11-19)。
   *
   * 与图探索同一种做法:页面代码在企业版前端镜像里,经 `@/app/extensions/installed` 注册;
   * bkn-safe-ee 登记装配表,`/api/safe/v1/capabilities` 报得出它,入口按 `capabilityState()` 判。
   */
  WORKSHOP: "workshop",
  /**
   * 项目管理(BKN 项目):以项目组织知识网络的需求、本体建模与发布。专业档起。
   *
   * 与应用工坊同一种做法:页面和服务都在企业版镜像里,bkn-safe-ee 登记装配表,
   * 社区构建只保留侧栏入口和带遮罩的许可提示页。
   */
  BKN_PROJECT: "bkn_project",
  /**
   * 知识网络版本管理:完整版本历史、按历史版本查询、废止 / 恢复 / 清理。企业档起。
   *
   * 完整历史的限制与草稿和发布入口分开。
   */
  VERSION_MGMT: "version_mgmt",
  /** 知识网络草稿与运行版本管理。专业档起。 */
  KN_DRAFT_VERSIONS: "kn_draft_versions",
  /** 知识网络行动建模与行动类页面。专业档起。 */
  KN_ACTION_MODELING: "kn_action_modeling",
  /** 知识网络事件类与事件记录。Studio 按证书档位开放。 */
  KN_EVENTS: "kn_events",
  /** 函数、API、MCP 与 Skill 的知识网络挂载页面。专业档起。 */
  KN_TOOL_MOUNTS: "kn_tool_mounts",
  /** 执行工厂及其实验室的页面。专业档起。 */
  EXECUTION_FACTORY: "execution_factory",
} as const;

export type CapabilityKey = (typeof CAPABILITIES)[keyof typeof CAPABILITIES];
