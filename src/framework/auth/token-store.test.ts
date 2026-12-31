/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

// @vitest-environment-options {"url":"http://localhost:8001/studio/"}

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearStoredTokens,
  getStoredAccessToken,
  getStoredIdToken,
  getStoredRefreshToken,
  storeTokens,
  subscribeAuthBroadcast,
} from "@/framework/auth/token-store";

function clearDocumentCookies() {
  for (const part of document.cookie ? document.cookie.split("; ") : []) {
    const name = part.split("=")[0];
    if (name) {
      document.cookie = `${name}=; path=/; max-age=0`;
    }
  }
}

describe("token-store", () => {
  beforeEach(() => {
    clearDocumentCookies();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    clearDocumentCookies();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("stores and reads tokens from cookies", () => {
    storeTokens({
      accessToken: " access-1 ",
      refreshToken: "refresh-1",
      idToken: "id-1",
    });

    expect(getStoredAccessToken()).toBe("access-1");
    expect(getStoredRefreshToken()).toBe("refresh-1");
    expect(getStoredIdToken()).toBe("id-1");
    expect(window.sessionStorage.getItem("bkn_access_token")).toBeNull();
  });

  it("isolates remote development gateway tokens by local port", () => {
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_DEV_AUTH_ORIGIN", "https://gateway.example.com");
    expect(window.location.port).toBe("8001");

    document.cookie = "bkn_access_token=other-access; path=/";
    document.cookie = "bkn_refresh_token=other-refresh; path=/";
    document.cookie = "bkn_id_token=other-id; path=/";
    document.cookie = "bkn_access_token_8000=separate-port; path=/";

    expect(getStoredAccessToken()).toBe("");
    expect(getStoredRefreshToken()).toBe("");
    expect(getStoredIdToken()).toBe("");

    storeTokens({
      accessToken: "local-access",
      refreshToken: "local-refresh",
      idToken: "local-id",
    });
    expect(getStoredAccessToken()).toBe("local-access");
    expect(getStoredRefreshToken()).toBe("local-refresh");
    expect(getStoredIdToken()).toBe("local-id");
    expect(document.cookie).toContain("bkn_access_token_8001=local-access");
    expect(document.cookie).toContain("bkn_refresh_token_8001=local-refresh");
    expect(document.cookie).toContain("bkn_id_token_8001=local-id");

    clearStoredTokens();
    expect(getStoredAccessToken()).toBe("");
    expect(getStoredRefreshToken()).toBe("");
    expect(getStoredIdToken()).toBe("");
    expect(document.cookie).toContain("bkn_access_token=other-access");
    expect(document.cookie).toContain("bkn_refresh_token=other-refresh");
    expect(document.cookie).toContain("bkn_id_token=other-id");
    expect(document.cookie).toContain("bkn_access_token_8000=separate-port");
  });

  it("preserves production token cookie names", () => {
    vi.stubEnv("DEV", false);
    vi.stubEnv("VITE_DEV_AUTH_ORIGIN", "https://gateway.example.com");
    storeTokens({ accessToken: "production-access" });
    expect(document.cookie).toContain("bkn_access_token=production-access");
    expect(document.cookie).not.toContain("bkn_access_token_8001");
  });

  it("migrates legacy sessionStorage tokens into cookies once", () => {
    window.sessionStorage.setItem("bkn_access_token", "legacy-access");
    window.sessionStorage.setItem("bkn_refresh_token", "legacy-refresh");
    window.sessionStorage.setItem("bkn_id_token", "legacy-id");

    expect(getStoredAccessToken()).toBe("legacy-access");
    expect(getStoredRefreshToken()).toBe("legacy-refresh");
    expect(getStoredIdToken()).toBe("legacy-id");
    expect(window.sessionStorage.getItem("bkn_access_token")).toBeNull();
  });

  it("keeps existing id token when refresh omits id_token", () => {
    storeTokens({
      accessToken: "access-1",
      refreshToken: "refresh-1",
      idToken: "id-1",
    });

    storeTokens({
      accessToken: "access-2",
      refreshToken: "refresh-2",
    });

    expect(getStoredAccessToken()).toBe("access-2");
    expect(getStoredRefreshToken()).toBe("refresh-2");
    expect(getStoredIdToken()).toBe("id-1");
  });

  it("clears cookies and broadcasts logout to other tabs", () => {
    storeTokens({ accessToken: "access-1", refreshToken: "refresh-1" });

    const postMessage = vi.fn();
    vi.stubGlobal(
      "BroadcastChannel",
      class {
        postMessage = postMessage;
        addEventListener() {
          return undefined;
        }
        removeEventListener() {
          return undefined;
        }
        close() {
          return undefined;
        }
      },
    );

    clearStoredTokens();

    expect(getStoredAccessToken()).toBe("");
    expect(getStoredRefreshToken()).toBe("");
    expect(postMessage).toHaveBeenCalledWith({
      type: "logout",
      source: expect.any(String) as unknown,
    });
  });
  it("ignores its own document's logout broadcast but not another tab's", () => {
    const listeners = new Set<(event: MessageEvent) => void>();
    vi.stubGlobal(
      "BroadcastChannel",
      class {
        postMessage(data: unknown) {
          for (const listener of listeners) listener(new MessageEvent("message", { data }));
        }
        addEventListener(_type: string, listener: (event: MessageEvent) => void) {
          listeners.add(listener);
        }
        removeEventListener(_type: string, listener: (event: MessageEvent) => void) {
          listeners.delete(listener);
        }
        close() {}
      },
    );
    const onLogout = vi.fn();
    const unsubscribe = subscribeAuthBroadcast(onLogout);
    clearStoredTokens();
    expect(onLogout).not.toHaveBeenCalled();
    for (const listener of listeners) {
      listener(new MessageEvent("message", { data: { type: "logout", source: "other-tab" } }));
    }
    expect(onLogout).toHaveBeenCalledOnce();
    unsubscribe();
    expect(listeners.size).toBe(0);
  });
});
