/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect } from "react";

import { panelStore } from "./panel-store";
import { pollInterval } from "./polling";
import { loadTasks, tasksStore } from "./tasks-store";

/**
 * Keeps the task list current while the assistant is in view, whatever it shows, so that what a
 * background task changed reaches the page underneath.
 */
export function useTaskPolling(active: boolean) {
  const { error, tasks } = tasksStore.use();
  const { view, focus } = panelStore.use();

  useEffect(() => {
    if (active) void loadTasks();
  }, [active, view, focus]);

  const interval = pollInterval(active, tasks, Boolean(error));
  useEffect(() => {
    if (!interval) return undefined;
    const timer = window.setInterval(() => void loadTasks(), interval);
    return () => window.clearInterval(timer);
  }, [interval]);
}
