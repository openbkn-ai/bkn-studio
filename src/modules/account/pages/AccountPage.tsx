/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";
import { Navigate } from "react-router-dom";

import { useRuntimeConfig } from "@/framework/context/use-runtime-config";
import { isCommunityBuild } from "@/framework/entitlement/types";
import { useEntitlement } from "@/framework/entitlement/use-entitlement";
import type { AccountSectionEntry } from "@/framework/extension/registry";
import {
  AccountScene,
  AccountSectionFrame,
  type AccountSection,
} from "@/modules/account/scenes/AccountScene";

export function AccountPage({ section }: { section: AccountSection }) {
  const entitlement = useEntitlement();
  if (section === "permission-requests" && isCommunityBuild(entitlement)) {
    return <Navigate replace to="/account/profile" />;
  }
  return <AccountScene section={section} />;
}

/** A section an extension added to the personal centre, in the frame of the built-in ones. */
export function AccountExtensionPage({ section }: { section: AccountSectionEntry }) {
  const { t } = useTranslation();
  const { currentUser } = useRuntimeConfig();
  if (section.visible && !section.visible(currentUser)) {
    return <Navigate replace to="/account/profile" />;
  }
  const Section = section.component;
  return (
    <AccountSectionFrame description={t(section.descriptionKey)} title={t(section.labelKey)}>
      <Section />
    </AccountSectionFrame>
  );
}
