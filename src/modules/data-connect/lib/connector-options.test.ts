/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";
import BigNumber from "bignumber.js";

import {
  getConnectorOptionDefinitions,
  readConnectorOptions,
  validateConnectorOptions,
} from "./connector-options";
import { resolveConnectorFieldControl } from "./connector-template";

describe("connector option templates", () => {
  it.each(["mysql", "mariadb", "postgresql", "sqlserver", "oracle", "hana", "doris", "http"])(
    "uses structured controls for %s",
    (type) => {
      expect(getConnectorOptionDefinitions(type)?.length).toBeGreaterThan(0);
      expect(resolveConnectorFieldControl("options", "object", type)).toEqual({ kind: "options" });
    },
  );

  it("retains the JSON editor for connectors without option definitions", () => {
    expect(getConnectorOptionDefinitions("custom")).toBeUndefined();
    expect(getConnectorOptionDefinitions("constructor")).toBeUndefined();
    expect(resolveConnectorFieldControl("options", "object", "custom")).toEqual({ kind: "json" });
    expect(resolveConnectorFieldControl("other", "object", "mysql")).toEqual({ kind: "json" });
  });

  it("defines StarRocks options independently of Doris", () => {
    const starrocksOptions = getConnectorOptionDefinitions("starrocks");
    expect(starrocksOptions).not.toBe(getConnectorOptionDefinitions("doris"));
    expect(starrocksOptions?.map(({ key }) => key)).toEqual([
      "time_zone",
      "timeout",
      "readTimeout",
      "writeTimeout",
      "tls",
    ]);
  });

  it("matches canonical keys and driver-required casing", () => {
    expect(getConnectorOptionDefinitions("sqlserver")?.map((option) => option.key)).toEqual([
      "encrypt",
      "trustservercertificate",
      "hostnameincertificate",
      "connection timeout",
      "app name",
      "tlsmin",
    ]);
    expect(getConnectorOptionDefinitions("hana")?.map((option) => option.key)).toEqual([
      "tls",
      "TLSServerName",
      "timeout",
    ]);
    expect(getConnectorOptionDefinitions("oracle")?.map((option) => option.key)).toEqual([
      "ssl",
      "ssl verify",
      "timeout",
      "connect timeout",
      "connection timeout",
      "read timeout",
      "socket timeout",
      "server",
      "charset",
    ]);
    expect(getConnectorOptionDefinitions("mysql")).toBe(getConnectorOptionDefinitions("mariadb"));
  });
});

describe("validateConnectorOptions", () => {
  it("validates HTTP limits as exact positive JSON numbers without applying database timeout semantics", () => {
    expect(getConnectorOptionDefinitions("http")?.map(({ key }) => key)).toEqual([
      "timeout_seconds",
      "max_response_mib",
    ]);
    for (const key of ["timeout_seconds", "max_response_mib"]) {
      for (const value of [1, 30, new BigNumber("9007199254740993")]) {
        const options = { [key]: value };
        expect(validateConnectorOptions("http", options)).toBeUndefined();
        expect(options[key]).toBe(value);
      }
      for (const value of [
        0,
        -1,
        0.5,
        "30",
        "",
        null,
        undefined,
        true,
        new BigNumber("NaN"),
        new BigNumber("Infinity"),
      ])
        expect(validateConnectorOptions("http", { [key]: value })).toEqual({
          key,
          error: "positiveInteger",
        });
    }
  });

  it.each([undefined, null, "", "   ", {}, "{}"])(
    "accepts omitted or empty options: %j",
    (value) => {
      expect(validateConnectorOptions("mysql", value)).toBeUndefined();
    },
  );

  it.each(["null", "[]", "{invalid", [], 1, true])(
    "rejects invalid option objects: %j",
    (value) => {
      expect(validateConnectorOptions("mysql", value)).toEqual({ error: "json" });
    },
  );

  it("preserves types, explicit empty values and unknown entries without mutating them", () => {
    const options = {
      encrypt: false,
      "connection timeout": "0",
      future: { nested: [1, false, ""] },
    };
    const snapshot = JSON.stringify(options);
    expect(readConnectorOptions(options)).toBe(options);
    expect(readConnectorOptions(snapshot)).toEqual(options);
    expect(validateConnectorOptions("sqlserver", options)).toBeUndefined();
    expect(JSON.stringify(options)).toBe(snapshot);
  });

  it.each(["mysql", "mariadb", "doris", "starrocks"])(
    "accepts an omitted or non-empty time_zone for %s",
    (type) => {
      expect(validateConnectorOptions(type, {})).toBeUndefined();
      for (const value of ["", "   "]) {
        expect(validateConnectorOptions(type, { time_zone: value })).toEqual({
          key: "time_zone",
          error: "nonEmptyText",
        });
      }
      for (const value of ["+08:00", "-08:00", "Asia/Shanghai"]) {
        const options = { time_zone: value };
        expect(validateConnectorOptions(type, options)).toBeUndefined();
        expect(options.time_zone).toBe(value);
      }
      expect(validateConnectorOptions(type, { time_zone: false })).toEqual({
        key: "time_zone",
        error: "text",
      });
    },
  );

  it("preserves empty and native PostgreSQL timezone strings", () => {
    for (const value of ["", "   ", "+08:00", "-08:00", "Asia/Shanghai", "database-native-value"]) {
      const options = { timezone: value };
      expect(validateConnectorOptions("postgresql", options)).toBeUndefined();
      expect(options.timezone).toBe(value);
    }
    expect(validateConnectorOptions("postgresql", { timezone: false })).toEqual({
      key: "timezone",
      error: "text",
    });
  });

  it.each([
    ["sqlserver", { encrypt: "true" }, "boolean"],
    ["oracle", { ssl: "false" }, "boolean"],
    ["doris", { tls: "true" }, "boolean"],
    ["starrocks", { tls: "true" }, "boolean"],
    ["sqlserver", { tlsmin: "1.4" }, "enum"],
    ["postgresql", { sslmode: "unsupported" }, "enum"],
    ["mysql", { tls: "custom-profile" }, "enum"],
    ["oracle", { charset: " " }, "nonEmptyText"],
    ["hana", { TLSServerName: "db.example" }, "requiresTLS"],
    ["hana", { tls: false, TLSServerName: "db.example" }, "requiresTLS"],
  ] as const)("rejects invalid %s values: %j", (type, options, error) => {
    expect(validateConnectorOptions(type, options)?.error).toBe(error);
  });

  it("accepts legacy TLS representations, enum defaults and normalized names", () => {
    for (const tls of [true, false, "true", "false", "preferred", "skip-verify"]) {
      expect(validateConnectorOptions("mysql", { tls })).toBeUndefined();
    }
    expect(validateConnectorOptions("postgresql", { sslmode: "" })).toBeUndefined();
    expect(
      validateConnectorOptions("hana", { " tls ": " TRUE ", TLSServerName: "db.example" }),
    ).toBeUndefined();
    expect(validateConnectorOptions("sqlserver", { " Encrypt ": false })).toBeUndefined();
    expect(validateConnectorOptions("oracle", { " SSL VERIFY ": true })).toBeUndefined();
    expect(validateConnectorOptions("sqlserver", { Encrypt: false, encrypt: true })).toEqual({
      key: "encrypt",
      error: "duplicate",
    });
    expect(validateConnectorOptions("mysql", { timeout: "1s", " timeout ": "2s" })?.error).toBe(
      "duplicate",
    );
  });

  it.each(["sqlserver", "oracle", "hana", "postgresql"])(
    "checks %s integer timeout bounds while retaining string representations",
    (type) => {
      const key =
        type === "sqlserver"
          ? "connection timeout"
          : type === "postgresql"
            ? "connect_timeout"
            : "timeout";
      for (const timeout of [0, 1, 9223372036, "0", " 30 "]) {
        expect(validateConnectorOptions(type, { [key]: timeout })).toBeUndefined();
      }
      for (const timeout of [-1, 0.5, 9223372037, "", "30s", "1.5", null]) {
        expect(validateConnectorOptions(type, { [key]: timeout })?.error).toBe("seconds");
      }
    },
  );

  it("validates MySQL and Doris durations without losing units or precision", () => {
    for (const timeout of [
      "0",
      "0s",
      "-0",
      "500ms",
      "1h30m",
      ".5s",
      "1µs",
      "9223372036854775807ns",
    ]) {
      expect(validateConnectorOptions("mysql", { timeout })).toBeUndefined();
    }
    for (const timeout of ["", "-1s", "30", "1d", "1e3s", "9223372036854775808ns", 30]) {
      expect(validateConnectorOptions("mysql", { timeout })?.error).toBe("duration");
    }
    for (const timeout of ["0", "0s", "0.5ns"]) {
      expect(validateConnectorOptions("doris", { timeout })?.error).toBe("positiveDuration");
    }
    expect(
      validateConnectorOptions("doris", { timeout: "10s", readTimeout: "500ms" }),
    ).toBeUndefined();
  });

  it("distinguishes PostgreSQL session milliseconds from unit-qualified durations", () => {
    for (const statement_timeout of [0, 1.5, "0", "+1.5 ms", "2min", "2147483648s", 2147483647]) {
      expect(validateConnectorOptions("postgresql", { statement_timeout })).toBeUndefined();
    }
    for (const statement_timeout of [-1, "-1s", "1m", "2147483648ms", 2147483648, "", false]) {
      expect(validateConnectorOptions("postgresql", { statement_timeout })?.error).toBe(
        "sessionTimeout",
      );
    }
  });
});
