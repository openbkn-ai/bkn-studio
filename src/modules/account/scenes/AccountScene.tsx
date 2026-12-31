/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { extensionAccountWorkOrders } from "@/framework/extension/registry";
import { Spin } from "antd";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";

import { ProfilePanel } from "@/modules/account/components/ProfilePanel";
import { SecurityPanel } from "@/modules/account/components/SecurityPanel";
import { PermissionRequestsPanel } from "@/modules/account/components/PermissionRequestsPanel";
import { getRuntimeConfig } from "@/framework/runtime/config";
import { getMyProfile, type MyProfile } from "@/modules/account/services/profile.service";
import { ApiKeyListScene } from "@/modules/api-keys/scenes/ApiKeyListScene";
import { NotificationSettings } from "@/modules/notification";

import styles from "./AccountScene.module.css";

export type AccountSection =
  "profile" | "security" | "notifications" | "api-keys" | "permission-requests";

function sectionKey(section: AccountSection) {
  if (section === "api-keys") return "apiKeys";
  if (section === "permission-requests") return "permissionRequests";
  return section;
}

export function AccountScene({ section }: { section: AccountSection }) {
  const { t } = useTranslation();
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [searchParams, setSearchParams] = useSearchParams();
  // A notification links to one request with the same params as the enterprise work order page.
  const linkedRequestId =
    searchParams.get("order_type") === "permission"
      ? (searchParams.get("request_id") ?? undefined)
      : undefined;
  const forgetLinkedRequest = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("order_type");
    next.delete("request_id");
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    let cancelled = false;
    setProfileLoading(true);
    getMyProfile()
      .then((data) => {
        if (!cancelled) setProfile(data);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setProfileLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const currentSection = sectionKey(section);
  const title = t(`account.sections.${currentSection}.title`);
  const description = t(`account.sections.${currentSection}.description`);

  const renderSection = () => {
    if (section === "api-keys") {
      return <ApiKeyListScene embedded />;
    }
    if (section === "notifications") {
      return <NotificationSettings />;
    }
    if (section === "permission-requests") {
      const WorkOrders = extensionAccountWorkOrders();
      return WorkOrders ? (
        <WorkOrders />
      ) : (
        <PermissionRequestsPanel
          hideMine={getRuntimeConfig().currentUser.isSuperAdmin}
          onDetailClose={linkedRequestId ? forgetLinkedRequest : undefined}
          requestId={linkedRequestId}
        />
      );
    }

    if (profileLoading) {
      return (
        <div className={styles.loadingState}>
          <Spin />
        </div>
      );
    }

    if (section === "security") {
      return <SecurityPanel account={profile?.account ?? ""} />;
    }

    return profile ? <ProfilePanel profile={profile} onSaved={setProfile} /> : null;
  };

  return (
    <AccountSectionFrame description={description} title={title}>
      {renderSection()}
    </AccountSectionFrame>
  );
}

/** A personal-centre section: its title, the line under it, and the content. */
export function AccountSectionFrame({
  children,
  description,
  title,
}: {
  children: ReactNode;
  description: string;
  title: string;
}) {
  return (
    <section className={styles.page}>
      <header className={styles.contentHeader}>
        <h1>{title}</h1>
        <p>{description}</p>
      </header>
      <div className={styles.contentBody}>{children}</div>
    </section>
  );
}
