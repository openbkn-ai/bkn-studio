/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  CheckOutlined,
  CloudServerOutlined,
  GlobalOutlined,
  CrownOutlined,
  GithubOutlined,
  InfoCircleOutlined,
  LogoutOutlined,
  MoonOutlined,
  SunOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { Modal } from "antd";
import type { MenuProps } from "antd";
import { useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useMatches, useNavigate, useParams } from "react-router-dom";

import { capabilitySatisfied } from "@/framework/entitlement/upgrade-reason";
import {
  extensionAccountPendingCount,
  extensionCapabilityReady,
  extensionTopBarActions,
} from "@/framework/extension/registry";
import {
  capabilityMinEdition,
  capabilityReportedByEndpoint,
} from "@/modules/subscription/capability-catalog";
import { noteAccountReturn } from "@/app/shell/account-return";
import { getConsoleNavTrail } from "@/app/shell/console-navigation";
import { UserPill } from "@/app/shell/UserPill";
import { ShellTrailSlotContext } from "@/app/shell/workspace-slots-context";
import { useResolvedTheme, useToggleTheme } from "@/app/theme/theme-context";
import openBknLogo from "@/assets/brand/openbkn-logo-compact.webp";
import type { AppRouteHandle } from "@/app/shell/route-meta";
import { logout } from "@/framework/auth/oauth";
import { useRuntimeConfig, useUpdateLocale } from "@/framework/context/use-runtime-config";
import { useAppServices } from "@/framework/context/use-app-services";
import { useEntitlement, useEntitlementContext } from "@/framework/entitlement/use-entitlement";
import { isCommunityBuild } from "@/framework/entitlement/types";
import { APP_VERSION } from "@/framework/runtime/app-version";
import {
  buildInstallStatusRedirectUrl,
  getInstallStatusUrl,
} from "@/framework/runtime/install-status-url";
import { http } from "@/framework/request/http";
import type { SupportedLocale } from "@/framework/runtime/types";
import { getKnowledgeNetwork } from "@/modules/knowledge-network/services/knowledge-network.service";
import { resolveKnowledgeNetworkListPath } from "@/modules/knowledge-network/lib/knowledge-network-list-navigation";
import {
  getPermissionRequestTodoSummary,
  onPermissionRequestTodoSummaryChanged,
} from "@/modules/account/services/permission-requests.service";
import { NotificationBell } from "@/modules/notification";
import { AssistantButton } from "@/modules/assistant/components/AssistantButton";
import { openAssistantLink } from "@/modules/assistant/lib/open-link";
import { useAssistantPanel } from "@/shared/assistant";

/**
 * A project's name, as bkn-project serves it. The project pages ship in the enterprise image, so
 * the shell asks the service directly; without it the read fails and the trail ends at the menu.
 */
async function readProjectName(projectId: string): Promise<string> {
  const response = await http.get<{ name: string }>(
    `/bkn-project/v1/projects/${encodeURIComponent(projectId)}`,
    { skipErrorToast: true },
  );
  return response.data.name;
}

/**
 * What a full page of an extension's changes when it shows the shell's top bar. Every prop is
 * optional; the shell itself passes none.
 */
export type TopBarProps = {
  /** Where the logo goes; the home page by default. */
  homePath?: string;
  /**
   * The path after the logo, in place of the menu path of the page on screen. An entry with a
   * path links there, except the last, which is the page on screen.
   */
  trail?: { label: string; path?: string }[];
  /** Buttons before the bell, in place of those extensions add to the shell's top bar. */
  actions?: ReactNode;
  /** What the bell's todo entry does, in place of opening the personal centre's todos. */
  onOpenTodo?: () => void;
};

export function TopBar({
  actions,
  homePath = "/home",
  onOpenTodo,
  trail: trailOverride,
}: TopBarProps = {}) {
  const { t } = useTranslation();
  const { modal } = useAppServices();
  const trailSlot = useContext(ShellTrailSlotContext);
  const location = useLocation();
  const matches = useMatches();
  const navigate = useNavigate();
  const { networkId, projectId } = useParams<{ networkId?: string; projectId?: string }>();
  const runtimeConfig = useRuntimeConfig();
  const assistant = useAssistantPanel();
  const updateLocale = useUpdateLocale();
  const resolvedTheme = useResolvedTheme();
  const toggleTheme = useToggleTheme();
  const entitlement = useEntitlement();
  const { snapshot } = useEntitlementContext();
  const routeHandle = matches[matches.length - 1]?.handle as AppRouteHandle | undefined;
  const [networkName, setNetworkName] = useState<string | null>(null);
  const [projectName, setProjectName] = useState<string | null>(null);
  const [pendingPermissionRequestCount, setPendingPermissionRequestCount] = useState<number | null>(
    null,
  );
  const [aboutOpen, setAboutOpen] = useState(false);
  const isKnowledgeNetworkRoute =
    routeHandle?.console?.menuKey?.startsWith("domain-knowledge-network") ?? false;
  const isProjectRoute = routeHandle?.console?.menuKey === "bkn-project";
  const permissionRequestsAvailable = !isCommunityBuild(entitlement);

  const workOrderSummary = extensionAccountPendingCount();
  const summaryEdition = workOrderSummary && capabilityMinEdition(workOrderSummary.capability);
  const summaryEnabled = Boolean(
    workOrderSummary &&
    summaryEdition &&
    capabilitySatisfied(
      workOrderSummary.capability,
      snapshot,
      summaryEdition,
      capabilityReportedByEndpoint(workOrderSummary.capability),
    ),
  );
  const summaryLoader = summaryEnabled ? workOrderSummary?.load : undefined;
  const extensionActions = extensionTopBarActions().filter((action) =>
    extensionCapabilityReady(action.capability, snapshot),
  );

  useEffect(() => {
    noteAccountReturn(location);
  }, [location]);

  useEffect(() => {
    if (!permissionRequestsAvailable) {
      setPendingPermissionRequestCount(null);
      return;
    }
    setPendingPermissionRequestCount(null);
    let disposed = false;
    let loading = false;
    const refresh = () => {
      if (document.visibilityState !== "visible" || loading) return;
      loading = true;
      void (
        summaryLoader
          ? summaryLoader()
          : getPermissionRequestTodoSummary().then((summary) => summary?.pending_count ?? null)
      )
        .then((count) => {
          if (!disposed) setPendingPermissionRequestCount(count);
        })
        .catch(() => {
          if (!disposed) setPendingPermissionRequestCount(null);
        })
        .finally(() => {
          loading = false;
        });
    };
    refresh();
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    const removeSummaryListener = onPermissionRequestTodoSummaryChanged(refresh);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      removeSummaryListener();
    };
  }, [permissionRequestsAvailable, summaryLoader, runtimeConfig.currentUser.id]);

  useEffect(() => {
    if (!isKnowledgeNetworkRoute || !networkId) {
      setNetworkName(null);
      return;
    }

    let disposed = false;
    setNetworkName(null);

    // The breadcrumb can safely fall back to the network id. Access failures are owned by the
    // route content, so the shell must not add duplicate global permission toasts.
    void getKnowledgeNetwork(networkId, { skipErrorToast: true })
      .then((record) => {
        if (!disposed) {
          setNetworkName(record?.name ?? networkId);
        }
      })
      .catch(() => {
        if (!disposed) {
          setNetworkName(networkId);
        }
      });

    return () => {
      disposed = true;
    };
  }, [isKnowledgeNetworkRoute, networkId]);

  // A project's pages end the trail with its name, as a network's do; a failed read leaves it off.
  useEffect(() => {
    if (!isProjectRoute || !projectId) {
      setProjectName(null);
      return;
    }
    let disposed = false;
    setProjectName(null);
    void readProjectName(projectId)
      .then((name) => {
        if (!disposed) {
          setProjectName(name);
        }
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
    };
  }, [isProjectRoute, projectId]);

  const rawTrail = getConsoleNavTrail(routeHandle?.console?.menuKey);
  const listReturnPath =
    isKnowledgeNetworkRoute && networkId
      ? resolveKnowledgeNetworkListPath(location.state)
      : undefined;
  const menuTrail = [
    ...rawTrail.map((item) => ({
      label: t(item.labelKey),
      path:
        item.key === "domain-knowledge-network-management" && listReturnPath
          ? listReturnPath
          : item.path,
      title: t(item.labelKey),
    })),
    ...(networkName
      ? [
          {
            label: networkName,
            path: undefined,
            title: networkName,
          },
        ]
      : []),
    ...(projectName ? [{ label: projectName, path: undefined, title: projectName }] : []),
  ];
  const trail = trailOverride
    ? trailOverride.map((item) => ({ ...item, title: item.label }))
    : menuTrail;

  const installStatusUrl = getInstallStatusUrl();
  const canViewInstallStatus = runtimeConfig.currentUser.isAdmin && installStatusUrl !== null;
  const userMenuItems = useMemo<MenuProps["items"]>(() => {
    const items: MenuProps["items"] = [
      {
        disabled: true,
        key: "version",
        label: (
          <span className="console-user-menu-version">
            <strong>
              {t("shell.userMenuProductTitle", {
                product: t("app.title"),
                tagline: t("shell.userMenuTagline"),
              })}
            </strong>
            <span>{t("shell.versionLine", { version: APP_VERSION })}</span>
          </span>
        ),
      },
      {
        icon: <InfoCircleOutlined />,
        key: "about-openbkn",
        label: t("shell.items.aboutOpenBkn"),
        onClick: () => setAboutOpen(true),
      },
      { type: "divider" as const },
    ];

    /*
      Do not render the edition entry until the snapshot arrives, preventing an inaccurate edition
      from flashing before the real one. Show an upgrade CTA while a higher edition exists; only
      the top industry edition has no upgrade path.
    */
    if (snapshot) {
      items.push({
        icon: <CrownOutlined />,
        key: "subscription",
        label: (
          <span className="console-user-menu-edition">
            <span className={`console-user-menu-edition-${entitlement.edition}`}>
              {t(`common.entitlement.editions.${entitlement.edition}`)}
            </span>
            {entitlement.edition === "industry" ? null : (
              <span className="console-user-menu-edition-cta">
                {t("common.entitlement.upgrade")}
              </span>
            )}
          </span>
        ),
        onClick: () => {
          void navigate("/system/subscription");
        },
      });
    }

    items.push({
      icon: <UserOutlined />,
      key: "account",
      label: t("shell.items.account"),
      onClick: () => {
        void navigate("/account");
      },
    });

    if (canViewInstallStatus) {
      items.push({
        icon: <CloudServerOutlined />,
        key: "install-status",
        label: t("shell.items.installStatus"),
        onClick: () => {
          const redirectUrl = buildInstallStatusRedirectUrl(
            installStatusUrl,
            runtimeConfig.auth.tokenManager.getAccessToken(),
            runtimeConfig.locale,
          );
          if (redirectUrl) {
            window.open(redirectUrl, "_blank", "noopener,noreferrer");
          }
        },
      });
    }

    items.push(
      {
        children: [
          {
            key: "locale:zh-CN",
            label: (
              <span className="console-language-menu-option">
                <span>{t("shell.language.zhCN")}</span>
                {runtimeConfig.locale === "zh-CN" ? <CheckOutlined /> : null}
              </span>
            ),
            onClick: () => {
              void updateLocale("zh-CN" satisfies SupportedLocale);
            },
          },
          {
            key: "locale:en-US",
            label: (
              <span className="console-language-menu-option">
                <span>{t("shell.language.enUS")}</span>
                {runtimeConfig.locale === "en-US" ? <CheckOutlined /> : null}
              </span>
            ),
            onClick: () => {
              void updateLocale("en-US" satisfies SupportedLocale);
            },
          },
        ],
        icon: <GlobalOutlined />,
        key: "language",
        label: t("shell.language.label"),
      },
      { type: "divider" as const },
      {
        danger: true,
        icon: <LogoutOutlined />,
        key: "logout",
        label: t("auth.logout"),
        onClick: () => {
          void logout(runtimeConfig.mode).catch(() => {
            modal.error({
              title: t("auth.logoutFailed"),
              content: t("auth.logoutFailedHint"),
            });
          });
        },
      },
    );

    return items;
  }, [
    canViewInstallStatus,
    entitlement.edition,
    installStatusUrl,
    modal,
    navigate,
    runtimeConfig.auth.tokenManager,
    runtimeConfig.locale,
    runtimeConfig.mode,
    snapshot,
    t,
    updateLocale,
  ]);

  const openExternal = (url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
  };

  return (
    <header className="console-topbar">
      <div className="console-brand">
        <button
          aria-label={t("shell.items.home")}
          className="console-brand-home"
          onClick={() => {
            void navigate(homePath);
          }}
          title={t("shell.items.home")}
          type="button"
        >
          <img className="console-brand-logo" src={openBknLogo} alt={t("app.title")} />
        </button>
        <div className="console-brand-row">
          {trail.length > 0 ? (
            <div className="console-brand-path">
              {trail.map((item, index) => (
                <span
                  className="console-brand-path-item"
                  key={`${item.label}-${index}`}
                  title={item.title}
                >
                  {item.path && index < trail.length - 1 ? (
                    <button
                      className="console-brand-path-link"
                      onClick={() => {
                        void navigate(item.path!);
                      }}
                      type="button"
                    >
                      {item.label}
                    </button>
                  ) : (
                    <span className={index === trail.length - 1 ? "is-current" : ""}>
                      {item.label}
                    </span>
                  )}
                  {index < trail.length - 1 ? (
                    <span className="console-brand-path-separator">/</span>
                  ) : null}
                </span>
              ))}
            </div>
          ) : null}
          <span className="console-brand-trail-slot" ref={trailSlot?.setTrailHost} />
        </div>
      </div>

      <div className="console-topbar-actions">
        {actions ?? extensionActions.map(({ component: Action, key }) => <Action key={key} />)}
        {assistant ? <AssistantButton /> : null}
        <NotificationBell
          onOpenLink={assistant ? openAssistantLink : undefined}
          onOpenTodo={onOpenTodo}
          todoCount={permissionRequestsAvailable ? pendingPermissionRequestCount : null}
          todoPath="/account/permission-requests?tab=todo"
          userId={runtimeConfig.currentUser.id}
        />
        <button
          aria-label={t(
            resolvedTheme === "dark" ? "shell.theme.switchToLight" : "shell.theme.switchToDark",
          )}
          aria-pressed={resolvedTheme === "dark"}
          className="console-theme-toggle"
          onClick={toggleTheme}
          title={t(
            resolvedTheme === "dark" ? "shell.theme.switchToLight" : "shell.theme.switchToDark",
          )}
          type="button"
        >
          {resolvedTheme === "dark" ? <SunOutlined /> : <MoonOutlined />}
        </button>
        <UserPill
          menuItems={userMenuItems}
          name={runtimeConfig.currentUser.name}
          roles={runtimeConfig.currentUser.roles}
        />
      </div>
      <Modal
        centered
        className="console-about-modal"
        footer={null}
        onCancel={() => setAboutOpen(false)}
        open={aboutOpen}
        title={
          <div className="console-about-modal-title">
            <strong>{t("shell.aboutOpenBkn.title")}</strong>
          </div>
        }
        width={640}
      >
        <p className="console-about-modal-summary">
          <span>{t("shell.aboutOpenBkn.summary")}</span>
        </p>
        <div className="console-about-modal-points">
          <div>
            <strong>{t("shell.aboutOpenBkn.points.ontology.title")}</strong>
            <span>{t("shell.aboutOpenBkn.points.ontology.description")}</span>
          </div>
          <div>
            <strong>{t("shell.aboutOpenBkn.points.openSource.title")}</strong>
            <span>{t("shell.aboutOpenBkn.points.openSource.description")}</span>
          </div>
          <div>
            <strong>{t("shell.aboutOpenBkn.points.action.title")}</strong>
            <span>{t("shell.aboutOpenBkn.points.action.description")}</span>
          </div>
          <div>
            <strong>{t("shell.aboutOpenBkn.points.governance.title")}</strong>
            <span>{t("shell.aboutOpenBkn.points.governance.description")}</span>
          </div>
        </div>
        <div className="console-about-modal-footer">
          <span>{t("shell.aboutOpenBkn.footer")}</span>
          <div>
            <button
              className="console-about-modal-link"
              onClick={() => openExternal("https://openbkn.ai/")}
              type="button"
            >
              {t("shell.aboutOpenBkn.website")}
            </button>
            <button
              className="console-about-modal-primary"
              onClick={() => openExternal("https://github.com/openbkn-ai")}
              type="button"
            >
              <GithubOutlined />
              {t("shell.aboutOpenBkn.github")}
            </button>
          </div>
        </div>
      </Modal>
    </header>
  );
}
