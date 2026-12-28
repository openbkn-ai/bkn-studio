/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { CypherReferenceTexts } from "@/modules/knowledge-network/cypher/cypher-reference";

/** The syntax reference's text; `notes` line up with each section's examples ("" for none). */
export const cypherReferenceZhCN: CypherReferenceTexts = [
  {
    title: "查询结构",
    rules: [
      "MATCH 模式 [WHERE 条件] RETURN 返回项 [ORDER BY …] [SKIP n] [LIMIT n]；可以用 WITH ['a', 'b'] AS codes 开头定义常量，供后面的条件使用。SKIP 和 LIMIT 可以写整数，也可以写 $参数（如 LIMIT $n），参数须为非负整数。",
      "只读：必须有 RETURN；不能 CREATE、MERGE、SET、DELETE、REMOVE。",
      "不写 LIMIT 时最多返回 1000 行，返回满时状态栏会提示可能还有更多；LIMIT 上限 10000；一条查询最多 8 条关系、9 个节点。",
    ],
    notes: ["", "开头定义常量"],
  },
  {
    title: "节点与关系",
    rules: [
      "节点写成 (变量:对象类)，对象类用 id；含 - 等特殊字符时用反引号，如 (a:`my-type`)。节点第一次出现必须写对象类，可带内联属性 {prop: value}。",
      "关系写成 -[r:关系类]->、<-[r:关系类]- 或无向 -[r:关系类]-，必须写关系类；可用 | 写多个，如 -[r:关系类A|关系类B]->，匹配其中任一：按每个关系类各查一遍再合起来，两端同时有两种关系算两行，聚合、排序和 LIMIT 作用于整体，r 是这一行实际匹配上的那种关系；OPTIONAL MATCH 里一个都没匹配上才出空行。关系类可以同名：按名称写时取连接两端对象类、且符合箭头方向的那一个，同名又都连得上时报歧义，改用关系类 id。给关系起变量名并在 RETURN 里返回，图上才有连线。",
      "多条路径用逗号并列或写多个 MATCH，同名变量指同一个节点；不共享变量的路径会两两组合。有两部分既没连起来、又都没有任何条件时会被拒，请用关系类或 a.code = b.code 这类相等条件连起来，或给其中一边加条件。",
      "OPTIONAL MATCH 写一条关系，把一个新节点挂到前面已经找到的节点上：匹配不到时这一行保留，新节点为空。它引入的节点不能再被后面的 MATCH 或 WHERE 要求。它自己的 WHERE 只决定匹配到什么，不去掉行，也可以写前面已经找到的节点。",
    ],
    notes: [
      "",
      "内联属性定位一个对象",
      "一条连续的路径，关系都带变量",
      "逗号并列的两条路径",
      "没有关联的 a 也会返回，n 为 0",
      "关系是两种关系类中的任一种",
    ],
  },
  {
    title: "WHERE 条件",
    rules: [
      "比较：= <> < <= > >=；不等于写 <>（!= 也接受）。两边可以都是属性，如 a.x <> a.y，也可以写算术，如 a.amount * a.rate > 100。",
      "IN 后面是列表：a.code IN ['A', 'B']，或用参数 IN $list；列表为空时 IN 不匹配任何行，NOT … IN 匹配所有行。",
      "字符串：STARTS WITH、CONTAINS、ENDS WITH，只用于字符串属性，按字面子串匹配，% 和 _ 不是通配符。",
      "空值：IS NULL、IS NOT NULL；不能写 = null。",
      "可选条件：($code IS NULL OR a.code = $code)，$code 有值时按它过滤，传 null 或不传时这个条件不生效；可以写在 MATCH、OPTIONAL MATCH 和 WITH 的 WHERE 里，不能只写 WHERE $code IS NULL。",
      "组合：AND、OR、NOT 和括号；不支持 XOR。日期写 date('2026-08-13')；和日期、时间戳属性比较时也可以直接写字符串 '2026-08-13' 或 '2026-08-13T09:30:00'，其他格式（如 '2026/08/13'）会报错。",
      "日期的年、月、日：a.date.year、a.date.month、a.date.day 得到整数，可以过滤、计算和分组；没有 year()、month() 函数，判空写日期本身（a.date IS NULL）。",
      "日期运算：a.date + duration({days: 30})、a.date - duration({weeks: 1})，单位为 weeks、days、hours、minutes、seconds，不支持月和年；duration.inDays(a.start, a.end).days 得到相差的整天数。date()、datetime() 不带参数时取查询开始的时刻。",
    ],
    notes: ["", "", "", "按月统计"],
  },
  {
    title: "RETURN、聚合与排序",
    rules: [
      "可以返回节点、关系、属性（a.name），用 AS 起别名；条件也能作为一列，值为 true、false 或空。",
      "聚合：count(*)、count(x)、count(DISTINCT a.p)、sum、avg、min、max。count(r) 统计关系条数（OPTIONAL MATCH 里没找到的行不计），count(DISTINCT r) 按两端对象去重。没有 GROUP BY，按 RETURN 里的其余列自动分组。",
      "collect(x) 把每组收成列表，{k: v} 构造映射；collect 不能和 count、sum 等聚合同时返回，计数请单独查。",
      "算术 + - * / %：两个整数相除会被拒，要小数时一边乘 1.0；% 只用于整数。",
      "CASE WHEN … THEN … ELSE … END 和 coalesce(a, b)：各分支要么都是数字，要么都不是。",
      "标量函数：round(x)、round(x, 2)、abs(x)、toInteger(x)（向零截断）、toFloat(x)、toUpper(s)、toLower(s)、toString(x)，能写在 CASE 能写的地方；toUpper、toLower、toString 还能写在 STARTS WITH、ENDS WITH、CONTAINS 的左侧，如 toLower(a.name) CONTAINS 'bra'，用来不区分大小写。数值（包括 decimal 和对它的 sum()）以数字返回。",
      "DISTINCT 和 ORDER BY 只用于属性、聚合或返回列，不用于节点和关系本身；节点和关系本来就按身份去重。聚合或 DISTINCT 之后只能按返回的值排序。",
      "UNION ALL 把几段查询的结果接在一起，UNION 还会去掉重复的行，两者不能混用：每段返回同样的列（名称和顺序一致，用 AS 对齐），可以各带 ORDER BY、LIMIT，只能返回值，不能返回节点、关系和 collect。",
    ],
    notes: ["", "", "CASE 分类计数和算术比例", "", "UNION ALL 并列两段计数"],
  },
  {
    title: "WITH",
    rules: [
      "聚合后过滤：放在所有 MATCH 之后，如 WITH a, count(*) AS n WHERE n > 100，再 RETURN；WITH 的 WHERE 里也可以写 IN 和字符串匹配。后面可以再接 WITH 计算和过滤。",
      "对分组再统计：聚合的 WITH 之后，RETURN 或下一个 WITH 可以再聚合一次，其余返回的列是第二层的分组键，如 WITH a.region AS region, a, count(b) AS n，再 RETURN region, avg(n) AS mean；只写聚合时返回一行。此时不能返回整个节点，请返回它的属性。",
      "只留前几行：WITH 可以写 ORDER BY … LIMIT n，后面的过滤、聚合和 MATCH 只看留下的行；WITH DISTINCT 去掉重复的行。",
      "WITH 之后，RETURN 可以直接返回传下来的节点，例如把过滤后的分组画成虚拟边。",
      "把一个属性的值传给下一个 MATCH：WITH DISTINCT a.p AS v（或 collect(a.p) AS vs），再接 MATCH … WHERE b.q = v（或 b.q IN vs）。",
      "比较两个列表（和上一条按值过滤是两种不同的写法）：两段各自 collect 一个属性，第二个 WITH 把第一个列表传下去，并 collect 第二个列表；RETURN 只写 size(l1)、size(l2) 和共有元素个数 size([x IN l1 WHERE x IN l2])，返回一行，不能返回列表本身。",
      "把节点传给下一个 MATCH：WITH a, count(b) AS total，再接 MATCH (a)-…，第二段可以再聚合，RETURN 和 ORDER BY 可以用 total；查询含聚合时，用到 total 就要把它也作为单独一列返回。下一段的 WHERE 可以拿属性和 total 比较（如 c.amount > total），不能对它做算术或写 IN。下一段也可以是 OPTIONAL MATCH，没匹配到的节点仍保留（传下来的节点本身来自 OPTIONAL MATCH 时除外）；之后可以再接 WITH 和 MATCH。WITH 不聚合时，每个节点按匹配到的行数重复传下去，计数会成倍增加。按节点分组后，后面可以用它的属性和聚合值一起计算，如 WITH o, count(i) AS n RETURN o.amount - n。",
      "也可以只传值、不传节点，例如和总体平均比较：WITH avg(a.amount) AS mean，再接 MATCH (b:对象类) WHERE b.amount > mean。同时传分组键时，下一段要用相等条件对应起来（b.region = region）；下一段必须是 MATCH，不能是 OPTIONAL MATCH。",
    ],
    notes: [
      "聚合后过滤",
      "对分组再统计：每个区域的平均数量",
      "把值传给下一个 MATCH",
      "比较两个列表",
      "把节点传给下一个 MATCH，画成带数量的虚拟边",
      "只传值：找出高于平均的对象",
    ],
  },
  {
    title: "结果怎么显示",
    rules: [
      "返回节点或关系时画成图，也可以切到表格；没有节点和关系的结果只显示表格。只返回节点、没返回关系时，图上没有连线。",
      "虚拟边：每行返回 a AS source、'名称' AS relationType、b AS target，画成两端之间的橙色虚线。",
      "虚拟边的一端也可以是一个值（如 b.status AS target），画成空心虚线的值节点：同一名称下相同的值是同一个节点，节点按值归类；两端都是值的行不画边；值为空或超过 200 个字符时也不画边，只画这一行里的节点。",
      "虚拟边上的数量取同行 collect 的节点个数（如 collect({via: c}) AS evidence）、列表长度或第一个数字列；同一对节点的多行会累加。",
      "计算列：和一个节点同行返回的标量（如 count、sum）挂到该节点，在详情里查看，也可选作节点标题；多个节点时，列名写成「变量名_列名」才挂到对应节点，其余只在表格里。",
    ],
    notes: ["带数量的虚拟边", "带证据的虚拟边", "按值归类的虚拟边", "节点加计算列"],
  },
  {
    title: "执行计划",
    rules: [
      "在查询前加 EXPLAIN，或点「执行计划」：只检查和规划查询，不读数据。结果列出查询形式、节点、关系、条件、分组、返回列、排序、最多返回的行数、会读的属性和提醒。",
      "写错时的报错和改法与真正执行时相同；带 WITH、多段 MATCH 或多跳的查询，可以先看一眼计划再执行。",
      "提醒会指出：模式里有没被关系、共享节点或 a.code = b.code 这类相等条件连起来的部分（结果会两两组合）；没写 LIMIT 时最多返回 1000 行；行范围被你的访问权限收窄；collect 的证据达到 10000 行会被拒。",
      "执行计划看不出对象类的数据存在哪里：下一节里数据集上不支持的写法，执行计划照样通过，执行时才被拒。",
    ],
    notes: ["先看计划再执行"],
  },
  {
    title: "数据源",
    rules: [
      "对象类和关系类可以绑定基于同一 Catalog 内物理 SQL 表的已保存 query 或 composite 逻辑视图。例如，客户、订单及其关联关系可以各自绑定这类视图。走 SQL 路径时，查询直接回源，无需本地索引。",
      "对象类绑定的是数据集或索引（不是 SQL 数据源），或一条查询跨多个数据源时，服务端逐个对象类读取数据，再在内存里关联，只支持基础写法。",
      "可以用：MATCH、多跳、OPTIONAL MATCH、一条关系写多个关系类；WHERE；返回属性和聚合，ORDER BY、SKIP、LIMIT；WITH 聚合后过滤、按上一段的值过滤；返回节点、关系和虚拟边，和 SQL 数据源上一样画图；UNION / UNION ALL，每段各自读取；toUpper、toLower、toString 用在字符串属性上（toString 也可用在整数上）。",
      "会被拒：CASE、coalesce、其他标量函数；对分组再统计、对 WITH 的 LIMIT 留下的行继续计算、比较两个列表、把节点或多个值传给下一个 MATCH；collect；OPTIONAL MATCH 里经关联表连接两端的关系（知识库构建的网络里常见，写在 MATCH 里可以），拒绝时会点名这个关系类。",
      "数据源只能返回、不能过滤的属性（如知识库里的 JSON 字段，对象类详情里 filterable 为 false）可以返回，但写在 WHERE 或内联属性里会被拒，并点名这个属性；要比对它的值，先返回再比对。",
      "要读的数据太多或超时会被拒（ReadBudgetExceeded），超过上限时报错会写出是哪个对象类，给它加条件或 LIMIT 缩小范围。只有关系类能按键关联：只靠 a.code = b.code 这类相等条件连起来的两个节点会先全部读出再两两组合，容易超限，执行计划也不会提醒。",
    ],
    notes: ["数据集上可用：过滤、分组和排序"],
  },
  {
    title: "不支持",
    rules: [
      "引用底层表与视图属于不同 Catalog 的 SQL 逻辑视图。",
      "UNWIND、变长路径 [:R*1..3]、XOR、乘方 ^、关系属性 r.x。",
      "date() / datetime() / localdatetime()、coalesce()、日期运算里的 duration() 和 duration.inDays()、上面的标量函数、size()（只用于 WITH 收集的列表）和聚合以外的函数调用，如 sqrt()、trim()、substring()。",
      "WITH *；WITH 上只有 SKIP 没有 LIMIT，后接 MATCH 时只有 ORDER BY 没有 LIMIT；没有把节点传下去的 WITH 之后直接写 OPTIONAL MATCH；聚合里再套聚合，如 sum(count(*))，先用 WITH 给里面的聚合命名；做过聚合的 WITH 之后，在 RETURN 里写 collect。",
      "对节点或关系用 DISTINCT（RETURN DISTINCT n、collect(DISTINCT n)）、按节点或关系排序；collect 与 count、sum 等聚合同时返回。",
    ],
  },
];
