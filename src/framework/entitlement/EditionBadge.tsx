/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Tooltip } from "antd";
import { useTranslation } from "react-i18next";

import type { Edition } from "@/framework/entitlement/edition";
import { capabilitySatisfied } from "@/framework/entitlement/upgrade-reason";
import { useEntitlementContext } from "@/framework/entitlement/use-entitlement";
import { capabilityReportedByEndpoint } from "@/modules/subscription/capability-catalog";

/**
 * 「这项能力从哪一档起提供」的标签。
 *
 * 默认在授权满足时隐藏。端点上报的能力还需确认已装配，其他能力按授权档位判断。
 * 需要固定展示档位的场景由调用方传入 alwaysShow。入口和页面的访问控制由各自的守卫负责。
 */
export function EditionBadge({
  alwaysShow = false,
  capability,
  edition,
}: {
  /** 讲解语境(升级弹窗的 hero)里即使已经可用也要标出这项属于哪一档。 */
  alwaysShow?: boolean;
  /**
   * 能力 key。不给等于「这项由谁实现都说不上」,`capabilitySatisfied` 于是恒为假,徽标
   * 常驻。这是有意的保守侧:少给一次标记不如多给一次——但别指望它会随档位消失,要那种
   * 行为就得把 key 传进来。
   */
  capability?: string;
  edition: Edition;
}) {
  const { t } = useTranslation();
  const { snapshot } = useEntitlementContext();
  const label = t(`common.entitlement.editionsShort.${edition}`);

  const satisfied = capabilitySatisfied(
    capability ?? "",
    snapshot,
    edition,
    capability ? capabilityReportedByEndpoint(capability) : false,
  );

  if (!alwaysShow && satisfied) {
    return null;
  }

  return (
    <Tooltip
      title={t("common.entitlement.paidHint", {
        edition: t(`common.entitlement.editions.${edition}`),
      })}
    >
      {/* 配色统一走 global.css 的 .console-edition-badge-*,与版本页卡片同源。 */}
      <span className={`console-edition-badge console-edition-badge-${edition}`}>{label}</span>
    </Tooltip>
  );
}
