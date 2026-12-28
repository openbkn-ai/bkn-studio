/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { CypherReferenceTexts } from "@/modules/knowledge-network/cypher/cypher-reference";

/** The syntax reference's text; `notes` line up with each section's examples ("" for none). */
export const cypherReferenceEnUS: CypherReferenceTexts = [
  {
    title: "Query shape",
    rules: [
      "MATCH pattern [WHERE condition] RETURN items [ORDER BY …] [SKIP n] [LIMIT n]; a query may open with WITH ['a', 'b'] AS codes to name constants for its conditions. SKIP and LIMIT take an integer or a $parameter (as in LIMIT $n) whose value is a non-negative integer.",
      "Read-only: RETURN is required; no CREATE, MERGE, SET, DELETE or REMOVE.",
      "Without LIMIT a query returns at most 1000 rows, and the status bar says when it filled them; LIMIT is capped at 10000; a query holds at most 8 relationships and 9 nodes.",
    ],
    notes: ["", "Constants up front"],
  },
  {
    title: "Nodes and relationships",
    rules: [
      "Write a node as (variable:ObjectType), by object type id; quote ids with special characters in backticks, as in (a:`my-type`). A node's first mention names its object type and may carry an inline property map {prop: value}.",
      "Write a relationship as -[r:RELATION]->, <-[r:RELATION]- or undirected -[r:RELATION]-, naming its relation type; several separated by |, as in -[r:RELATION_A|RELATION_B]->, match any of them: each is read and the rows put together, so two nodes linked under both are two rows, aggregates, sorting and LIMIT apply to all of them, and r is the relationship of the type that matched its row; in an OPTIONAL MATCH, the row stays empty only when none matches. Relation types may share a name: written by name, it resolves to the one that connects the two nodes' object types the way the arrow reads, and when two of them do, the query is refused as ambiguous, so use the relation type's id. Name it and return it, or the graph draws no line.",
      "Join paths with commas or more MATCH clauses; a variable written twice is the same node, and paths sharing no variable are combined pairwise. Two parts neither connected nor narrowed by any condition are refused: connect them with a relation type or an equality such as a.code = b.code, or add a condition to one side.",
      "OPTIONAL MATCH writes one relationship attaching one new node to a node already found: when nothing matches, the row stays and the new node is empty. What it introduces may not be required again by a later MATCH or WHERE. Its own WHERE decides what matches, not which rows stay, and may also test the nodes already found.",
    ],
    notes: [
      "",
      "An inline property finds one object",
      "One continuous path, every relationship named",
      "Two paths joined by a comma",
      "Returns every a, with n = 0 where nothing is linked",
      "A relationship of either relation type",
    ],
  },
  {
    title: "WHERE conditions",
    rules: [
      "Compare with = <> < <= > >=; not-equal is <> (!= is read as it). Both sides may be properties, as in a.x <> a.y, or arithmetic, as in a.amount * a.rate > 100.",
      "IN takes a list: a.code IN ['A', 'B'], or a parameter IN $list; over an empty list IN matches no row and NOT … IN matches every row.",
      "Strings: STARTS WITH, CONTAINS, ENDS WITH, on string properties only, matched as a literal substring; % and _ are not wildcards.",
      "Nulls: IS NULL, IS NOT NULL; never = null.",
      "Optional conditions: ($code IS NULL OR a.code = $code) filters by $code when it has a value and drops the condition when it is null or left out; it goes in the WHERE of a MATCH, an OPTIONAL MATCH or a WITH, and a WHERE of only $code IS NULL is refused.",
      "Combine with AND, OR, NOT and parentheses; no XOR. Dates are written date('2026-08-13'); against a date or timestamp property a string such as '2026-08-13' or '2026-08-13T09:30:00' works too, and any other form (such as '2026/08/13') is an error.",
      "Year, month and day: a.date.year, a.date.month and a.date.day are integers to filter, compute and group by. There is no year() or month(); test the date itself for null (a.date IS NULL).",
      "Date arithmetic: a.date + duration({days: 30}) or a.date - duration({weeks: 1}), in weeks, days, hours, minutes and seconds, not months or years; duration.inDays(a.start, a.end).days counts the whole days between two dates. date() and datetime() without an argument are the moment the query starts.",
    ],
    notes: ["", "", "", "Count by month"],
  },
  {
    title: "RETURN, aggregates and ordering",
    rules: [
      "Return nodes, relationships or properties (a.name), renamed with AS; a condition can be a column too, valued true, false or null.",
      "Aggregates: count(*), count(x), count(DISTINCT a.p), sum, avg, min, max. count(r) counts relationships (a row an OPTIONAL MATCH found nothing for is not counted), and count(DISTINCT r) counts each pair of objects once. There is no GROUP BY: aggregating groups by the other returned columns.",
      "collect(x) gathers each group into a list and {k: v} builds a map; collect cannot be returned beside count, sum and the like, so count in a query of its own.",
      "Arithmetic + - * / %: dividing two integers is refused, so multiply one side by 1.0 for a fraction; % takes integers.",
      "CASE WHEN … THEN … ELSE … END and coalesce(a, b): the branches are all numbers or all non-numbers.",
      "Scalar functions: round(x), round(x, 2), abs(x), toInteger(x) (truncated toward zero), toFloat(x), toUpper(s), toLower(s) and toString(x), wherever CASE may stand; toUpper, toLower and toString may also stand left of STARTS WITH, ENDS WITH and CONTAINS, as in toLower(a.name) CONTAINS 'bra' to ignore case. Numbers, a decimal and its sum() included, come back as numbers.",
      "DISTINCT and ORDER BY apply to properties, aggregates and returned columns, not to nodes and relationships themselves, which already group by identity. After an aggregate or DISTINCT, order only by a returned value.",
      "UNION ALL puts the rows of several queries together, and UNION also returns repeated rows once; the two are not mixed. Every part returns the same columns by name and order (align them with AS), may carry its own ORDER BY and LIMIT, and returns values only, not nodes, relationships or collect.",
    ],
    notes: [
      "",
      "",
      "CASE counts and an arithmetic share",
      "",
      "Two counts side by side with UNION ALL",
    ],
  },
  {
    title: "WITH",
    rules: [
      "Filter after aggregating: after every MATCH, as in WITH a, count(*) AS n WHERE n > 100, then RETURN; a WITH's WHERE takes IN and string predicates too. More WITHs may compute and filter.",
      "Aggregate the groups again: after a WITH that aggregates, RETURN or the next WITH may aggregate once more, grouped by the other returned columns, as in WITH a.region AS region, a, count(b) AS n, then RETURN region, avg(n) AS mean; with aggregates alone the result is one row. A whole node cannot be returned there: return its properties.",
      "Keep the first rows: a WITH may take ORDER BY … LIMIT n, and later filters, aggregates and MATCH clauses see only the rows kept; WITH DISTINCT drops repeated rows.",
      "After a WITH, RETURN may return the nodes it passed on, for instance to draw the filtered groups as derived edges.",
      "Pass one property's values to the next MATCH: WITH DISTINCT a.p AS v (or collect(a.p) AS vs), then MATCH … WHERE b.q = v (or b.q IN vs).",
      "Compare two lists (a different form from passing values to the next MATCH above): each of two stages collects one property, and the second WITH passes the first list on and collects the second; RETURN holds only size(l1), size(l2) and the shared count size([x IN l1 WHERE x IN l2]), as one row, and cannot return the lists themselves.",
      "Pass nodes on to the next MATCH: WITH a, count(b) AS total, then MATCH (a)-…, which may aggregate again, with total usable in RETURN and ORDER BY; when the query aggregates, return total as a column of its own wherever it is used. The next MATCH's WHERE may compare a property with total, as in c.amount > total, but not do arithmetic on it or use IN. The next clause may be an OPTIONAL MATCH, which keeps nodes it finds nothing for (unless the nodes passed on came from an OPTIONAL MATCH themselves); more WITH and MATCH clauses may follow. A WITH that does not aggregate passes each node on once per matched row, which multiplies the counts. After grouping by a node, a later stage may compute with its properties and the aggregates together, as in WITH o, count(i) AS n RETURN o.amount - n.",
      "Or pass values on without a node, for instance to compare with an overall average: WITH avg(a.amount) AS mean, then MATCH (b:ObjectType) WHERE b.amount > mean. With a grouping key beside them, tie the next MATCH to it by an equality (b.region = region); the next clause must be a MATCH, not an OPTIONAL MATCH.",
    ],
    notes: [
      "Filter after aggregating",
      "Aggregate the groups again: the mean count per region",
      "Pass values to the next MATCH",
      "Compare two lists",
      "Pass nodes on to the next MATCH, drawn as derived edges with a count",
      "Pass a value only: objects above the average",
    ],
  },
  {
    title: "How results show",
    rules: [
      "A result with nodes or relationships draws as a graph, with a table beside it; one without them shows as a table. Nodes returned without their relationships draw no lines.",
      "Derived edge: return a AS source, 'NAME' AS relationType, b AS target per row, drawn as an orange dashed line between the two.",
      "One end of a derived edge may be a value, such as b.status AS target, drawn as a hollow dashed value node: the same value under the same name is one node, so nodes group by value; a row whose two ends are both values draws no edge, nor does a value that is empty or longer than 200 characters; such a row draws only its nodes.",
      "Its count is the nodes collected in the row (as in collect({via: c}) AS evidence), a list's length or the first number column; rows for the same pair add up.",
      'Computed columns: scalars returned beside one node (count, sum and the like) stay with it, readable in its details and usable as its caption; with several nodes, name a column "<variable>_<name>" to attach it, the rest stay in the table.',
    ],
    notes: [
      "Derived edge with a count",
      "Derived edge with evidence",
      "Derived edge grouping by value",
      "Nodes with computed columns",
    ],
  },
  {
    title: "Plan",
    rules: [
      "Put EXPLAIN in front of a query, or click Plan, to check and plan it without reading any data. The plan lists the query's shape, nodes, relationships, conditions, grouping, columns, sorting, the most rows it returns, the properties it reads and any warnings.",
      "A query that would be refused gets the same error and fix as running it would; look at the plan of a query with WITH, several MATCH clauses or several hops before running it.",
      "Warnings point out: parts of the pattern that no relationship, shared node or equality such as a.code = b.code connects (their rows combine pairwise); at most 1000 rows without LIMIT; rows narrowed by your access policy; collect refused once its evidence reaches 10000 rows.",
      "The plan does not see where an object type's data lives: a form the next section lists as unsupported on datasets passes the plan and is refused only when run.",
    ],
    notes: ["Look at the plan before running"],
  },
  {
    title: "Data sources",
    rules: [
      "Object and relation types can use saved query or composite logical views backed by physical SQL tables in the same Catalog. For example, customers, orders and their relationship can each use one of these views. On the SQL route, Cypher queries the source without requiring a local index.",
      "When object types are bound to a dataset or an index rather than a SQL data source, or a query spans more than one data source, the server reads each object type's data and joins it in memory, so only the basic forms work.",
      "Available: MATCH, several hops, OPTIONAL MATCH, a relationship of several relation types; WHERE; returning properties and aggregates, ORDER BY, SKIP, LIMIT; WITH filtering after an aggregate and filtering by an earlier stage's values; returning nodes, relationships and derived edges, drawn as on a SQL data source; UNION / UNION ALL, each part read on its own; toUpper, toLower and toString on string properties (toString on integers too).",
      "Refused: CASE, coalesce, the other scalar functions; aggregating groups again, going on from the rows a WITH's LIMIT kept, comparing two lists, passing nodes or several values to the next MATCH; collect; in an OPTIONAL MATCH, a relation that links its ends through a link table, common in networks built from a knowledge base (it works in a MATCH), refused naming the relation type.",
      "A property the data source can return but not filter on, such as a JSON field in a knowledge base (filterable false in the object type detail), can be returned, but a WHERE or inline condition on it is refused naming the property; to compare its values, return them and compare.",
      "A read that is too large or times out is refused (ReadBudgetExceeded); over the limit, the error names the object type: narrow it with conditions or LIMIT. Only relation types join by key: two nodes connected only by an equality such as a.code = b.code are read in full and combined pairwise, which easily exceeds the limit, and the plan gives no warning for it.",
    ],
    notes: ["On a dataset: filter, group and sort"],
  },
  {
    title: "Not supported",
    rules: [
      "SQL logical views whose underlying tables belong to a different Catalog from the view.",
      "UNWIND, variable-length paths [:R*1..3], XOR, exponentiation ^, relationship properties r.x.",
      "Function calls other than date() / datetime() / localdatetime(), coalesce(), duration() and duration.inDays() in date arithmetic, the scalar functions above, size() (on a list a WITH collected) and the aggregates, such as sqrt(), trim() or substring().",
      "WITH *; SKIP without LIMIT on a WITH, and ORDER BY without LIMIT on a WITH before a MATCH; OPTIONAL MATCH straight after a WITH that passes no node on; an aggregate inside an aggregate, as in sum(count(*)): name the inner one in a WITH first; collect in RETURN after a WITH that aggregates.",
      "DISTINCT on nodes or relationships (RETURN DISTINCT n, collect(DISTINCT n)) and ordering by them; collect beside count, sum and other aggregates.",
    ],
  },
];
