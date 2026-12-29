/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Outlet } from "react-router-dom";
import { useEffect, useState } from "react";

import { SideNav } from "@/app/shell/SideNav";
import { TopBar } from "@/app/shell/TopBar";
import { WorkspaceLayout } from "@/app/shell/WorkspaceLayout";
import { ShellTrailSlotProvider } from "@/app/shell/workspace-slots";
import { LicenseStateBanner } from "@/framework/entitlement/LicenseStateBanner";
import { useSideBarFolded } from "@/shared/assistant";

const SIDENAV_COLLAPSED_STORAGE_KEY = "bkn-studio:sidenav-collapsed";

export function AppShell() {
  const [sidenavCollapsed, setSidenavCollapsed] = useState(() => {
    if (typeof window === "undefined") {
      return false;
    }

    return window.localStorage.getItem(SIDENAV_COLLAPSED_STORAGE_KEY) === "true";
  });

  useEffect(() => {
    window.localStorage.setItem(SIDENAV_COLLAPSED_STORAGE_KEY, sidenavCollapsed ? "true" : "false");
  }, [sidenavCollapsed]);

  const [collapsed, setCollapsed] = useSideBarFolded(sidenavCollapsed, setSidenavCollapsed);

  return (
    <ShellTrailSlotProvider>
      <div className="console-shell">
        <TopBar />
        <LicenseStateBanner />
        <div className={collapsed ? "console-body is-sidenav-collapsed" : "console-body"}>
          <SideNav collapsed={collapsed} onToggleCollapsed={() => setCollapsed(!collapsed)} />
          <main className="console-main">
            <WorkspaceLayout>
              <Outlet />
            </WorkspaceLayout>
          </main>
        </div>
      </div>
    </ShellTrailSlotProvider>
  );
}
