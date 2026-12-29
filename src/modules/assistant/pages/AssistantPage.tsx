/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect } from "react";
import { Navigate, useSearchParams } from "react-router-dom";

import { useRuntimeConfig } from "@/framework/context/use-runtime-config";
import { openTarget } from "@/modules/assistant/lib/open-link";
import { openView } from "@/modules/assistant/lib/panel-store";

/** Where links from outside the platform lead: the panel opens at the item they name. */
export function AssistantPage() {
  const enabled = useRuntimeConfig().features?.globalAssistant;
  const [params] = useSearchParams();

  useEffect(() => {
    if (enabled && !openTarget(params)) openView("chat");
  }, [enabled, params]);

  return <Navigate replace to={enabled ? "/home" : "/account/profile"} />;
}
