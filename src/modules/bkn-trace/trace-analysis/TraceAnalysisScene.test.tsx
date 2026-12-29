/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { EditorProps } from "@monaco-editor/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { TraceAnalysisScene } from "@/modules/bkn-trace/trace-analysis/TraceAnalysisScene";
import { runClientAction } from "@/shared/assistant/registry";
import {
  getReferencedPayload,
  getTechnicalTrace,
  listTechnicalTraces,
  listTechnicalSpans,
  listRootServices,
} from "@/modules/bkn-trace/trace-analysis/trace-analysis.service";
import { renderWithoutAntdStyles } from "@/test/render-without-antd-styles";

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, options?: { value?: string }) =>
      options?.value ? `${key}: ${options.value}` : key,
  }),
}));
vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ message: { error: vi.fn(), success: vi.fn() } }),
}));
vi.mock("@/modules/bkn-trace/trace-analysis/trace-analysis.service", () => ({
  getReferencedPayload: vi.fn(),
  getTechnicalTrace: vi.fn(),
  listTechnicalTraces: vi.fn(),
  listTechnicalSpans: vi.fn(),
  listRootServices: vi.fn(),
}));

vi.mock("./SpanBrowser", () => ({
  SpanBrowser: ({ onClose }: { onClose: () => void }) => (
    <div>
      <span>span-browser-open</span>
      <button onClick={onClose}>close-span-browser</button>
    </div>
  ),
}));

const writeTextMock = vi.fn().mockResolvedValue(undefined);
vi.mock("@/framework/monaco/MonacoEditor", () => ({
  MonacoEditor: ({ value }: EditorProps) => <pre data-testid="trace-code-editor">{value}</pre>,
}));

function runPageAction(actionId: string, params: Record<string, unknown>) {
  return runClientAction(
    { kind: "page_action", action_id: actionId, params },
    {
      threadId: "t",
      files: [],
      signal: new AbortController().signal,
      emit: () => undefined,
      keep: () => undefined,
    },
  );
}

describe("TraceAnalysisScene", () => {
  beforeAll(() => {
    Object.defineProperty(window, "matchMedia", {
      value: vi.fn().mockImplementation(() => ({
        addEventListener: vi.fn(),
        addListener: vi.fn(),
        matches: false,
        removeEventListener: vi.fn(),
        removeListener: vi.fn(),
      })),
      writable: true,
    });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        disconnect() {}
        observe() {}
      },
    );
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: writeTextMock },
    });
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listTechnicalTraces).mockReset();
    vi.mocked(getTechnicalTrace).mockReset();
    vi.mocked(listTechnicalSpans).mockReset();
    vi.mocked(listRootServices).mockReset();
    vi.mocked(getReferencedPayload).mockReset();
    writeTextMock.mockClear();
    window.history.replaceState({}, "", "/studio/observability/traces");
    vi.mocked(listTechnicalTraces).mockResolvedValue({
      entries: [
        {
          agentName: "Claude",
          durationMs: 667,
          questionPreview: "分析对比900-000044和900-000063两款智能球阀的BOM物料差异。",
          requestId: "req_7892c814-bd3a-45c5-83eb-6707f0279df1",
          resultPreview: "查询到 6 条 BOM 记录。",
          rootService: "user-bkn-agent-retrieval",
          rootOperation: "run_sql",
          spanCount: 0,
          spanCountStatus: "unavailable",
          startedAt: "2026-08-08T11:04:40.302897Z",
          status: "completed",
          traceId: "c2c97a9e8afd1259218a9d975ad63e91",
        },
      ],
      page: 1,
      pageSize: 20,
      partial: false,
      partialReasons: [],
      total: 1,
      truncated: false,
    });
    vi.mocked(getTechnicalTrace).mockResolvedValue({
      summary: {
        agentName: "Claude",
        durationMs: 667,
        questionPreview: "分析对比900-000044和900-000063两款智能球阀的BOM物料差异。",
        requestId: "req_7892c814-bd3a-45c5-83eb-6707f0279df1",
        resultPreview: "查询到 6 条 BOM 记录。",
        rootService: "user-bkn-agent-retrieval",
        rootOperation: "run_sql",
        spanCount: 0,
        spanCountStatus: "unavailable",
        startedAt: "2026-08-08T11:04:40.302897Z",
        status: "completed",
        traceId: "c2c97a9e8afd1259218a9d975ad63e91",
      },
      operations: [
        {
          state: "completed",
          partialReasons: ["span_unavailable"],
          receipt: { partialReasons: [], receiptId: "receipt-1", receiptStatus: "completed" },
          fact: {
            attempt: 1,
            conversationId: "conv_73fc12a00ac46933c3d8015616a1b1b3",
            finishedAt: "2026-08-08T11:04:40.970884Z",
            input: {
              byteLength: 320,
              inline: {
                resource_id: "d9qpqpco8jec73ec20tg",
                sql: "SELECT parent_material_code FROM t",
              },
              mediaType: "application/json",
              mode: "inline",
            },
            interactionId: "int_483a29806fa10fde2e45b6eede7b435e",
            operationId: "op_481d7266ea974c0d6d9e2165c9e29a43",
            output: {
              byteLength: 20,
              inline: { row_count: 6 },
              mediaType: "application/json",
              mode: "inline",
            },
            protocol: "mcp",
            requestId: "req_7892c814-bd3a-45c5-83eb-6707f0279df1",
            retryable: false,
            sourceModule: "user-bkn-agent-retrieval",
            startedAt: "2026-08-08T11:04:40.302897Z",
            status: "completed",
            toolName: "run_sql",
            traceId: "c2c97a9e8afd1259218a9d975ad63e91",
          },
        },
      ],
      graph: {
        nodes: [
          {
            durationNano: 667_000_000,
            endNano: 1_754_651_480_970_000_000,
            kind: "server",
            name: "POST /mcp/run_sql",
            serviceName: "user-bkn-agent-retrieval",
            spanId: "span-1",
            startNano: 1_754_651_480_303_000_000,
            status: "ok",
          },
          {
            durationNano: 120_000_000,
            endNano: 1_754_651_480_520_000_000,
            kind: "client",
            name: "vega.query",
            parentSpanId: "span-1",
            serviceName: "vega-backend",
            spanId: "span-2",
            startNano: 1_754_651_480_400_000_000,
            status: "ok",
          },
        ],
        partial: false,
        partialReasons: [],
      },
      partial: true,
      partialReasons: ["span_unavailable"],
    });
  });

  it("discloses display truncation and opens browsing only after explicit action", async () => {
    const detail = await vi.mocked(getTechnicalTrace).getMockImplementation()!("trace");
    detail.summary.spanCountStatus = "available";
    if (detail.graph) detail.graph.nodes = detail.graph.nodes.slice(0, 1);
    detail.partialReasons = ["trace_query_truncated", "parent_outside_display", "other_diagnostic"];
    detail.spanDisplay = {
      loadedCount: 1,
      displayLimit: 1000,
      rawRecordLimit: 1001,
      rawRecordCount: 1001,
      totalCount: 1500,
      totalAccuracy: "estimated",
      sort: "loaded_start_time_asc_span_id_asc",
      truncated: true,
      firstStartAt: null,
      lastStartAt: null,
      browseAllowed: true,
    };
    vi.mocked(getTechnicalTrace).mockResolvedValue(detail);
    vi.mocked(listTechnicalSpans).mockResolvedValue({
      traceId: "trace",
      entries: [],
      hasMore: false,
      sort: "span_id_asc",
      consistency: "live",
    });
    renderWithoutAntdStyles(<TraceAnalysisScene />);
    fireEvent.click(await screen.findByRole("button", { name: detail.summary.traceId }));
    await screen.findByText("bknTrace.traceWorkspace.spanDisplay.truncated");
    expect(screen.getByText("bknTrace.traceWorkspace.spanDisplay.loadedEstimated")).not.toBeNull();
    expect(screen.getByText(/bknTrace\.traceWorkspace\.spanDisplay\.rawRecords/)).not.toBeNull();
    expect(screen.queryByText("trace_query_truncated")).toBeNull();
    expect(screen.getByText(/other_diagnostic/)).not.toBeNull();
    expect(screen.queryByText("bknTrace.traceWorkspace.diagnostics.spanUnavailable")).toBeNull();
    expect(listTechnicalSpans).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "bknTrace.traceWorkspace.spanBrowser.title" }),
    );
    expect(await screen.findByText("span-browser-open")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "close-span-browser" }));
    expect(screen.queryByText("span-browser-open")).toBeNull();
    expect(getTechnicalTrace).toHaveBeenCalledTimes(1);
  });

  it.each(["global_trace_access_required", "legacy_span_envelope", "span_page_unavailable"])(
    "does not browse when metadata denies %s",
    async (browseReason) => {
      const detail = await vi.mocked(getTechnicalTrace).getMockImplementation()!("trace");
      detail.partialReasons = ["span_scope_unavailable"];
      detail.spanDisplay = {
        loadedCount: 0,
        displayLimit: 1000,
        rawRecordLimit: 1001,
        rawRecordCount: 0,
        totalCount: null,
        totalAccuracy: "unknown",
        sort: "loaded_start_time_asc_span_id_asc",
        truncated: false,
        firstStartAt: null,
        lastStartAt: null,
        browseAllowed: false,
        browseReason,
      };
      if (browseReason === "global_trace_access_required") {
        detail.summary.spanCountStatus = "available";
        detail.summary.spanCount = 1500;
        detail.spanDisplay.totalCount = 1500;
        detail.spanDisplay.totalAccuracy = "estimated";
      }
      vi.mocked(getTechnicalTrace).mockResolvedValue(detail);
      renderWithoutAntdStyles(<TraceAnalysisScene />);
      fireEvent.click(await screen.findByRole("button", { name: detail.summary.traceId }));
      await screen.findByText("bknTrace.traceWorkspace.spanDisplay.loadedUnknown");
      const button = screen.getByRole("button", {
        name: "bknTrace.traceWorkspace.spanBrowser.title",
      });
      expect(button).toBeDisabled();
      fireEvent.click(button);
      expect(listTechnicalSpans).not.toHaveBeenCalled();
      expect(screen.queryByText("bknTrace.traceWorkspace.spanDisplay.estimated")).toBeNull();
      expect(screen.queryByText("bknTrace.traceWorkspace.spanDisplay.loadedEstimated")).toBeNull();
      expect(screen.queryByText("bknTrace.traceWorkspace.diagnostics.spanUnavailable")).toBeNull();
    },
  );

  it.each([
    ["projection_scan_cap_reached", "listProjectionLimit", "completed"],
    ["projection_scan_cap_reached", "listProjectionLimit", "error"],
    ["unknown_future_reason", "listPartialOther", "completed"],
  ])(
    "explains list truncation without exposing %s as missing Trace data",
    async (reason, copyKey, status) => {
      vi.mocked(listTechnicalTraces).mockResolvedValue({
        entries: [{ traceId: "budget-trace", status, spanCount: 10 }],
        page: 1,
        pageSize: 20,
        partial: true,
        partialReasons: [reason],
        total: 1,
        truncated: true,
      });
      renderWithoutAntdStyles(<TraceAnalysisScene />);
      expect(await screen.findByText("bknTrace.traceWorkspace.listPartial")).toBeInTheDocument();
      expect(screen.getByText(`bknTrace.traceWorkspace.${copyKey}`)).toBeInTheDocument();
      expect(screen.queryByText(reason)).not.toBeInTheDocument();
      expect(screen.queryByText("bknTrace.traceWorkspace.partial")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "budget-trace" })).toBeInTheDocument();
      expect(screen.getByText(status)).toBeInTheDocument();
      expect(getTechnicalTrace).not.toHaveBeenCalled();
    },
  );

  it("localizes legacy truncation without inventing total metadata or enabling browsing", async () => {
    const detail = await vi.mocked(getTechnicalTrace).getMockImplementation()!("trace");
    detail.partialReasons = ["trace_query_truncated"];
    detail.summary.spanCountStatus = "available";
    vi.mocked(getTechnicalTrace).mockResolvedValue(detail);
    renderWithoutAntdStyles(<TraceAnalysisScene />);
    fireEvent.click(await screen.findByRole("button", { name: detail.summary.traceId }));
    await screen.findByText("bknTrace.traceWorkspace.spanDisplay.legacy");
    expect(screen.getByText("bknTrace.traceWorkspace.spanDisplay.unknownTotal")).not.toBeNull();
    expect(screen.queryByText("trace_query_truncated")).toBeNull();
    expect(
      screen.getByRole("button", { name: "bknTrace.traceWorkspace.spanBrowser.title" }),
    ).toBeDisabled();
  });

  it("keeps an older backend's positive available summary count explicitly estimated", async () => {
    const detail = await vi.mocked(getTechnicalTrace).getMockImplementation()!("trace");
    detail.summary.spanCountStatus = "available";
    detail.summary.spanCount = 1500;
    detail.partialReasons = ["trace_query_truncated"];
    vi.mocked(getTechnicalTrace).mockResolvedValue(detail);
    renderWithoutAntdStyles(<TraceAnalysisScene />);
    fireEvent.click(await screen.findByRole("button", { name: detail.summary.traceId }));
    await screen.findByText("bknTrace.traceWorkspace.spanDisplay.legacy");
    expect(screen.getByText("bknTrace.traceWorkspace.spanDisplay.estimated")).not.toBeNull();
    expect(screen.getByText("bknTrace.traceWorkspace.spanDisplay.loadedEstimated")).not.toBeNull();
    expect(listTechnicalSpans).not.toHaveBeenCalled();
  });

  it("loads service candidates only on explicit opening and queries only after submit", async () => {
    vi.mocked(listRootServices).mockResolvedValueOnce({
      entries: ["CanonicalService"],
      hasMore: false,
    });
    renderWithoutAntdStyles(<TraceAnalysisScene />);
    await screen.findByRole("button", { name: "c2c97a9e8afd1259218a9d975ad63e91" });
    expect(listRootServices).not.toHaveBeenCalled();
    const input = screen.getByPlaceholderText("bknTrace.traceWorkspace.filters.service");
    fireEvent.change(input, { target: { value: "can" } });
    expect(listRootServices).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "bknTrace.traceWorkspace.serviceOptions.open" }),
    ).not.toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "bknTrace.traceWorkspace.serviceOptions.open" }),
    );
    fireEvent.click(await screen.findByTitle("CanonicalService"));
    expect(listTechnicalTraces).toHaveBeenCalledTimes(1);
    expect(input).toHaveValue("CanonicalService");
    fireEvent.click(screen.getByRole("button", { name: /bknTrace.actions.query/ }));
    await waitFor(() =>
      expect(listTechnicalTraces).toHaveBeenLastCalledWith(
        expect.objectContaining({ service: "CanonicalService", page: 1 }),
      ),
    );
  });

  it("uses the standard level-three page title", async () => {
    renderWithoutAntdStyles(<TraceAnalysisScene />);

    expect(
      await screen.findByRole("heading", { level: 3, name: "bknTrace.traceAnalysis.title" }),
    ).not.toBeNull();
  });

  it("shows a request error without assigning a source state when Trace loading fails", async () => {
    vi.mocked(listTechnicalTraces).mockRejectedValueOnce(new Error("trace query unavailable"));

    renderWithoutAntdStyles(<TraceAnalysisScene />);

    expect(await screen.findByText("trace query unavailable")).not.toBeNull();
  });

  it("shows the Trace reason locally and clears it after a successful list retry", async () => {
    const reason = "to cannot be earlier than from";
    vi.mocked(listTechnicalTraces).mockRejectedValueOnce(
      Object.assign(new Error("HTTP 400"), {
        isAxiosError: true,
        response: {
          data: {
            error_code: "INVALID_ARGUMENT",
            code: "INVALID_ARGUMENT",
            message: reason,
            trace_id: "trace-list",
          },
        },
      }),
    );
    renderWithoutAntdStyles(<TraceAnalysisScene />);
    expect(await screen.findByText(reason)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "common.viewDetails" }));
    expect(screen.getByText("common.error.code: INVALID_ARGUMENT")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /bknTrace.actions.refresh/ }));
    await screen.findByRole("button", { name: "c2c97a9e8afd1259218a9d975ad63e91" });
    expect(screen.queryByText(reason)).not.toBeInTheDocument();
  });

  it("shows a detail reason without a toast and clears it before reopening", async () => {
    const reason = "Trace not found";
    vi.mocked(getTechnicalTrace).mockRejectedValueOnce(
      Object.assign(new Error("HTTP 404"), {
        isAxiosError: true,
        response: {
          data: {
            error_code: "NOT_FOUND",
            code: "NOT_FOUND",
            message: reason,
            trace_id: "trace-detail",
          },
        },
      }),
    );
    renderWithoutAntdStyles(<TraceAnalysisScene />);
    fireEvent.click(
      await screen.findByRole("button", { name: "c2c97a9e8afd1259218a9d975ad63e91" }),
    );
    expect(await screen.findByText(reason)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "bknTrace.traceWorkspace.back" }));
    expect(screen.queryByText(reason)).not.toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole("button", { name: "c2c97a9e8afd1259218a9d975ad63e91" }),
    );
    await waitFor(() => expect(getTechnicalTrace).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(reason)).not.toBeInTheDocument();
  });

  it.each(["inline", "referenced"] as const)(
    "run_code %s 输入预览代码，输出保持原始载荷",
    async (mode) => {
      const original = await vi.mocked(getTechnicalTrace).getMockImplementation()?.("trace-code");
      if (!original) throw new Error("Missing trace fixture");
      const code = String.raw`print("a\nb"); print("中文")`;
      original.operations[0].fact.toolName = "run_code";
      original.operations[0].fact.input = {
        byteLength: code.length,
        mediaType: "application/json",
        mode,
        ...(mode === "inline"
          ? { inline: { code, language: "python", timeout: 30 } }
          : { ref: "code-reference" }),
      };
      original.operations[0].fact.output = {
        byteLength: 1,
        mediaType: "application/json",
        mode: "inline",
        inline: { code: "这是执行结果，不是待执行代码" },
      };
      vi.mocked(getTechnicalTrace).mockResolvedValue(original);
      vi.mocked(getReferencedPayload).mockResolvedValue({ code, language: "python", timeout: 30 });
      renderWithoutAntdStyles(<TraceAnalysisScene />);
      fireEvent.click(await screen.findByRole("button", { name: original.summary.traceId }));
      fireEvent.click(await screen.findByRole("button", { name: /run_code/ }));
      if (mode === "referenced") {
        expect(screen.queryByTestId("trace-code-editor")).toBeNull();
        fireEvent.click(
          screen.getByRole("button", { name: "bknTrace.traceWorkspace.loadReferencedPayload" }),
        );
      }
      expect((await screen.findByTestId("trace-code-editor")).textContent).toBe(code);
      fireEvent.click(screen.getByRole("tab", { name: "bknTrace.traceWorkspace.output" }));
      expect(screen.getByText(/这是执行结果/)).toBeInTheDocument();
      expect(
        within(
          screen.getByRole("tabpanel", { name: "bknTrace.traceWorkspace.output" }),
        ).queryByTestId("trace-code-editor"),
      ).toBeNull();
      if (mode === "referenced")
        expect(getReferencedPayload).toHaveBeenCalledWith(
          "code-reference",
          original.operations[0].fact.interactionId,
        );
    },
  );

  it("opens a real technical Trace into summary, execution chain and raw detail", async () => {
    const { container } = renderWithoutAntdStyles(<TraceAnalysisScene />);
    expect(container.firstElementChild?.className).toContain("pageSurface");

    const traceLink = await screen.findByRole("button", {
      name: "c2c97a9e8afd1259218a9d975ad63e91",
    });
    expect(screen.getByText("user-bkn-agent-retrieval")).not.toBeNull();
    fireEvent.click(traceLink);

    expect(
      await screen.findByText("分析对比900-000044和900-000063两款智能球阀的BOM物料差异。"),
    ).not.toBeNull();
    expect(screen.getByText("查询到 6 条 BOM 记录。")).not.toBeNull();
    const span = screen.getByText("POST /mcp/run_sql");
    const childSpan = screen.getByText("vega.query");
    expect(screen.getByText("bknTrace.traceWorkspace.diagnostics.spanUnavailable")).not.toBeNull();
    const operationButton = screen.getByRole("button", { name: /run_sql/ });
    expect(
      span.compareDocumentPosition(operationButton) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expect(childSpan.closest("div")?.getAttribute("style")).toContain("margin-inline-start: 14px");

    fireEvent.click(operationButton);
    expect(await screen.findByText(/SELECT parent_material_code FROM t/)).not.toBeNull();
    expect(screen.queryByRole("link", { name: "bknTrace.actions.viewLogs" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /bknTrace\.traceWorkspace\.copy/ }));
    expect(writeTextMock).toHaveBeenCalledWith(
      expect.stringContaining("SELECT parent_material_code FROM t"),
    );
    fireEvent.click(screen.getByRole("tab", { name: "bknTrace.traceWorkspace.output" }));
    expect(screen.getByText(/"row_count": 6/)).not.toBeNull();
    expect(getTechnicalTrace).toHaveBeenCalledWith("c2c97a9e8afd1259218a9d975ad63e91");
    await waitFor(() => expect(listTechnicalTraces).toHaveBeenCalledTimes(1));
  });

  it("opens an exact trace from a related-log deep link", async () => {
    window.history.replaceState(
      {},
      "",
      "/studio/observability/traces?trace_id=c2c97a9e8afd1259218a9d975ad63e91",
    );

    renderWithoutAntdStyles(<TraceAnalysisScene />);

    await waitFor(() =>
      expect(getTechnicalTrace).toHaveBeenCalledWith("c2c97a9e8afd1259218a9d975ad63e91"),
    );
    expect(await screen.findByText("bknTrace.traceWorkspace.detailTitle")).not.toBeNull();
  });

  it("uses Ant Design date pickers for trace time filters", async () => {
    const { container } = renderWithoutAntdStyles(<TraceAnalysisScene />);

    await screen.findByRole("button", { name: "c2c97a9e8afd1259218a9d975ad63e91" });
    expect(screen.getByLabelText("bknTrace.traceWorkspace.filters.from")).not.toBeNull();
    expect(screen.getByLabelText("bknTrace.traceWorkspace.filters.to")).not.toBeNull();
    expect(container.querySelectorAll('input[type="datetime-local"]')).toHaveLength(0);
  });

  it("keeps the latest list response when an earlier page request finishes late", async () => {
    let resolvePageTwo!: (value: Awaited<ReturnType<typeof listTechnicalTraces>>) => void;
    const pageTwo = new Promise<Awaited<ReturnType<typeof listTechnicalTraces>>>((resolve) => {
      resolvePageTwo = resolve;
    });
    vi.mocked(listTechnicalTraces)
      .mockResolvedValueOnce({
        entries: [{ traceId: "initial", status: "completed", spanCount: 0 }],
        total: 40,
        page: 1,
        pageSize: 20,
        partial: false,
        partialReasons: [],
        truncated: false,
      })
      .mockReturnValueOnce(pageTwo)
      .mockResolvedValueOnce({
        entries: [{ traceId: "filtered", status: "completed", spanCount: 0 }],
        total: 1,
        page: 1,
        pageSize: 20,
        partial: false,
        partialReasons: [],
        truncated: false,
      });

    renderWithoutAntdStyles(<TraceAnalysisScene />);
    await screen.findByRole("button", { name: "initial" });
    fireEvent.click(screen.getByTitle("2"));
    await waitFor(() => expect(listTechnicalTraces).toHaveBeenCalledTimes(2));
    fireEvent.change(screen.getByPlaceholderText("bknTrace.traceWorkspace.filters.traceId"), {
      target: { value: "filtered" },
    });
    fireEvent.click(screen.getByRole("button", { name: /bknTrace.actions.query/ }));
    await waitFor(() => expect(listTechnicalTraces).toHaveBeenCalledTimes(3));
    expect(await screen.findByRole("button", { name: "filtered" })).not.toBeNull();

    resolvePageTwo({
      entries: [{ traceId: "stale-page-two", status: "completed", spanCount: 0 }],
      total: 40,
      page: 2,
      pageSize: 20,
      partial: false,
      partialReasons: [],
      truncated: false,
    });
    await act(async () => {
      await pageTwo;
    });
    expect(screen.queryByRole("button", { name: "stale-page-two" })).toBeNull();
    expect(screen.getByRole("button", { name: "filtered" })).not.toBeNull();
  });

  it("does not reuse a referenced payload after selecting another operation", async () => {
    vi.mocked(getTechnicalTrace).mockResolvedValue({
      summary: { traceId: "trace-referenced", status: "completed", spanCount: 0 },
      operations: ["op-a", "op-b"].map((operationId) => ({
        state: "completed",
        partialReasons: [],
        receipt: {
          partialReasons: [],
          receiptId: `receipt-${operationId}`,
          receiptStatus: "completed",
        },
        fact: {
          attempt: 1,
          conversationId: "conv-1",
          interactionId: "int-1",
          operationId,
          input: {
            byteLength: 32,
            mode: "referenced",
            ref: `artifact:${operationId}`,
            mediaType: "application/json",
          },
          protocol: "mcp",
          retryable: false,
          sourceModule: "context-loader",
          startedAt: "2026-08-08T11:04:40.302897Z",
          status: "completed",
          toolName: operationId,
          traceId: "trace-referenced",
        },
      })),
      graph: { nodes: [], partial: false, partialReasons: [] },
      partial: false,
      partialReasons: [],
    });
    vi.mocked(getReferencedPayload).mockResolvedValue({ operation: "op-a" });
    window.history.replaceState({}, "", "/studio/observability/traces?trace_id=trace-referenced");

    renderWithoutAntdStyles(<TraceAnalysisScene />);
    fireEvent.click(await screen.findByRole("button", { name: /op-a/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "bknTrace.traceWorkspace.loadReferencedPayload" }),
    );
    expect(await screen.findByText(/"operation": "op-a"/)).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /op-b/ }));
    expect(screen.queryByText(/"operation": "op-a"/)).toBeNull();
    expect(
      screen.getByRole("button", { name: "bknTrace.traceWorkspace.loadReferencedPayload" }),
    ).not.toBeNull();
  });

  it("lets the assistant filter the traces by tool and open one", async () => {
    renderWithoutAntdStyles(<TraceAnalysisScene />);
    await screen.findByRole("button", { name: "c2c97a9e8afd1259218a9d975ad63e91" });

    await act(() => runPageAction("filter_by_name", { name: "run_sql" }));
    await waitFor(() =>
      expect(vi.mocked(listTechnicalTraces).mock.calls.at(-1)?.[0]).toMatchObject({
        tool: "run_sql",
      }),
    );
    await act(() => runPageAction("open_detail", { id: "c2c97a9e8afd1259218a9d975ad63e91" }));
    await waitFor(() => expect(getTechnicalTrace).toHaveBeenCalled());

    // The form is off screen now, and the filter still reaches the list.
    await waitFor(() => expect(document.querySelector("form")).toBeNull());
    await act(() => runPageAction("filter_by_name", { name: "query_object" }));
    await waitFor(() =>
      expect(vi.mocked(listTechnicalTraces).mock.calls.at(-1)?.[0]).toMatchObject({
        tool: "query_object",
      }),
    );
  });
});
