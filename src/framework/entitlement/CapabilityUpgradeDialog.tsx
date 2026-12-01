/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { CheckOutlined, CrownOutlined } from "@ant-design/icons";
import { Modal } from "antd";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import type { EditionUpgradeCopy } from "@/framework/entitlement/RequireEdition";
import { EditionBadge } from "@/framework/entitlement/EditionBadge";
import type { Edition } from "@/framework/entitlement/edition";
import { UpgradeHigherTier } from "@/framework/entitlement/UpgradeHigherTier";
import { useEntitlementContext } from "@/framework/entitlement/use-entitlement";
import { AppButton } from "@/framework/ui/common/AppButton";
import { upgradeReason } from "@/framework/entitlement/upgrade-reason";
import { capabilityBullets } from "@/modules/subscription/capability-bullets";
import { capabilityReportedByEndpoint } from "@/modules/subscription/capability-catalog";

/** 授权门户。与版本页同一个去处:申请与续期都在那边办。 */
const LICENSE_PORTAL_URL = "https://license.openbkn.ai/";

type CapabilityUpgradeDialogProps = {
  /** 能力 key(登记表拼写)。文案走 `subscription.capabilities.<key>.*`。 */
  capability: string;
  minEdition: Edition;
  /**
   * 这个前端包没有该能力的页面(调用方确知,比如扩展没注册)。证够时说「换镜像」而不是
   * 「去购买」——后端报已装也不改变这一点。
   */
  missingInFrontend?: boolean;
  onClose: () => void;
  open: boolean;
  upgradeCopy?: EditionUpgradeCopy;
};

/**
 * 付费能力的升级引导弹窗。
 *
 * 只在「装了没买」或「这一版不含」的入口上弹——它讲的是**这项能力是什么、要哪一档**,
 * 不讲价格:报价随优惠期滚动,印在弹窗里改一次价就要发一次版,所以底部两个出口分别指向
 * 版本对比页与授权门户。
 *
 * 文案取自能力登记表的镜像(name / description),卖点是产品侧补的,缺省时只显示描述。
 */
export function CapabilityUpgradeDialog({
  capability,
  minEdition,
  missingInFrontend = false,
  onClose,
  open,
  upgradeCopy,
}: CapabilityUpgradeDialogProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { snapshot } = useEntitlementContext();
  const editionName = t(`common.entitlement.editions.${minEdition}`);
  /** 专业档走紫,企业与行业档走暖金——与版本页的卡片同源。 */
  const tierClass = minEdition === "professional" ? "" : "is-enterprise";
  /** 提示里说的是**客户手上这张证**的档位,不是这项能力的门槛——两者可能不同。 */
  const currentEditionName = t(`common.entitlement.editions.${snapshot?.edition ?? "community"}`);

  /*
    「证够了但镜像不含」是一种独立的处置:客户已经买了,该换的是镜像不是证书,这时候还
    劝他升级就是把人往回赶。判据是后端刻意分开的两个列表——key 不在 extensions 里、而
    档位又够,说明这个二进制根本没装这段代码(ee-design.md §6.1)。

    只对 bkn-safe 自己实现的能力成立:别的服务的能力从来不出现在这两个列表里,缺席说明
    不了任何事(§6「A 答不了 B」)。
  */
  const reason = upgradeReason(
    capability,
    snapshot,
    minEdition,
    capabilityReportedByEndpoint(capability),
    missingInFrontend,
  );
  const imageIssue = reason !== "buy";
  const bullets = upgradeCopy ? [] : capabilityBullets(t, capability);

  return (
    <Modal
      className={tierClass ? "console-upgrade-enterprise" : ""}
      footer={
        <div className="console-upgrade-footer">
          <span className="console-upgrade-note">
            {reason === "image"
              ? t("common.entitlement.imageMissingHint", { edition: currentEditionName })
              : reason === "image-likely"
                ? t("common.entitlement.imageLikelyHint", { edition: currentEditionName })
                : ""}
          </span>
          <AppButton
            onClick={() => {
              onClose();
              void navigate("/system/subscription");
            }}
          >
            {t("common.entitlement.compareEditions")}
          </AppButton>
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
        </div>
      }
      onCancel={onClose}
      open={open}
      title={
        imageIssue
          ? t("common.entitlement.imageMissingTitle", { edition: currentEditionName })
          : t("common.entitlement.unlockTitle", { edition: editionName })
      }
      width={560}
    >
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
              upgradeCopy?.descriptionKey ?? `subscription.capabilities.${capability}.description`,
            )}
          </p>
        </div>
      </div>

      {bullets.length > 0 ? (
        <ul className="console-upgrade-list">
          {bullets.map((text) => (
            <li key={text}>
              <CheckOutlined />
              <span>{text}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {upgradeCopy ? null : <UpgradeHigherTier capability={capability} />}
    </Modal>
  );
}
