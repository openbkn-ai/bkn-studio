/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { EChartsType } from "echarts";
import { Fragment, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useResolvedTheme } from "@/app/theme/theme-context";
import { formatNumber } from "@/framework/i18n/format";
import type { ChartData } from "@/modules/assistant/lib/answer-blocks";
import { barStyle, CHART_COLORS, LINE_STYLE } from "@/shared/charts/chart-style";

import styles from "./answer.module.css";

/** With so few bars the figures stand on them, and there is no axis to read them from. */
const LABELLED = 7;
/** What the panel has for the names under a chart, in pixels. */
const NAMES_WIDTH = 380;
/** Months and days run from left to right; their axis leaves out what does not fit. */
const PERIOD = /^\d[\d\s./:年月日季度QWH-]*$/;

/**
 * Bars lie down when their names would not fit beside each other under them. The first few names
 * decide as if there were more, so that a chart that is still arriving rarely turns over.
 */
const liesDown = ({ kind, names }: ChartData) =>
  kind === "bar" &&
  !names.every((name) => PERIOD.test(name)) &&
  names.some((name) => {
    const width = [...name].reduce((sum, one) => sum + (one > "\u2e80" ? 12 : 7), 0);
    return width > NAMES_WIDTH / Math.max(names.length, LABELLED);
  });

/** Beside figures this many times as large, others are a flat line that says nothing. */
const TOO_FAR_APART = 5;

type Series = ChartData["series"][number];
const sizeOf = ({ values }: Series) => Math.max(...values.map((value) => Math.abs(value ?? 0)));

/** The series that have about one size together, each group on a scale of its own. */
function plotsOf(data: ChartData): ChartData[] {
  const groups: Series[][] = [];
  for (const one of data.series) {
    const near = groups.find(([first]) => {
      const [small, large] = [sizeOf(one), sizeOf(first)].sort((left, right) => left - right);
      return !small || large <= TOO_FAR_APART * small;
    });
    if (near) near.push(one);
    else groups.push([one]);
  }
  if (groups.length === 1) return [data];
  return groups.map((series) => ({
    ...data,
    title: series.map(({ name }) => name).join(", "),
    series,
  }));
}

function optionOf(data: ChartData, theme: "light" | "dark") {
  const { kind, names, series } = data;
  const lying = liesDown(data);
  const css = getComputedStyle(document.documentElement);
  const colour = (name: string) => css.getPropertyValue(`--color-${name}`).trim();
  const labelled = kind === "bar" && series.length === 1 && (lying || names.length <= LABELLED);
  const text = { color: colour("text-tertiary"), fontSize: 12 };
  const nameAxis = {
    type: "category" as const,
    data: names,
    inverse: lying,
    boundaryGap: kind === "bar",
    axisLabel: {
      ...text,
      ...(lying ? { width: 170, overflow: "truncate" as const } : { hideOverlap: true }),
      // The first and last points of a line stand on the edges of the chart.
      ...(kind === "line"
        ? {
            alignMinLabel: "left" as const,
            alignMaxLabel: "right" as const,
            showMinLabel: true,
            showMaxLabel: true,
          }
        : undefined),
    },
    axisLine: { lineStyle: { color: colour("border-strong") } },
    axisTick: { show: false },
  };
  const valueAxis = {
    type: "value" as const,
    show: !labelled,
    splitNumber: 3,
    axisLabel: {
      ...text,
      formatter: (value: number) => formatNumber(value, { notation: "compact" }),
    },
    splitLine: { lineStyle: { color: colour("border") } },
  };
  return {
    animation: false,
    color: [...CHART_COLORS[theme]],
    grid: {
      left: 2,
      right: lying ? 40 : 6,
      top: series.length > 1 ? 34 : lying ? 4 : 24,
      bottom: 2,
      containLabel: true,
    },
    legend: {
      show: series.length > 1,
      left: 0,
      top: 0,
      itemHeight: 8,
      itemWidth: 12,
      textStyle: text,
    },
    tooltip: {
      trigger: "axis" as const,
      confine: true,
      axisPointer: { type: kind === "bar" ? ("shadow" as const) : ("line" as const) },
      backgroundColor: colour("bg-raised"),
      borderColor: colour("border"),
      textStyle: { color: colour("text-primary"), fontSize: 12 },
      valueFormatter: (value: unknown) => (typeof value === "number" ? formatNumber(value) : "-"),
    },
    xAxis: lying ? valueAxis : nameAxis,
    yAxis: lying ? nameAxis : valueAxis,
    series: series.map(({ name, values }) => ({
      name,
      type: kind,
      data: values,
      ...(kind === "bar" ? barStyle(lying) : LINE_STYLE),
      showSymbol: names.length <= 12,
      label: {
        show: labelled,
        position: lying ? ("right" as const) : ("top" as const),
        color: colour("text-primary"),
        formatter: ({ value }: { value: unknown }) =>
          typeof value === "number" ? formatNumber(value, { notation: "compact" }) : "",
      },
    })),
  };
}

/** One drawing for as long as it shows: lines that arrive are added to it. */
function Plot({ data }: { data: ChartData }) {
  const theme = useResolvedTheme();
  const place = useRef<HTMLDivElement>(null);
  const [chart, setChart] = useState<EChartsType>();

  useEffect(() => {
    const element = place.current;
    if (!element) return undefined;
    let gone = false;
    let leave = () => {};
    // Large, and most answers have no chart.
    void import("echarts").then((echarts) => {
      if (gone) return;
      const made = echarts.init(element);
      const watcher = new ResizeObserver(() => made.resize());
      watcher.observe(element);
      setChart(made);
      leave = () => {
        watcher.disconnect();
        made.dispose();
      };
    });
    return () => {
      gone = true;
      leave();
    };
  }, []);

  useEffect(() => {
    chart?.setOption(optionOf(data, theme), true);
  }, [chart, data, theme]);

  return (
    <div
      aria-label={data.title}
      className={styles.plot}
      ref={place}
      role="img"
      style={
        liesDown(data)
          ? { height: 12 + data.names.length * (12 + 14 * data.series.length) }
          : undefined
      }
    />
  );
}

/** Change over time or a comparison, as the figures of the answer say it. */
export function Chart({ data }: { data: ChartData }) {
  const { t } = useTranslation();
  const [table, setTable] = useState(false);
  const plots = plotsOf(data);

  return (
    <figure className={styles.chart}>
      <figcaption>
        <b>{data.title}</b>
        <button aria-pressed={table} onClick={() => setTable(!table)} type="button">
          {t(`globalAssistant.answer.${table ? "asChart" : "asTable"}`)}
        </button>
      </figcaption>
      {table ? (
        <table>
          <thead>
            <tr>
              <th />
              {data.series.map(({ name }) => (
                <th key={name}>{name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.names.map((name, row) => (
              <tr key={row}>
                <th scope="row">{name}</th>
                {data.series.map(({ name: column, values }) => (
                  <td key={column}>{values[row] === null ? "-" : formatNumber(values[row])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        plots.map((plot, index) => (
          <Fragment key={index}>
            {/* Several have a legend that names them. */}
            {plots.length > 1 && plot.series.length === 1 ? <h6>{plot.title}</h6> : null}
            <Plot data={plot} />
          </Fragment>
        ))
      )}
    </figure>
  );
}
