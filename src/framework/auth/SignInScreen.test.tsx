/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SignInScreen } from "@/framework/auth/SignInScreen";
import { clearStoredTokens, getStoredAccessToken } from "@/framework/auth/token-store";

const oauth = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    beginAutoLogin: vi.fn(() => Promise.resolve(true)),
    beginLogin: vi.fn(() => Promise.resolve()),
    canAutoStartLogin: vi.fn(() => true),
    hasSessionExpiredNotice: vi.fn(() => false),
    msUntilAutoStartAllowed: vi.fn<() => number | null>(() => null),
    reloadForSharedAuthState: vi.fn(),
    /** Stand-in for the cross-tab `storage` event; `emit` fires the release. */
    subscribeFlowLockRelease: vi.fn((onRelease: () => void) => {
      listeners.add(onRelease);
      return () => listeners.delete(onRelease);
    }),
    emitFlowLockRelease: () => {
      for (const listener of listeners) {
        listener();
      }
    },
  };
});

vi.mock("@/framework/auth/oauth", () => oauth);

vi.mock("react-i18next", async (importOriginal) => {
  const original = await importOriginal<typeof import("react-i18next")>();
  return {
    ...original,
    useTranslation: () => ({
      i18n: { language: "zh-CN", resolvedLanguage: "zh-CN" },
      t: (key: string) => key,
    }),
  };
});

/** jsdom reports "visible" by default; override per test. */
function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
}

describe("SignInScreen auto-redirect gating", () => {
  beforeEach(() => {
    oauth.beginAutoLogin.mockClear();
    oauth.beginLogin.mockClear();
    oauth.canAutoStartLogin.mockReset();
    oauth.canAutoStartLogin.mockReturnValue(true);
    oauth.msUntilAutoStartAllowed.mockReset();
    oauth.msUntilAutoStartAllowed.mockReturnValue(null);
    setVisibility("visible");
  });

  it("tells the user the session expired while sending them to sign in", () => {
    oauth.hasSessionExpiredNotice.mockReturnValueOnce(true);
    render(<SignInScreen onDevTokenSaved={vi.fn()} />);

    expect(screen.getByRole("alert")).toHaveTextContent("auth.sessionExpired");
    expect(oauth.beginAutoLogin).toHaveBeenCalledTimes(1);
  });

  it("shows no expiry notice on an ordinary sign-in", () => {
    render(<SignInScreen onDevTokenSaved={vi.fn()} />);

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the token form without auto-redirecting when configured for local development", () => {
    vi.stubEnv("VITE_DEV_TOKEN_SIGN_IN", "true");
    try {
      render(<SignInScreen onDevTokenSaved={vi.fn()} />);

      const accessToken = screen.getByRole("textbox", { name: "Access Token" });
      expect(oauth.beginAutoLogin).not.toHaveBeenCalled();
      fireEvent.change(accessToken, { target: { value: "Bearer development-test-token" } });
      fireEvent.click(screen.getByRole("button", { name: "auth.devTokenSave" }));
      expect(getStoredAccessToken()).toBe("development-test-token");
    } finally {
      clearStoredTokens();
      vi.unstubAllEnvs();
    }
  });

  it("redirects to hydra on its own when nothing else owns the flow", () => {
    render(<SignInScreen onDevTokenSaved={vi.fn()} />);

    expect(oauth.beginAutoLogin).toHaveBeenCalledTimes(1);
    expect(oauth.beginAutoLogin).toHaveBeenCalledWith(
      expect.any(String),
      "zh-CN",
      expect.any(AbortSignal),
    );
  });

  // A background tab redirecting would rewrite the browser's single login CSRF
  // cookie and break the tab the user is actually signing in on (issue #387).
  it("stays put while the tab is hidden", () => {
    setVisibility("hidden");

    render(<SignInScreen onDevTokenSaved={vi.fn()} />);

    expect(oauth.beginAutoLogin).not.toHaveBeenCalled();
  });

  it("redirects once the hidden tab is brought to the front", () => {
    setVisibility("hidden");
    render(<SignInScreen onDevTokenSaved={vi.fn()} />);
    expect(oauth.beginAutoLogin).not.toHaveBeenCalled();

    setVisibility("visible");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(oauth.beginAutoLogin).toHaveBeenCalledTimes(1);
  });

  // Side-by-side windows are never hidden, so visibilitychange never fires for
  // them — without the lock-release signal they would sit on the wait screen
  // even after the owning tab finished and the credentials became available.
  //
  // A release reaches every waiting tab at once, so they must NOT each start
  // their own flow: by then the owning tab has written the shared token cookie,
  // and reloading picks it up without another /oauth2/auth on the wire.
  it("reloads instead of racing when the owning tab releases the lock", async () => {
    oauth.canAutoStartLogin.mockReturnValue(false);
    render(<SignInScreen onDevTokenSaved={vi.fn()} />);
    expect(await screen.findByText("auth.signInOtherTabTitle")).toBeTruthy();

    oauth.canAutoStartLogin.mockReturnValue(true);
    act(() => {
      oauth.emitFlowLockRelease();
    });

    expect(oauth.reloadForSharedAuthState).toHaveBeenCalledTimes(1);
    expect(oauth.beginAutoLogin).not.toHaveBeenCalled();
  });

  it("defers to another tab's in-flight login and offers a manual takeover", async () => {
    oauth.canAutoStartLogin.mockReturnValue(false);

    render(<SignInScreen onDevTokenSaved={vi.fn()} />);

    expect(oauth.beginAutoLogin).not.toHaveBeenCalled();
    expect(await screen.findByText("auth.signInOtherTabTitle")).toBeTruthy();

    // Explicit intent wins: the user is on this tab, so it takes the flow over.
    act(() => {
      screen.getByRole("button", { name: "auth.signInButton" }).click();
    });

    expect(oauth.beginLogin).toHaveBeenCalledTimes(1);
  });

  it("recalculates the wait when another flow replaces the lock", async () => {
    vi.useFakeTimers();
    oauth.canAutoStartLogin.mockReturnValue(false);
    oauth.msUntilAutoStartAllowed.mockReturnValueOnce(100).mockReturnValue(200);
    render(<SignInScreen onDevTokenSaved={vi.fn()} />);
    expect(screen.getByText("auth.signInOtherTabTitle")).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });

    expect(oauth.msUntilAutoStartAllowed).toHaveBeenCalledTimes(2);

    oauth.canAutoStartLogin.mockReturnValue(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    expect(oauth.beginAutoLogin).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("does not retry an expired lock while the tab is hidden", async () => {
    vi.useFakeTimers();
    setVisibility("hidden");
    oauth.canAutoStartLogin.mockReturnValue(false);
    oauth.msUntilAutoStartAllowed.mockReturnValue(0);
    render(<SignInScreen onDevTokenSaved={vi.fn()} />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(oauth.msUntilAutoStartAllowed).toHaveBeenCalledTimes(1);
    expect(oauth.beginAutoLogin).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
