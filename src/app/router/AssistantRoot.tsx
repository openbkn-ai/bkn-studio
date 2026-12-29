/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Component, lazy, Suspense, useState, type ReactNode } from "react";
import { Outlet } from "react-router-dom";

import { useRuntimeConfig } from "@/framework/context/use-runtime-config";
import { AssistantPageBridge, AssistantPanelProvider } from "@/shared/assistant";

const AssistantPanel = lazy(async () => {
  const module = await import("@/modules/assistant/components/AssistantPanel");
  return { default: module.AssistantPanel };
});

/** An analysis or a page of an app inside another page of the platform, which has the assistant. */
function insidePlatform() {
  try {
    return window.parent !== window && window.parent.location.origin === window.location.origin;
  } catch {
    // The page around it is of another site.
    return false;
  }
}

/** The assistant goes away when it cannot be loaded or breaks; the application stays. */
class AssistantBoundary extends Component<
  { children: ReactNode; onFailed: () => void },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onFailed();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Above every page, with the shell or without, so the assistant stays through navigation. */
export function AssistantRoot() {
  const wanted = useRuntimeConfig().features?.globalAssistant === true && !insidePlatform();
  // Without the panel the pages show their own assistants.
  const [failed, setFailed] = useState(false);
  const enabled = wanted && !failed;

  return (
    <AssistantPanelProvider value={enabled}>
      <Outlet />
      {enabled ? (
        <AssistantBoundary onFailed={() => setFailed(true)}>
          <Suspense fallback={null}>
            <AssistantPageBridge />
            <AssistantPanel />
          </Suspense>
        </AssistantBoundary>
      ) : null}
    </AssistantPanelProvider>
  );
}
