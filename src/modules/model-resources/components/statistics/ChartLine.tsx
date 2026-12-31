/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { EChartsOption } from "echarts";
import * as echarts from "echarts";
import { useEffect, useMemo, useRef } from "react";

import { useResolvedTheme } from "@/app/theme/theme-context";
import { CHART_COLORS } from "@/shared/charts/chart-style";

type ChartLineProps = {
  option: EChartsOption;
  onClick?: (event: echarts.ECElementEvent) => void;
};

export function ChartLine({ option, onClick }: ChartLineProps) {
  const resolvedTheme = useResolvedTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const coloured = useMemo(
    () => ({ color: [...CHART_COLORS[resolvedTheme]], ...option }),
    [option, resolvedTheme],
  );
  const optionRef = useRef(coloured);
  const onClickRef = useRef(onClick);

  optionRef.current = coloured;
  onClickRef.current = onClick;

  useEffect(() => {
    const container = containerRef.current;

    if (!container) {
      return;
    }

    const chart = echarts.init(container, resolvedTheme === "dark" ? "dark" : undefined);
    chartRef.current = chart;
    chart.setOption(optionRef.current, true);
    chart.on("click", (event) => onClickRef.current?.(event));

    const handleResize = () => {
      chartRef.current?.resize();
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      chart.dispose();
      if (chartRef.current === chart) {
        chartRef.current = null;
      }
    };
  }, [resolvedTheme]);

  useEffect(() => {
    chartRef.current?.setOption(coloured, true);
  }, [coloured]);

  return <div ref={containerRef} style={{ width: "100%", height: "100%" }} />;
}
