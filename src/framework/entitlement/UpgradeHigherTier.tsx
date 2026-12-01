/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";

import { EditionBadge } from "@/framework/entitlement/EditionBadge";
import { capabilityBullets } from "@/modules/subscription/capability-bullets";
import { capabilityHigherTier } from "@/modules/subscription/capability-catalog";

/**
 * 升级引导里「同一入口、更高一档」的那部分:能力名、档位徽标与卖点。
 *
 * 卖点不打勾——勾是「升到这一档就有」,这部分升到本档还没有。
 */
export function UpgradeHigherTier({ capability }: { capability: string }) {
  const { t } = useTranslation();
  const higher = capabilityHigherTier(capability);

  if (!higher) {
    return null;
  }

  const bullets = capabilityBullets(t, higher.capability);

  return (
    <div className="console-upgrade-higher">
      <div className="console-upgrade-higher-title">
        {t(`subscription.capabilities.${higher.capability}.name`)}
        <EditionBadge alwaysShow edition={higher.edition} />
      </div>
      {bullets.length > 0 ? (
        <ul className="console-upgrade-higher-list">
          {bullets.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      ) : (
        <p className="console-upgrade-higher-desc">
          {t(`subscription.capabilities.${higher.capability}.description`)}
        </p>
      )}
    </div>
  );
}
