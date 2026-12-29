/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useContext, useEffect, useLayoutEffect } from "react";
import { useTranslation } from "react-i18next";
import { UNSAFE_DataRouterContext, useLocation, useMatches, useNavigate } from "react-router-dom";
import { Button } from "antd";

import { useAppServices } from "@/framework/context/use-app-services";

import { enUS } from "./locales/en-US";
import { zhCN } from "./locales/zh-CN";
import { attachBridge, currentRoute, isDirty, matches, setRoute, shown } from "./registry";
import { assistantMeta, pagePath, routeDirectory } from "./route-directory";
import type { AssistantChange } from "./types";
import "./assistant-page.css";

/** The page's name in the top bar. */
function titleKeyOf(handle: unknown) {
  return (handle as { console?: { titleKey?: string } } | undefined)?.console?.titleKey;
}

const HIGHLIGHT_CLASS = "assistant-changed";

/** Marks the changed rows where a table shows them, else the page's main area. */
function highlight(changes: AssistantChange[]) {
  const rows = changes.flatMap((change) =>
    change.id ? [...document.querySelectorAll(`[data-row-key="${CSS.escape(change.id)}"]`)] : [],
  );
  if (!changes.length) return;
  const main = document.querySelector(".console-main") ?? document.getElementById("root");
  const marked = rows.length ? rows : main ? [main] : [];
  marked.forEach((element) => element.classList.add(HIGHLIGHT_CLASS));
  window.setTimeout(
    () => marked.forEach((element) => element.classList.remove(HIGHLIGHT_CLASS)),
    3000,
  );
}

/** The user may have filled in a form in a dialog of the page; only the dialog could tell. */
const formInDialog = () =>
  document.querySelector(
    ".ant-modal-wrap:not([style*='display: none']) form, .ant-drawer-open form",
  ) !== null;

/** Mounted once, inside the router: it moves between pages and passes changes to them. */
export function AssistantPageBridge() {
  const router = useContext(UNSAFE_DataRouterContext)?.router;
  const found = useMatches();
  const location = useLocation();
  const navigate = useNavigate();
  const { message, modal } = useAppServices();
  const { t, i18n } = useTranslation();

  useLayoutEffect(() => {
    const match = [...found].reverse().find((item) => assistantMeta(item.handle));
    const meta = assistantMeta(match?.handle);
    const titleKey = titleKeyOf(
      [...found].reverse().find((item) => titleKeyOf(item.handle))?.handle,
    );
    setRoute({
      pageId: meta?.pageId ?? "",
      path: location.pathname + location.search,
      title: titleKey && t(titleKey),
      agents: meta?.agents,
      knId: match?.params.networkId,
      projectId: match?.params.projectId,
    });
  }, [found, location, t]);

  useEffect(() => {
    i18n.addResourceBundle("en-US", "translation", enUS, true, true);
    i18n.addResourceBundle("zh-CN", "translation", zhCN, true, true);
  }, [i18n]);

  useEffect(() => {
    const offerRefresh = (text: string, refresh: () => void) => {
      const key = "assistant-change";
      void message.open({
        key,
        type: "info",
        duration: 0,
        content: (
          <span>
            {text}
            <Button
              onClick={() => {
                message.destroy(key);
                refresh();
              }}
              type="link"
            >
              {t("assistantPage.refresh")}
            </Button>
          </span>
        ),
      });
    };

    const mayLeave = async () =>
      (!isDirty() && !formInDialog()) ||
      (await modal.confirm({
        title: t("assistantPage.leaveTitle"),
        content: t("assistantPage.leaveContent"),
        okText: t("assistantPage.leave"),
        cancelText: t("assistantPage.stay"),
      }));

    return attachBridge({
      open: async (pageId, params) => {
        const destination = routeDirectory(router?.routes ?? []).find(
          (item) => item.pageId === pageId,
        );
        if (!destination) {
          return "There is no such page.";
        }
        const path = pagePath(destination, params);
        if (!path) {
          return `This page needs: ${destination.params.join(", ")}.`;
        }
        if (path === currentRoute().path) {
          return undefined;
        }
        if (!(await mayLeave())) {
          return "The user chose to stay: the page has unsaved edits.";
        }
        await navigate(path);
        return undefined;
      },
      changed: async (changes) => {
        const entries = [...shown].map((entry) => entry.current);
        const touched = changes.filter((change) =>
          entries.some((entry) => entry.resources.some((resource) => matches(resource, change))),
        );
        if (!touched.length) {
          // A page that says nothing of what it shows: the network on its route is what counts.
          // Schedules are shown in the assistant's own panel, not on a page.
          const knId = currentRoute().knId;
          if (
            !entries.some((entry) => entry.resources.some(({ type }) => type !== "schedule")) &&
            knId &&
            changes.some((change) => change.kn_id === knId)
          ) {
            offerRefresh(
              t("assistantPage.updated"),
              () => void mayLeave().then((yes) => yes && window.location.reload()),
            );
          }
          return;
        }
        const reload = async () => {
          await Promise.all(
            entries
              .filter((entry) =>
                entry.resources.some((resource) =>
                  touched.some((change) => matches(resource, change)),
                ),
              )
              .map(async (entry) => entry.reload(touched)),
          );
          highlight(touched.filter((change) => !change.instances));
        };
        if (isDirty()) {
          offerRefresh(t("assistantPage.changedWhileEditing"), () => void reload());
          return;
        }
        const what = [...new Set(touched.map((change) => t(`assistantPage.types.${change.type}`)))];
        await reload();
        void message.info(
          t("assistantPage.changed", { what: what.join(t("assistantPage.separator")) }),
        );
      },
    });
  }, [message, modal, navigate, router, t]);

  return null;
}
