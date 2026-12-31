/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/*
 * How bar and line charts look all over the product. Graphs of object types have colours of
 * their own, in `modules/knowledge-network/lib/graph-style`.
 */

/**
 * The colours of the series, in this order. Each theme has steps of its own that stay apart for
 * colour-blind readers; check a change with a palette validator for both surfaces.
 */
export const CHART_COLORS = {
  light: ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"],
  dark: ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"],
} as const;

/** Straight from point to point: a curve would show values that were never measured. */
export const LINE_STYLE = { lineStyle: { width: 2 }, symbolSize: 8 };

/** Bars with a rounded end, lying ones thinner: there are more of them. */
export const barStyle = (lying = false) => ({
  barMaxWidth: lying ? 18 : 24,
  itemStyle: { borderRadius: lying ? [0, 4, 4, 0] : [4, 4, 0, 0] },
});
