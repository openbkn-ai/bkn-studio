/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { lazy, Suspense } from "react";

import { RouteLoading } from "@/app/router/RouteLoading";
import type { AppRouteContribution } from "@/app/router/types";

const AssistantPage = lazy(async () => {
  const module = await import("@/modules/assistant/pages/AssistantPage");
  return { default: module.AssistantPage };
});

export const assistantRouteContribution: AppRouteContribution = {
  moduleId: "assistant",
  routes: [
    {
      path: "account/assistant",
      handle: {
        assistant: { pageId: "account.assistant" },
        console: {
          descriptionKey: "globalAssistant.description",
          menuKey: "account",
          titleKey: "globalAssistant.title",
        },
      },
      element: (
        <Suspense fallback={<RouteLoading />}>
          <AssistantPage />
        </Suspense>
      ),
    },
  ],
};
