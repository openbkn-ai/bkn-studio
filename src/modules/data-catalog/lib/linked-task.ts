/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * The query parameter a link to one task carries, such as a task notification's
 * `/task-management?tab=index-build&task_id=<id>`.
 */
export const linkedTaskParam = "task_id";

/**
 * Reads the task a link points at and forgets it once its detail closes, so a reload or the back
 * button does not open the same task again. Only the panel of the link's tab takes the task: the
 * task management tabs stay mounted once visited, and a task ID means nothing to the other tabs.
 */
export function useLinkedTaskId(tab: string) {
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedTaskId =
    searchParams.get("tab") === tab ? searchParams.get(linkedTaskParam)?.trim() || null : null;

  const forgetLinkedTask = useCallback(() => {
    setSearchParams(
      (current) => {
        if (!current.has(linkedTaskParam)) return current;
        const next = new URLSearchParams(current);
        next.delete(linkedTaskParam);
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  return { forgetLinkedTask, linkedTaskId };
}
