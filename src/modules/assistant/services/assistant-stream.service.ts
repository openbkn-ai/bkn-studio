/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { getRuntimeConfig } from "@/framework/runtime/config";
import { streamExecution, type ExecutionEvent } from "@/shared/agent-stream";

/** fetch as the signed-in user, renewing the sign-in once when it ran out. */
const signedFetch: typeof fetch = async (input, init) => {
  const { auth, locale } = getRuntimeConfig();
  const send = (token: string | null) => {
    const headers = new Headers(init?.headers);
    headers.set("Accept-Language", locale);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(input, { ...init, headers });
  };
  const response = await send(auth.tokenManager.getAccessToken());
  if (response.status !== 401) return response;
  const fresh = await auth.tokenManager.refreshAccessToken().catch(() => null);
  return fresh ? send(fresh) : response;
};

/** Sends a message, or resumes a paused run, and streams what follows. */
export function streamAssistant(
  path: string,
  body: unknown,
  signal: AbortSignal,
  onEvent: (event: ExecutionEvent) => void,
) {
  return streamExecution({
    url: `${getRuntimeConfig().apiBaseUrl}/bkn-agent/v1/me/assistant${path}`,
    fetchFn: signedFetch,
    body,
    signal,
    onEvent,
  });
}
