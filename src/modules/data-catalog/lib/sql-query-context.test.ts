/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";
import { analyzeSqlQuery } from "./sql-query-context";

describe("SQL query editor context", () => {
  it("resolves the alias in the current branch, including references after the cursor", () => {
    const sql = [
      "SELECT t2.na FROM {{base}} t1 LEFT JOIN {{orders}} AS `t2` ON t1.id = t2.id",
      "UNION ALL",
      "SELECT t2.am FROM {{archive}} t2",
    ].join("\n");
    const context = analyzeSqlQuery(sql);
    const left = sql.indexOf("t2.na") + "t2.na".length;
    const right = sql.indexOf("t2.am") + "t2.am".length;
    expect(context.fieldCompletionAt(left)).toEqual({ resourceId: "orders", start: left - 2 });
    expect(context.fieldCompletionAt(right)).toEqual({ resourceId: "archive", start: right - 2 });
    expect(context.sourcesAt(sql.indexOf("UNION"))).toEqual([]);
  });

  it("recognizes self-joins and parenthesized table groups without mixing parenthesized UNION branches", () => {
    const sql = [
      "(SELECT t2. FROM ({{employees}} AS t1 JOIN {{employees}} AS t2 ON t1.id = t2.id))",
      "UNION (SELECT t2. FROM {{archived-employees}} AS t2)",
    ].join("\n");
    const context = analyzeSqlQuery(sql);
    const left = sql.indexOf("t2.") + 3;
    const right = sql.lastIndexOf("t2.") + 3;
    expect(context.sourcesAt(left)).toEqual([
      { resourceId: "employees", alias: "t1" },
      { resourceId: "employees", alias: "t2" },
    ]);
    expect(context.fieldCompletionAt(right)).toEqual({
      resourceId: "archived-employees",
      start: right,
    });
  });

  it("ignores apparent references and branch boundaries in comments and strings", () => {
    const sql = [
      "SELECT t1. FROM {{ orders }} AS t1",
      "WHERE note = 'UNION SELECT t1. FROM {{fake}} AS t1'",
      "-- JOIN {{commented}} AS t1",
      "/* UNION SELECT t1. FROM {{other}} */",
    ].join("\n");
    const context = analyzeSqlQuery(sql);
    expect(context.references.map(({ resourceId }) => resourceId)).toEqual(["orders"]);
    expect(context.fieldCompletionAt(sql.indexOf("t1.") + 3)?.resourceId).toBe("orders");
    expect(context.fieldCompletionAt(sql.lastIndexOf("t1.") + 3)).toBeUndefined();
    expect(context.fieldCompletionAt(sql.indexOf("t1.", sql.indexOf("note")) + 3)).toBeUndefined();
  });

  it("accepts quoted aliases and does not guess when an alias is ambiguous", () => {
    const quoted = "SELECT `sales``total`. FROM {{orders}} AS `sales``total`";
    const point = quoted.indexOf(".") + 1;
    expect(analyzeSqlQuery(quoted).fieldCompletionAt(point)).toEqual({
      resourceId: "orders",
      start: point,
    });
    const ambiguous = "SELECT t2. FROM {{orders}} t2 JOIN {{customers}} T2 ON 1 = 1";
    expect(
      analyzeSqlQuery(ambiguous).fieldCompletionAt(ambiguous.indexOf(".") + 1),
    ).toBeUndefined();
  });

  it("places a JOIN after any existing join condition and before later clauses in its own branch", () => {
    const condition = "ON COALESCE(t1.id, T2.id) = T2.id AND T2.status = 'paid'";
    const fallback = "COALESCE(t1.id, 0) AS `fallback`";
    const sql =
      "SELECT t1.id, " +
      fallback +
      " FROM {{orders}} t1 INNER JOIN {{lines}} AS `T2` " +
      condition +
      " WHERE t1.id > 0\nUNION ALL SELECT id FROM {{archive}} ORDER BY id;";
    const context = analyzeSqlQuery(sql);
    expect(context.joinInsertionAt(0)).toEqual({
      offset: sql.indexOf(condition) + condition.length,
      alias: "t3",
      projections: [
        { start: sql.indexOf("t1.id"), end: sql.indexOf(","), name: "id" },
        { start: sql.indexOf(fallback), end: sql.indexOf(" FROM"), name: "fallback" },
      ],
      sources: [
        { resourceId: "orders", alias: "t1" },
        { resourceId: "lines", alias: "T2" },
      ],
    });
    expect(context.joinInsertionAt(sql.lastIndexOf("SELECT"))).toEqual({
      offset: sql.indexOf(" ORDER BY"),
      alias: "t1",
      projections: [
        {
          start: sql.lastIndexOf("SELECT") + "SELECT ".length,
          end: sql.lastIndexOf(" FROM"),
          name: "id",
        },
      ],
      sources: [{ resourceId: "archive" }],
    });
    expect(context.joinInsertionAt(sql.indexOf("UNION"))).toBeUndefined();
  });

  it("reserves subquery aliases in the enclosing relation while keeping the inner branch separate", () => {
    const sql =
      "SELECT t1.id FROM (SELECT t2.id FROM {{orders}} t2 WHERE t2.id > 0) AS t1 WHERE t1.id > 1";
    const context = analyzeSqlQuery(sql);
    expect(context.joinInsertionAt(0)).toEqual({
      offset: sql.lastIndexOf(" WHERE"),
      alias: "t2",
      projections: [{ start: sql.indexOf("t1.id"), end: sql.indexOf(" FROM"), name: "id" }],
      sources: [],
    });
    expect(context.joinInsertionAt(sql.lastIndexOf("SELECT"))).toEqual({
      offset: sql.indexOf(" WHERE"),
      alias: "t1",
      projections: [{ start: sql.indexOf("t2.id"), end: sql.lastIndexOf(" FROM"), name: "id" }],
      sources: [{ resourceId: "orders", alias: "t2" }],
    });
  });

  it("requires a source in the current branch and ignores FROM text in comments and strings", () => {
    const sql =
      "SELECT id FROM {{orders}}\nUNION ALL SELECT 'FROM {{fake}}' /* FROM {{fake}} */ FROM ";
    expect(analyzeSqlQuery(sql).joinInsertionAt(sql.length)).toBeUndefined();
    expect(analyzeSqlQuery("SELECT id FROM (").joinInsertionAt(0)).toBeUndefined();
    expect(analyzeSqlQuery("SELECT id FROM {{orders}} JOIN").joinInsertionAt(0)).toBeUndefined();
  });

  it("reports the statement end before trailing comments and a real terminator", () => {
    const query = "SELECT ';' AS punctuation FROM {{orders}}";
    for (const suffix of ["; -- another ;", "; /* ; */", " -- only a comment ;"]) {
      expect(analyzeSqlQuery(query + suffix).statementEnd).toBe(query.length);
    }
    expect(analyzeSqlQuery("-- just a comment ;").statementEnd).toBe(0);
  });
});
