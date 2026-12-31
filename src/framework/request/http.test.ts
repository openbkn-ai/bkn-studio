/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AxiosAdapter } from "axios";

import { logout } from "@/framework/auth/oauth";
import {
  AUTH_REFRESH_TIMEOUT_MS,
  http,
  renewSignIn,
  setRequestErrorHandler,
} from "@/framework/request/http";
import { transformPrecisionSafeJSONRequest } from "@/framework/request/precision-safe-json";
import { createRuntimeConfig, setRuntimeConfig } from "@/framework/runtime/config";

const adapter = vi.fn<AxiosAdapter>((config) =>
  Promise.resolve({
    config,
    data: {},
    headers: {},
    status: 200,
    statusText: "OK",
  }),
);

describe("http request headers", () => {
  beforeEach(() => {
    adapter.mockClear();
  });

  afterEach(() => {
    setRequestErrorHandler(null);
    setRuntimeConfig(createRuntimeConfig());
  });

  it.each(["from 必须是 RFC3339 时间戳", "from must be an RFC3339 timestamp"])(
    "passes the Trace reason to the global error handler: %s",
    async (reason) => {
      const notify = vi.fn();
      setRequestErrorHandler(notify);
      const rejected: AxiosAdapter = (config) =>
        Promise.reject(
          Object.assign(new Error("HTTP 400"), {
            isAxiosError: true,
            config,
            response: {
              status: 400,
              data: {
                error_code: "INVALID_ARGUMENT",
                code: "INVALID_ARGUMENT",
                message: reason,
                trace_id: "trace-list",
              },
            },
          }),
        );
      await expect(
        http.get("/agent-observability/v1/traces", { adapter: rejected }),
      ).rejects.toThrow("HTTP 400");
      expect(notify).toHaveBeenCalledWith(reason);
    },
  );

  it("sends the selected locale through the standard language header", async () => {
    setRuntimeConfig(createRuntimeConfig({ locale: "en-US" }));

    await http.get("/health", { adapter });

    const headers = adapter.mock.calls[0]?.[0].headers;
    expect(headers?.get("Accept-Language")).toBe("en-US");
    expect(headers?.get("X-Language")).toBeUndefined();
  });

  it("overwrites a caller-supplied language after the UI locale changes", async () => {
    setRuntimeConfig(createRuntimeConfig({ locale: "en-US" }));
    await http.get("/first", {
      adapter,
      headers: { "Accept-Language": "zh-CN, en-US;q=0.8" },
    });

    setRuntimeConfig(createRuntimeConfig({ locale: "zh-CN" }));
    await http.get("/second", {
      adapter,
      headers: { "Accept-Language": "en-US" },
    });

    expect(adapter.mock.calls[0]?.[0].headers?.get("Accept-Language")).toBe("en-US");
    expect(adapter.mock.calls[1]?.[0].headers?.get("Accept-Language")).toBe("zh-CN");
  });

  it("retries a precision-safe JSON request with the original body after token refresh", async () => {
    const refreshAccessToken = vi.fn().mockResolvedValue("refreshed-token");
    setRuntimeConfig(
      createRuntimeConfig({
        auth: {
          tokenManager: {
            getAccessToken: () => "expired-token",
            refreshAccessToken,
          },
        },
      }),
    );
    const sentBodies: string[] = [];
    const retryAdapter: AxiosAdapter = (config) => {
      sentBodies.push(config.data as string);
      if (sentBodies.length === 1) {
        return Promise.reject(
          Object.assign(new Error("Request failed with status code 401"), {
            config,
            isAxiosError: true,
            response: { status: 401 },
          }),
        );
      }
      return Promise.resolve({ config, data: {}, headers: {}, status: 200, statusText: "OK" });
    };

    await http.post(
      "/vega-backend/v1/resources/view-1/data",
      { need_total: true },
      {
        adapter: retryAdapter,
        headers: { "Content-Type": "application/json" },
        transformRequest: transformPrecisionSafeJSONRequest,
      },
    );

    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(sentBodies).toEqual(['{"need_total":true}', '{"need_total":true}']);
  });

  it("does not report a canceled request as a global error", async () => {
    const notify = vi.fn();
    setRequestErrorHandler(notify);
    const controller = new AbortController();
    controller.abort();
    await expect(
      http.get("/data-permission/draft", { adapter, signal: controller.signal }),
    ).rejects.toMatchObject({ code: "ERR_CANCELED" });
    expect(notify).not.toHaveBeenCalled();
  });

  it("does not notify globally when an expected request error opts out", async () => {
    const notify = vi.fn();
    setRequestErrorHandler(notify);
    const missingRoute = vi.fn<AxiosAdapter>((config) =>
      Promise.reject(
        Object.assign(new Error("Request failed with status code 404"), {
          config,
          isAxiosError: true,
          response: { status: 404 },
        }),
      ),
    );

    await expect(
      http.get("/enterprise-only", { adapter: missingRoute, skipErrorToast: true }),
    ).rejects.toThrow("Request failed with status code 404");

    expect(notify).not.toHaveBeenCalled();
    expect(missingRoute.mock.calls[0]?.[0].skipErrorToast).toBe(true);
  });

  it.each(["missing", "revoked", "rejected-after-refresh"])(
    "ends the session once when credentials are %s",
    async (failure) => {
      const onAuthFailure = vi.fn();
      const refreshAccessToken = vi.fn(() =>
        failure === "revoked"
          ? Promise.reject(new Error("invalid_grant"))
          : Promise.resolve(failure === "missing" ? null : "refreshed-token"),
      );
      setRuntimeConfig(
        createRuntimeConfig({
          auth: {
            tokenManager: {
              getAccessToken: () => "old-token",
              refreshAccessToken,
              onAuthFailure,
            },
          },
        }),
      );
      const rejected = vi.fn<AxiosAdapter>((config) =>
        Promise.reject(
          Object.assign(new Error("HTTP 401"), {
            isAxiosError: true,
            config,
            response: { status: 401 },
          }),
        ),
      );

      await expect(http.get("/safe/v1/me", { adapter: rejected })).rejects.toThrow("HTTP 401");

      expect(refreshAccessToken).toHaveBeenCalledTimes(1);
      expect(onAuthFailure).toHaveBeenCalledTimes(1);
      expect(rejected).toHaveBeenCalledTimes(failure === "rejected-after-refresh" ? 2 : 1);
    },
  );

  it("renews the sign-in once and uses the renewed token on the next request", async () => {
    let token = "old-token";
    const refreshAccessToken = vi.fn(() => {
      token = "renewed-token";
      return Promise.resolve(token);
    });
    setRuntimeConfig(
      createRuntimeConfig({
        auth: { tokenManager: { getAccessToken: () => token, refreshAccessToken } },
      }),
    );

    await renewSignIn();
    await http.get("/bkn-project/v1/projects", { adapter });

    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(adapter.mock.calls[0]?.[0].headers.get("Authorization")).toBe("Bearer renewed-token");
  });

  it("keeps the current sign-in when renewing it fails or never answers", async () => {
    const failing = vi.fn().mockRejectedValue(new Error("refresh refused"));
    setRuntimeConfig(
      createRuntimeConfig({
        auth: { tokenManager: { getAccessToken: () => "token", refreshAccessToken: failing } },
      }),
    );
    await expect(renewSignIn()).resolves.toBeUndefined();
    expect(failing).toHaveBeenCalledTimes(1);

    vi.useFakeTimers();
    try {
      const hanging = vi.fn(() => new Promise<string | null>(() => {}));
      setRuntimeConfig(
        createRuntimeConfig({
          auth: { tokenManager: { getAccessToken: () => "token", refreshAccessToken: hanging } },
        }),
      );
      const renewed = renewSignIn();
      await vi.advanceTimersByTimeAsync(AUTH_REFRESH_TIMEOUT_MS);
      await expect(renewed).resolves.toBeUndefined();
      expect(hanging).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ends the session when the token refresh never answers", async () => {
    vi.useFakeTimers();
    try {
      const onAuthFailure = vi.fn();
      const refreshAccessToken = vi.fn(() => new Promise<string | null>(() => {}));
      setRuntimeConfig(
        createRuntimeConfig({
          auth: {
            tokenManager: {
              getAccessToken: () => "expired-token",
              refreshAccessToken,
              onAuthFailure,
            },
          },
        }),
      );
      const rejected: AxiosAdapter = (config) =>
        Promise.reject(
          Object.assign(new Error("HTTP 401"), {
            isAxiosError: true,
            config,
            response: { status: 401 },
          }),
        );

      const request = http.get("/safe/v1/me", { adapter: rejected });
      const settled = expect(request).rejects.toThrow("HTTP 401");
      await vi.advanceTimersByTimeAsync(AUTH_REFRESH_TIMEOUT_MS);
      await settled;

      expect(refreshAccessToken).toHaveBeenCalledTimes(1);
      expect(onAuthFailure).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("handles a later 401 after logout fails while another request receives 401", async () => {
    vi.stubEnv("VITE_USE_MOCK", "false");
    document.cookie = "bkn_access_token=expired-for-logout; path=/";
    document.cookie = "bkn_refresh_token=refresh-for-logout; path=/";
    const runtime = createRuntimeConfig();
    setRuntimeConfig(runtime);
    const refresh = vi
      .spyOn(runtime.auth.tokenManager, "refreshAccessToken")
      .mockResolvedValue(null);
    const onAuthFailure = vi
      .spyOn(runtime.auth.tokenManager, "onAuthFailure")
      .mockImplementation(() => {});
    let finishLogout!: (response: Response) => void;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          finishLogout = resolve;
        }),
    );
    const rejected: AxiosAdapter = (config) =>
      Promise.reject(
        Object.assign(new Error("HTTP 401"), {
          isAxiosError: true,
          config,
          response: { status: 401 },
        }),
      );

    try {
      const leaving = logout("standalone");
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
      await expect(http.get("/safe/v1/me", { adapter: rejected })).rejects.toThrow("HTTP 401");
      expect(onAuthFailure).not.toHaveBeenCalled();

      finishLogout(new Response(null, { status: 503 }));
      await expect(leaving).rejects.toThrow("Logout revocation was not confirmed");
      expect(document.cookie).toContain("bkn_access_token=expired-for-logout");

      await expect(http.get("/safe/v1/me", { adapter: rejected })).rejects.toThrow("HTTP 401");
      expect(refresh).toHaveBeenCalledTimes(2);
      expect(onAuthFailure).toHaveBeenCalledTimes(1);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      document.cookie = "bkn_access_token=; path=/; max-age=0";
      document.cookie = "bkn_refresh_token=; path=/; max-age=0";
    }
  });

  it("shares one refresh and ends the session once for concurrent 401s", async () => {
    const onAuthFailure = vi.fn();
    let finishRefresh: (token: string | null) => void = () => {};
    const refreshAccessToken = vi.fn(
      () =>
        new Promise<string | null>((resolve) => {
          finishRefresh = resolve;
        }),
    );
    setRuntimeConfig(
      createRuntimeConfig({
        auth: {
          tokenManager: {
            getAccessToken: () => "expired-token",
            refreshAccessToken,
            onAuthFailure,
          },
        },
      }),
    );
    const rejected = vi.fn<AxiosAdapter>((config) =>
      Promise.reject(
        Object.assign(new Error("HTTP 401"), {
          isAxiosError: true,
          config,
          response: { status: 401 },
        }),
      ),
    );

    const requests = [
      http.get("/safe/v1/me", { adapter: rejected }),
      http.get("/safe/v1/me/permissions", { adapter: rejected }),
    ];
    await vi.waitFor(() => {
      expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    });
    finishRefresh(null);
    const results = await Promise.allSettled(requests);

    expect(results.map((result) => result.status)).toEqual(["rejected", "rejected"]);
    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(onAuthFailure).toHaveBeenCalledTimes(1);

    // Later 401s on the ended session neither refresh nor end it again.
    await expect(http.get("/safe/v1/me", { adapter: rejected })).rejects.toThrow("HTTP 401");
    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it("handles the expiry again once a host renews the session without a reload", async () => {
    const onAuthFailure = vi.fn();
    let accessToken = "first-session";
    const refreshAccessToken = vi.fn(() => Promise.resolve(null));
    setRuntimeConfig(
      createRuntimeConfig({
        auth: {
          tokenManager: { getAccessToken: () => accessToken, refreshAccessToken, onAuthFailure },
        },
      }),
    );
    const rejected: AxiosAdapter = (config) =>
      Promise.reject(
        Object.assign(new Error("HTTP 401"), {
          isAxiosError: true,
          config,
          response: { status: 401 },
        }),
      );

    await expect(http.get("/safe/v1/me", { adapter: rejected })).rejects.toThrow("HTTP 401");
    accessToken = "renewed-session";
    await expect(http.get("/safe/v1/me", { adapter: rejected })).rejects.toThrow("HTTP 401");

    expect(refreshAccessToken).toHaveBeenCalledTimes(2);
    expect(onAuthFailure).toHaveBeenCalledTimes(2);
  });

  it("keeps the session on an ordinary permission denial", async () => {
    const onAuthFailure = vi.fn();
    const refreshAccessToken = vi.fn();
    setRuntimeConfig(
      createRuntimeConfig({
        auth: {
          tokenManager: { getAccessToken: () => "token", refreshAccessToken, onAuthFailure },
        },
      }),
    );
    const denied: AxiosAdapter = (config) =>
      Promise.reject(
        Object.assign(new Error("HTTP 403"), {
          isAxiosError: true,
          config,
          response: { status: 403 },
        }),
      );

    await expect(http.get("/restricted", { adapter: denied })).rejects.toThrow("HTTP 403");

    expect(refreshAccessToken).not.toHaveBeenCalled();
    expect(onAuthFailure).not.toHaveBeenCalled();
  });

  it.each(["missing", "failed"])(
    "keeps a valid session when a business endpoint returns 401 and refresh is %s",
    async (refreshState) => {
      const onAuthFailure = vi.fn();
      const refreshAccessToken = vi.fn(() =>
        refreshState === "failed"
          ? Promise.reject(new Error("refresh endpoint unavailable"))
          : Promise.resolve(null),
      );
      setRuntimeConfig(
        createRuntimeConfig({
          auth: {
            tokenManager: {
              getAccessToken: () => "valid-token",
              refreshAccessToken,
              onAuthFailure,
            },
          },
        }),
      );
      const businessRequest: AxiosAdapter = (config) => {
        if (config.url === "/safe/v1/me") {
          return Promise.resolve({
            config,
            data: { id: "user-1" },
            headers: {},
            status: 200,
            statusText: "OK",
          });
        }
        return Promise.reject(
          Object.assign(new Error("Business HTTP 401"), {
            isAxiosError: true,
            config,
            response: { status: 401 },
          }),
        );
      };
      await expect(
        http.get("/bkn-backend/v1/knowledge-networks/kn-1/action-types", {
          adapter: businessRequest,
        }),
      ).rejects.toThrow("Business HTTP 401");
      expect(onAuthFailure).not.toHaveBeenCalled();
    },
  );

  it("reports the backend description when a download fails with a blob body", async () => {
    const notify = vi.fn();
    setRequestErrorHandler(notify);
    const errorBody = JSON.stringify({ description: "capability names are unavailable" });
    const failedDownload: AxiosAdapter = (config) =>
      Promise.reject(
        Object.assign(new Error("Request failed with status code 503"), {
          config,
          isAxiosError: true,
          response: {
            // jsdom's Blob has no text(), so the body a browser would read back is
            // attached here rather than left to a method the test environment lacks.
            data: Object.assign(new Blob([errorBody], { type: "application/json" }), {
              text: () => Promise.resolve(errorBody),
            }),
            status: 503,
          },
        }),
      );

    await expect(
      http.get("/bkn-backend/v1/bkns/kn-1", {
        adapter: failedDownload,
        responseType: "blob",
      }),
    ).rejects.toThrow("Request failed with status code 503");

    expect(notify).toHaveBeenCalledWith("capability names are unavailable");
  });

  it("notifies globally when a request error does not opt out", async () => {
    const notify = vi.fn();
    setRequestErrorHandler(notify);
    const missingRoute: AxiosAdapter = (config) =>
      Promise.reject(
        Object.assign(new Error("Request failed with status code 404"), {
          config,
          isAxiosError: true,
          response: { status: 404 },
        }),
      );

    await expect(http.get("/enterprise-only", { adapter: missingRoute })).rejects.toThrow(
      "Request failed with status code 404",
    );

    expect(notify).toHaveBeenCalledTimes(1);
  });
});
