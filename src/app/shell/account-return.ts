/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { DEFAULT_APP_ENTRY_PATH } from "@/app/router/app-paths";

/**
 * Where the personal centre's back button goes: the last page shown outside it in this tab.
 * The top bar, which every page with the way into the personal centre shows, notes each page;
 * a tab reloaded inside the personal centre has none, and the button goes to the app root.
 */
let lastOutside: string | null = null;

export function isAccountPath(pathname: string): boolean {
  return pathname.startsWith("/account");
}

export function noteAccountReturn(location: { hash: string; pathname: string; search: string }) {
  if (!isAccountPath(location.pathname)) {
    lastOutside = `${location.pathname}${location.search}${location.hash}`;
  }
}

export function accountReturnPath(): string {
  return lastOutside ?? DEFAULT_APP_ENTRY_PATH;
}

/** Tests only: forget the page noted last. */
export function resetAccountReturnForTesting() {
  lastOutside = null;
}
