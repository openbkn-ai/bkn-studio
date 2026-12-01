/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { CrownOutlined } from "@ant-design/icons";
import { Result, Skeleton } from "antd";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";

import { EditionBadge } from "@/framework/entitlement/EditionBadge";
import type { Edition } from "@/framework/entitlement/edition";
import { capabilitySatisfied, upgradeReason } from "@/framework/entitlement/upgrade-reason";
import { UpgradeHigherTier } from "@/framework/entitlement/UpgradeHigherTier";
import { useEntitlementContext } from "@/framework/entitlement/use-entitlement";
import { AppButton } from "@/framework/ui/common/AppButton";
import { readReturnTo } from "@/framework/navigation/back-navigation";
import { capabilityReportedByEndpoint } from "@/modules/subscription/capability-catalog";

const LICENSE_PORTAL_URL = "https://license.openbkn.ai/";

export type EditionUpgradeCopy = {
  descriptionKey: string;
  titleKey: string;
};

type RequireEditionProps = {
  /** 能力 key，用于授权判断与默认升级文案。 */
  capability: string;
  children: ReactNode;
  /** 锁定时是否仍挂载内容预览。默认保留现有升级引导体验。 */
  mountLockedContent?: boolean;
  minEdition: Edition;
  /**
   * The page itself is not in this frontend build, whatever the licence says: the guard never
   * lets it through and, for a licensed deployment, names the missing image instead.
   */
  missingInFrontend?: boolean;
  upgradeCopy?: EditionUpgradeCopy;
};

/**
 * 整页守卫。放行条件与档位徽标闭嘴的条件同一个:`capabilitySatisfied`。
 *
 * 用于 `capabilities[]` 答不了的付费面:业务溯源由 bkn-trace 实现,bkn-safe 的那份清单里
 * 从来没有它(ee-design.md §6「A 答不了 B」)。这类能力核实不了
 * 镜像,判据退到证书:档位够就放行。前端核实不了别人的包,不等于那个包没装——把「核实
 * 不了」当「没装」,买了企业版证、也换了企业版包的客户会被自己付过钱的功能挡在门外。
 *
 * 真正的强制力始终在服务端,这层只是体验。等 §6.2 的每服务自述端点落地,这里就能和
 * bkn-safe 自己的能力走同一条判据。
 */
export function RequireEdition({
  capability,
  children,
  minEdition,
  mountLockedContent = true,
  missingInFrontend = false,
  upgradeCopy,
}: RequireEditionProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { loading, snapshot } = useEntitlementContext();
  // A standalone page opened in place has no shell to leave through; where it came from is the way back.
  const returnTo = readReturnTo(location.state);
  const back = returnTo ? (
    <AppButton onClick={() => void navigate(returnTo)}>{t("common.back")}</AppButton>
  ) : null;

  /*
    快照没到不能白屏。null 有两种来路:这一次请求还在飞,以及 fetchEntitlement() 抛错后
    Provider 落成 null——后者没有重试触发点,会一直停在 null。整块内容区空着,用户既看
    不到功能也看不到原因,只能去查路由配置。与 RequireCapability 同一套下场。
  */
  if (!snapshot) {
    return loading ? (
      <Skeleton active paragraph={{ rows: 6 }} />
    ) : (
      <Result
        extra={back}
        status="warning"
        subTitle={t("common.entitlement.unknownDescription")}
        title={t("common.entitlement.unknownTitle")}
      />
    );
  }

  const reportedByEndpoint = capabilityReportedByEndpoint(capability);
  /*
    与升级弹窗共用同一条判定和同一批文案:同一件事在两处说成两样,客户会以为是两个问题。
  */
  const reason = upgradeReason(
    capability,
    snapshot,
    minEdition,
    reportedByEndpoint,
    missingInFrontend,
  );

  if (
    !missingInFrontend &&
    capabilitySatisfied(capability, snapshot, minEdition, reportedByEndpoint)
  ) {
    return <>{children}</>;
  }

  const editionName = t(`common.entitlement.editions.${minEdition}`);
  /** 专业档走紫,企业与行业档走暖金——与版本页的卡片同源。 */
  const tierClass = minEdition === "professional" ? "" : "is-enterprise";
  const imageIssue = reason !== "buy";
  const currentEditionName = t(`common.entitlement.editions.${snapshot?.edition ?? "community"}`);

  return (
    <div className="console-upgrade-locked">
      {mountLockedContent ? (
        <div aria-hidden className="console-upgrade-locked-content" inert>
          {children}
        </div>
      ) : null}
      <div className="console-upgrade-mask">
        <div className={`console-upgrade-card ${tierClass ? "console-upgrade-enterprise" : ""}`}>
          <div className={`console-upgrade-hero ${tierClass}`}>
            <span className="console-upgrade-hero-icon" aria-hidden>
              <CrownOutlined />
            </span>
            <div>
              <div className="console-upgrade-hero-title">
                {t(upgradeCopy?.titleKey ?? `subscription.capabilities.${capability}.name`)}
                <EditionBadge alwaysShow edition={minEdition} />
              </div>
              <p className="console-upgrade-hero-desc">
                {t(
                  upgradeCopy?.descriptionKey ??
                    `subscription.capabilities.${capability}.description`,
                )}
              </p>
            </div>
          </div>

          <h3 className="console-upgrade-card-title">
            {imageIssue
              ? t("common.entitlement.imageMissingTitle", { edition: currentEditionName })
              : t("common.entitlement.unlockTitle", { edition: editionName })}
          </h3>

          <div className="console-upgrade-page-actions">
            {back}
            {imageIssue ? null : (
              <AppButton
                href={LICENSE_PORTAL_URL}
                rel="noopener noreferrer"
                target="_blank"
                type="primary"
              >
                {t("common.entitlement.upgradeTo", { edition: editionName })}
              </AppButton>
            )}
            <AppButton
              onClick={() => {
                void navigate("/system/subscription");
              }}
            >
              {t("common.entitlement.compareEditions")}
            </AppButton>
          </div>
          {upgradeCopy ? null : <UpgradeHigherTier capability={capability} />}
          {/*
            这里取不到 image-likely:那条 reason 的唯一来路是「端点报不出 + 档位够」,
            而那种情况上面已经放行了。整页守卫只会拦下档位不够(buy)与端点说没装(image)
            两种。判不出镜像的说法仍留在 CapabilityUpgradeDialog——连接器那条路走得到。
          */}
          <p className="console-upgrade-note">
            {reason === "image"
              ? t("common.entitlement.imageMissingHint", { edition: currentEditionName })
              : ""}
          </p>
        </div>
      </div>
    </div>
  );
}
