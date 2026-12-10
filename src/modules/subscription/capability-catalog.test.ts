/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import { CAPABILITIES } from "@/framework/entitlement/capabilities";
import {
  CAPABILITY_CATALOG,
  capabilitiesIntroducedBy,
  capabilityHigherTier,
  capabilityMinEdition,
} from "@/modules/subscription/capability-catalog";
import { resolveQuota } from "@/modules/subscription/subscription-plans";

describe("capability catalog", () => {
  // 登记表里 planned 的行(explorer 等)对客户不可见——写进版本对比页就是在卖
  // 还没有的东西。business_provenance 不在此列:产品决定按企业能力在售(2026-08-06),
  // 上游登记表转 active 之前,页面先按在售展示。
  it("planned 能力要么不收录,要么明确标「规划中」", () => {
    const listed = CAPABILITY_CATALOG.filter((entry) => !entry.planned).map((entry) => entry.key);

    for (const planned of [
      // 上游 e8fdf2f 退回 planned:EE 侧从未实现,页面不该在卖
      "audit",
      "branding",
      "ops_dashboard",
      "bigdata_connect",
      "multi_tenant",
      "offline_bundle",
    ]) {
      expect(listed).not.toContain(planned);
    }
  });

  // 2026-11-19:企业档运维看板按「规划中」摆出来,排在所有在售能力之后。规划中的行不标「新增」,
  // 也不报端点。
  it("规划中的能力只有运维看板,且排在最后", () => {
    const planned = CAPABILITY_CATALOG.filter((entry) => entry.planned);

    expect(planned.map((entry) => entry.key)).toEqual(["ops_dashboard"]);
    expect(planned[0]).toMatchObject({
      category: "operations",
      minEdition: "enterprise",
      reportedByEndpoint: false,
    });
    expect(planned[0]?.sinceVersion).toBeUndefined();

    const firstPlanned = CAPABILITY_CATALOG.findIndex((entry) => entry.planned);
    expect(CAPABILITY_CATALOG.slice(firstPlanned).every((entry) => entry.planned)).toBe(true);
  });

  it("key 不重复,档位分布符合产品能力划分", () => {
    const keys = CAPABILITY_CATALOG.map((entry) => entry.key);

    expect(new Set(keys).size).toBe(keys.length);
    expect(capabilitiesIntroducedBy("industry")).toEqual([]);
    expect(capabilityMinEdition(CAPABILITIES.SSO)).toBe("enterprise");
    expect(capabilitiesIntroducedBy("community")).toHaveLength(2);
    expect(capabilitiesIntroducedBy("professional")).toHaveLength(15);
    expect(capabilitiesIntroducedBy("enterprise")).toHaveLength(10);
    expect(
      CAPABILITY_CATALOG.find((entry) => entry.key === CAPABILITIES.ACTION_GOVERNANCE),
    ).toMatchObject({
      minEdition: "enterprise",
      reportedByEndpoint: false,
    });
    expect(CAPABILITY_CATALOG.find((entry) => entry.key === CAPABILITIES.EVAL)).toMatchObject({
      minEdition: "professional",
      reportedByEndpoint: false,
    });
  });

  /**
   * 标成「端点报得出」的必须恰好是后端真登记了的那几个:多标一条,页面就会对一个端点答
   * 不了的能力下「当前镜像不含」的错误结论(ee-design.md §6「A 答不了 B」);少标一条,
   * 本可以按实况判的能力白白退回只看档位。
   *
   * 与后端装配表对齐(2026-08-08 实测 VM 返回):`connector_certified` 由 vega 登记进来,
   * 加上 bkn-safe 自己的两个。`graph_explorer` 由 bkn-safe-ee 登记(实现在企业版前端镜像)。
   * `business_provenance` 上游仍是 planned,没有真实现。`business_knowledge` 由 bkn-safe-ee 登记
   * (实现在 bkn-backend-ee、Context Loader 企业版与企业版前端镜像)。
   */
  it("标为可实测的能力与后端装配表一致", () => {
    const served = CAPABILITY_CATALOG.filter((entry) => entry.reportedByEndpoint).map(
      (entry) => entry.key,
    );

    expect(served.sort()).toEqual([
      "analysis_canvas",
      "bkn_project",
      "business_knowledge",
      "connector_certified",
      "graph_explorer",
      "knowledge_base",
      "object_metrics",
      "perm_fine_grained",
      "perm_object_level",
      "rbac_basic",
      "sso",
      "workshop",
    ]);
  });

  // 常量表里的每个 key 都要在册,否则页面上少一行在售能力。
  // 例外只有登记表里仍是 planned、正在开发的能力:常量先有(入口按它门控),在售目录要等发布
  // 时才收,否则版本页就在卖还没有的东西。发布时把它加进目录,并从这里移出。
  it("覆盖 CAPABILITIES 里的每个 key", () => {
    const keys = CAPABILITY_CATALOG.map((entry) => entry.key);
    for (const key of Object.values(CAPABILITIES)) {
      expect(keys).toContain(key);
    }
  });

  // 2026-11-19 版本划分:项目管理(含知识库)整体在专业档;应用工坊整体、分析画布、风险管控、
  // 知识网络版本管理在企业档。
  it("按 2026-11-19 的版本划分列出专业档与企业档能力", () => {
    const tierOf = (key: string) =>
      CAPABILITY_CATALOG.find((entry) => entry.key === key)?.minEdition;

    expect(tierOf(CAPABILITIES.KN_ACTION_MODELING)).toBe("professional");
    expect(tierOf("bkn_project")).toBe("professional");
    expect(tierOf(CAPABILITIES.KNOWLEDGE_BASE)).toBe("professional");
    expect(tierOf(CAPABILITIES.OBJECT_METRICS)).toBe("professional");
    expect(tierOf(CAPABILITIES.BUSINESS_KNOWLEDGE)).toBe("professional");
    expect(tierOf("scenario")).toBeUndefined();
    for (const key of [CAPABILITIES.WORKSHOP, "risk_control", "version_mgmt", "analysis_canvas"]) {
      expect(tierOf(key)).toBe("enterprise");
    }
  });

  // 入口守卫与锁定徽标按实际门控走。应用工坊的服务端(bkn-safe-ee workshop.MinEdition)已改到
  // 企业档,门控跟上售卖档位;知识库与分析画布仍走能力守卫。
  it("入口门控按服务端今天的档位", () => {
    expect(capabilityMinEdition(CAPABILITIES.WORKSHOP)).toBe("enterprise");
    expect(capabilityMinEdition(CAPABILITIES.KNOWLEDGE_BASE)).toBeNull();
    expect(capabilityMinEdition("analysis_canvas")).toBeNull();
    expect(capabilityMinEdition(CAPABILITIES.GRAPH_EXPLORER)).toBe("professional");
    expect(capabilityMinEdition("risk_control")).toBe("enterprise");
  });

  // 侧栏「版本管理」一个入口跨两档:草稿与运行版本是专业档,完整历史、比较与回退是企业档。
  it("草稿与运行版本指向企业档的版本管理", () => {
    expect(capabilityHigherTier(CAPABILITIES.KN_DRAFT_VERSIONS)).toEqual({
      capability: CAPABILITIES.VERSION_MGMT,
      edition: "enterprise",
    });
    expect(capabilityHigherTier(CAPABILITIES.VERSION_MGMT)).toBeNull();
    expect(capabilityHigherTier("unknown")).toBeNull();
  });

  it("将 Vega 逻辑视图列为专业版能力，并通过档位判断可用性", () => {
    expect(CAPABILITY_CATALOG).toContainEqual(
      expect.objectContaining({
        category: "dataConnect",
        key: CAPABILITIES.VEGA_LOGICAL_VIEW,
        minEdition: "professional",
        reportedByEndpoint: false,
      }),
    );
  });
});

describe("resolveQuota", () => {
  // 合同可以覆盖默认配额（ee-design.md §3.3：行业版定制只能落在 limits 上），
  // 所以当前档位必须以证书为准，照静态表印会和客户签的合同对不上。
  it("证书里的值覆盖产品默认值", () => {
    expect(resolveQuota(100, 500)).toBe(500);
  });

  it("-1 表示不限", () => {
    expect(resolveQuota(100, -1)).toBeNull();
    expect(resolveQuota(null, undefined)).toBeNull();
  });

  // 证书判定语义里「缺失 = 0（不允许）」，但这里是展示：没写就退回默认值。
  // 显示成 0 方向正好反了，而产品侧今天根本没有配额判定（§3.5）。
  it("证书没写这项时退回默认值，不当成 0", () => {
    expect(resolveQuota(100, undefined)).toBe(100);
  });

  it("证书显式写 0 时照实显示", () => {
    expect(resolveQuota(100, 0)).toBe(0);
  });
});
