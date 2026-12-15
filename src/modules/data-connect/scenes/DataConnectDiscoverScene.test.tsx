/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { useState, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import taskStyles from "@/framework/ui/common/TaskDetailDrawer.module.css";
import lightStatusStyles from "@/framework/ui/common/LightStatusTag.module.css";

import { DataConnectDiscoverScene } from "./DataConnectDiscoverScene";

const listConnectorTypesMock = vi.hoisted(() => vi.fn());
vi.mock("@/modules/data-connect/services/data-connect.service", () => ({
  listDataConnectConnectorTypes: listConnectorTypesMock,
}));

const {
  appServicesMock,
  deleteTaskMock,
  deleteScheduleMock,
  getCatalogMock,
  getScheduleMock,
  listTasksMock,
  listSchedulesMock,
  triggerDiscoverMock,
  updateScheduleMock,
} = vi.hoisted(() => ({
  appServicesMock: {
    message: { error: vi.fn(), success: vi.fn() },
    modal: { confirm: vi.fn() },
    runtimeConfig: {
      currentUser: { permissions: ["catalog:task_manage", "catalog:view_detail"] },
    },
  },
  deleteTaskMock: vi.fn(),
  deleteScheduleMock: vi.fn(),
  getCatalogMock: vi.fn(),
  getScheduleMock: vi.fn(),
  listTasksMock: vi.fn(),
  listSchedulesMock: vi.fn(),
  triggerDiscoverMock: vi.fn(),
  updateScheduleMock: vi.fn(),
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => vi.fn(),
}));

vi.mock("antd", () => ({
  Dropdown: function Dropdown({
    children,
    menu,
  }: {
    children: ReactNode;
    menu: {
      items: Array<{ key: string; label: ReactNode; disabled?: boolean; onClick?: () => void }>;
      onClick?: (event: { key: string; domEvent: { stopPropagation: () => void } }) => void;
    };
  }) {
    const [open, setOpen] = useState(false);
    return (
      <div>
        <div onClick={() => setOpen(true)}>{children}</div>
        {open ? (
          <div role="menu">
            {menu.items.map((item) => (
              <button
                key={item.key}
                role="menuitem"
                disabled={item.disabled}
                onClick={(domEvent) => {
                  item.onClick?.();
                  menu.onClick?.({ key: item.key, domEvent });
                  setOpen(false);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  },

  Alert: ({
    action,
    children,
    description,
    message,
    type,
  }: {
    action?: ReactNode;
    children?: ReactNode;
    description?: ReactNode;
    message?: ReactNode;
    type?: string;
  }) => (
    <div data-alert-type={type}>
      {message}
      {description ? <div>{description}</div> : null}
      {children}
      {action}
    </div>
  ),
  Input: ({
    onChange,
    value,
  }: {
    onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void;
    value?: string;
  }) => <input onChange={onChange} value={value} />,
  Select: ({
    "aria-label": label,
    mode,
    onChange,
    options = [],
    value,
  }: {
    "aria-label"?: string;
    mode?: string;
    onChange?: (value: string | string[], option?: { label: ReactNode; value: string }) => void;
    options?: Array<{ label: ReactNode; value: string }>;
    value?: string | string[];
  }) => (
    <select
      aria-label={label}
      multiple={mode === "multiple"}
      onChange={(event) =>
        onChange?.(
          mode === "multiple"
            ? Array.from(event.currentTarget.selectedOptions, (option) => option.value)
            : event.currentTarget.value,
          options.find((option) => option.value === event.currentTarget.value),
        )
      }
      value={value}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
  Tooltip: ({ children }: { children?: ReactNode }) => children,
  Space: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Switch: () => null,
  Tabs: ({
    activeKey,
    items,
    onChange,
  }: {
    activeKey: string;
    items: Array<{ children: ReactNode; key: string; label: ReactNode }>;
    onChange: (key: string) => void;
  }) => (
    <div>
      {items.map((item) => (
        <button key={item.key} onClick={() => onChange(item.key)} type="button">
          {item.label}
        </button>
      ))}
      {items.find((item) => item.key === activeKey)?.children}
    </div>
  ),
  Tag: ({
    children,
    className,
    color,
  }: {
    children?: ReactNode;
    className?: string;
    color?: string;
  }) => (
    <span className={className} data-color={color}>
      {children}
    </span>
  ),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => appServicesMock,
}));

vi.mock("@/framework/permission/PermissionGate", () => ({
  PermissionGate: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("@/framework/ui/common/AppTable", () => ({
  AppTable: ({
    columns,
    dataSource,
    rowSelection,
  }: {
    columns: Array<{
      key?: string;
      dataIndex?: string;
      filters?: unknown[];
      render?: (
        _value: unknown,
        record: { id: string; progress?: number; status?: string },
        index: number,
      ) => ReactNode;
    }>;
    dataSource: Array<{ id: string; progress?: number; status?: string }>;
    rowSelection?: {
      onChange: (keys: string[]) => void;
      selectedRowKeys: string[];
    };
  }) => (
    <div
      data-filter-columns={columns.filter((column) => column.filters).length}
      data-testid="app-table"
    >
      {rowSelection ? (
        <>
          <output data-testid="selected-task-keys">{rowSelection.selectedRowKeys.join(",")}</output>
          <button
            onClick={() => rowSelection.onChange(dataSource[0] ? [dataSource[0].id] : [])}
            type="button"
          >
            select first task
          </button>
        </>
      ) : null}
      {dataSource.map((record, index) => (
        <div key={record.id}>
          {record.status !== undefined ? (
            columns
              .filter(
                (column) =>
                  column.dataIndex === "id" ||
                  column.dataIndex === "status" ||
                  column.dataIndex === "progress" ||
                  column.key === "actions",
              )
              .map((column) => (
                <div key={column.dataIndex ?? column.key}>
                  {column.render?.(
                    record[column.dataIndex as "id" | "progress" | "status"],
                    record,
                    index,
                  )}
                </div>
              ))
          ) : (
            <>
              {columns
                .find((column) => column.key === "lastResult")
                ?.render?.(undefined, record, index)}
              {columns.at(-1)?.render?.(undefined, record, index)}
            </>
          )}
        </div>
      ))}
    </div>
  ),
}));

vi.mock("@/framework/ui/common/AppButton", () => ({
  AppButton: ({
    "aria-label": ariaLabel,
    children,
    disabled,
    loading,
    onClick,
  }: {
    "aria-label"?: string;
    children?: ReactNode;
    disabled?: boolean;
    loading?: boolean;
    onClick?: () => void;
  }) => (
    <button aria-label={ariaLabel} disabled={disabled || loading} onClick={onClick} type="button">
      {children}
    </button>
  ),
}));

vi.mock("@/framework/ui/common/TablePaginationBar", () => ({
  TablePaginationBar: ({
    current,
    onChange,
    pageSize,
    total,
  }: {
    current: number;
    onChange: (page: number, pageSize: number) => void;
    pageSize: number;
    total: number;
  }) => (
    <nav aria-label="pagination">
      <output aria-label="current page">{current}</output>
      {total > pageSize && (
        <button onClick={() => onChange(2, pageSize)} type="button">
          page 2
        </button>
      )}
    </nav>
  ),
}));

vi.mock("@/framework/ui/common/TableSurface", () => ({
  TableSurface: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("@/modules/data-connect/components/DataConnectPageHeader", () => ({
  DataConnectPageHeader: ({ extra }: { extra?: ReactNode }) => <>{extra}</>,
}));

vi.mock("@/modules/data-connect/components/DataConnectDiscoverTaskDrawer", () => ({
  DataConnectDiscoverTaskDrawer: ({ taskId }: { taskId: string }) => (
    <output>drawer:{taskId}</output>
  ),
}));

vi.mock("@/modules/data-connect/components/DiscoverRunNowModal", () => ({
  DiscoverRunNowModal: ({
    onSubmit,
    open,
    submitting,
  }: {
    onSubmit: (strategy: "full_sync") => Promise<void>;
    open: boolean;
    submitting: boolean;
  }) =>
    open ? (
      <>
        <output>run now modal</output>
        <output data-testid="run-now-submitting">{String(submitting)}</output>
        <button onClick={() => void onSubmit("full_sync")} type="button">
          submit run now
        </button>
      </>
    ) : null,
}));

vi.mock("@/modules/data-connect/components/DiscoverScheduleFormModal", () => ({
  DiscoverScheduleFormModal: ({
    initialValue,
    onCancel,
    onSubmit,
    submitting,
  }: {
    initialValue: { expectedUpdateTime: number } | null;
    onCancel: () => void;
    onSubmit: (payload: {
      catalogId: string;
      cronExpr: string;
      enabled: boolean;
      endTime?: number;
      name: string;
      startTime?: number;
      strategy: "full_sync";
    }) => Promise<void>;
    submitting: boolean;
  }) =>
    initialValue ? (
      <>
        <output data-testid="schedule-submitting">{String(submitting)}</output>
        <button onClick={onCancel} type="button">
          cancel schedule
        </button>
        <button
          onClick={() =>
            void onSubmit({
              catalogId: "catalog-1",
              cronExpr: "0 * * * *",
              enabled: true,
              endTime: undefined,
              name: "nightly",
              startTime: undefined,
              strategy: "full_sync",
            })
          }
          type="button"
        >
          submit schedule {initialValue.expectedUpdateTime}
        </button>
      </>
    ) : null,
}));

vi.mock("@/shared/catalog", () => ({
  getCatalog: getCatalogMock,
  hasCatalogOperation: (catalog: { operations?: string[] } | null | undefined, operation: string) =>
    Boolean(catalog?.operations?.includes("*") || catalog?.operations?.includes(operation)),
}));

vi.mock("@/modules/data-connect/services/discover.service", () => ({
  createDataConnectDiscoverSchedule: vi.fn(),
  deleteDataConnectDiscoverSchedule: deleteScheduleMock,
  deleteDataConnectDiscoverTask: deleteTaskMock,
  getDataConnectDiscoverSchedule: getScheduleMock,
  listDataConnectDiscoverSchedules: listSchedulesMock,
  listDataConnectDiscoverTasks: listTasksMock,
  setDataConnectDiscoverScheduleEnabled: vi.fn(),
  triggerDataConnectDiscover: triggerDiscoverMock,
  updateDataConnectDiscoverSchedule: updateScheduleMock,
}));

const schedule = (expectedUpdateTime: number) => ({
  catalogId: "catalog-1",
  createTime: "-",
  creatorName: "-",
  cronExpr: "0 * * * *",
  enabled: true,
  endTime: "-",
  endTimeValue: Date.parse("2026-08-20T11:00:00"),
  expectedUpdateTime,
  id: "schedule-1",
  lastRun: "-",
  name: "nightly",
  nextRun: "-",
  startTime: "-",
  startTimeValue: Date.parse("2026-08-20T10:00:00"),
  strategy: "full_sync" as const,
  updateTime: "-",
  updaterName: "-",
});

const task = (catalogId: string, id: string) => ({
  catalogId,
  createTime: 100,
  id,
  progress: 100,
  queuePriority: 10,
  status: "completed" as const,
  strategy: "full_sync" as const,
  triggerType: "manual" as const,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

async function openScheduleEditor(expectedRequestCount = 1) {
  await waitFor(() => expect(listSchedulesMock).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "dataConnect.discoverTabSchedules" }));
  fireEvent.click(screen.getByRole("button", { name: "dataConnect.moreActions" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "common.edit" }));
  await waitFor(() => expect(getScheduleMock).toHaveBeenCalledTimes(expectedRequestCount));
}

describe("DataConnectDiscoverScene", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listConnectorTypesMock.mockResolvedValue([
      { type: "postgresql", supportDiscover: true, available: true, enabled: true },
    ]);
    appServicesMock.runtimeConfig.currentUser.permissions = [
      "catalog:task_manage",
      "catalog:view_detail",
    ];
    deleteScheduleMock.mockReset();
    deleteScheduleMock.mockResolvedValue(undefined);
    getScheduleMock.mockReset();
    getCatalogMock.mockResolvedValue({
      id: "catalog-1",
      name: "Orders",
      type: "physical",
      connectorType: "postgresql",
      operations: ["task_manage", "view_detail"],
    });
    updateScheduleMock.mockReset();
    deleteTaskMock.mockReset();
    triggerDiscoverMock.mockReset();
    triggerDiscoverMock.mockResolvedValue({ id: "discover-task-new" });
    listSchedulesMock.mockResolvedValue({ items: [schedule(100)], total: 1 });
    listTasksMock.mockResolvedValue({ items: [], total: 0 });
    getScheduleMock.mockResolvedValueOnce(schedule(100)).mockResolvedValue(schedule(200));
    updateScheduleMock.mockRejectedValue({
      isAxiosError: true,
      response: { status: 409 },
    });
  });

  it("shows the last trigger result separately from discovery task status", async () => {
    listSchedulesMock.mockResolvedValue({
      items: [
        {
          ...schedule(100),
          lastStatus: "failed",
          lastMessage: "Check catalog permission 原始说明",
        },
      ],
      total: 1,
    });
    render(<DataConnectDiscoverScene catalogId="catalog-1" />);
    await waitFor(() => expect(listSchedulesMock).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.discoverTabSchedules" }));
    expect(await screen.findByText("common.schedule.status.failed")).toBeInTheDocument();
    expect(screen.getByText("Check catalog permission 原始说明")).toBeInTheDocument();
  });

  it("opens the selected schedule's tasks and lets the user clear its scope", async () => {
    render(<DataConnectDiscoverScene catalogId="catalog-1" />);
    await waitFor(() => expect(listSchedulesMock).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.discoverTabSchedules" }));
    expect(screen.queryByRole("menuitem")).toBeNull();
    expect(screen.queryByRole("button", { name: "common.edit" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.moreActions" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "dataConnect.discoverViewTasks",
      "common.edit",
      "dataConnect.discoverRunSchedule",
      "common.delete",
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: "dataConnect.discoverViewTasks" }));
    expect(screen.getByRole("button", { name: "dataConnect.discoverRunNow" })).toBeTruthy();
    await waitFor(() =>
      expect(listTasksMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ catalogId: "catalog-1", scheduleId: "schedule-1", page: 1 }),
        { skipErrorToast: true },
      ),
    );
    expect(screen.getByText("dataConnect.discoverSelectedSchedule")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.discoverClearSelection" }));
    await waitFor(() => {
      expect(listTasksMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ catalogId: "catalog-1", scheduleId: undefined }),
        { skipErrorToast: true },
      );
    });
    expect(screen.queryByText("dataConnect.discoverSelectedSchedule")).toBeNull();
    expect(getScheduleMock).not.toHaveBeenCalled();
    expect(triggerDiscoverMock).not.toHaveBeenCalled();
  });

  it("keeps other schedule actions available while a run request is pending", async () => {
    const run = deferred<{ id: string }>();
    triggerDiscoverMock.mockReturnValueOnce(run.promise);
    render(<DataConnectDiscoverScene catalogId="catalog-1" />);
    await waitFor(() => expect(listSchedulesMock).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.discoverTabSchedules" }));
    const trigger = screen.getByRole("button", { name: "dataConnect.moreActions" });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitem", { name: "dataConnect.discoverRunSchedule" }));
    const confirmation = appServicesMock.modal.confirm.mock.calls.at(-1)?.[0] as {
      onOk: () => Promise<void>;
    };
    let completion: Promise<void>;
    act(() => {
      completion = confirmation.onOk();
    });
    try {
      expect(trigger).toBeEnabled();
      fireEvent.click(trigger);
      expect(
        screen.getByRole("menuitem", { name: "dataConnect.discoverRunSchedule" }),
      ).toBeDisabled();
      for (const name of ["dataConnect.discoverViewTasks", "common.edit", "common.delete"]) {
        expect(screen.getByRole("menuitem", { name })).toBeEnabled();
      }
      fireEvent.click(screen.getByRole("menuitem", { name: "common.edit" }));
      await waitFor(() => expect(getScheduleMock).toHaveBeenCalledWith("schedule-1"));
    } finally {
      await act(async () => {
        run.resolve({ id: "discover-task-new" });
        await completion;
      });
    }
    expect(triggerDiscoverMock).toHaveBeenCalledTimes(1);
  });

  it("hides schedule management menu items without the global permission", async () => {
    appServicesMock.runtimeConfig.currentUser.permissions = ["catalog:view_detail"];
    render(<DataConnectDiscoverScene catalogId="catalog-1" />);
    await waitFor(() => expect(listSchedulesMock).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.discoverTabSchedules" }));
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.moreActions" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "dataConnect.discoverViewTasks",
    ]);
  });

  it("confirms deletion before deleting a schedule from the menu", async () => {
    render(<DataConnectDiscoverScene catalogId="catalog-1" />);
    await waitFor(() => expect(listSchedulesMock).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.discoverTabSchedules" }));
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.moreActions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "common.delete" }));
    expect(deleteScheduleMock).not.toHaveBeenCalled();
    const confirmation = appServicesMock.modal.confirm.mock.calls.at(-1)?.[0] as {
      title: string;
      okButtonProps: { danger: boolean };
      onOk: () => Promise<void>;
    };
    expect(confirmation.title).toBe("dataConnect.discoverDeleteConfirmTitle");
    expect(confirmation.okButtonProps.danger).toBe(true);
    await act(async () => {
      await confirmation.onOk();
    });
    expect(deleteScheduleMock).toHaveBeenCalledWith("schedule-1");
    expect(listSchedulesMock).toHaveBeenCalledTimes(2);
  });

  it("refreshes only the current schedule list without reloading the catalog or tasks", async () => {
    render(<DataConnectDiscoverScene catalogId="catalog-1" />);
    await waitFor(() => expect(listSchedulesMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(listTasksMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.discoverTabSchedules" }));

    fireEvent.click(screen.getByRole("button", { name: "common.refresh" }));

    await waitFor(() => expect(listSchedulesMock).toHaveBeenCalledTimes(2));
    expect(listSchedulesMock.mock.calls[1]?.[0]).toEqual(listSchedulesMock.mock.calls[0]?.[0]);
    expect(getCatalogMock).toHaveBeenCalledTimes(1);
    expect(listTasksMock).toHaveBeenCalledTimes(1);
  });

  it("opts both discover lists out of global error toasts while keeping inline failures", async () => {
    listSchedulesMock.mockRejectedValue(new Error("schedule list unavailable"));
    listTasksMock.mockRejectedValue(new Error("task list unavailable"));

    render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    await waitFor(() =>
      expect(listSchedulesMock).toHaveBeenCalledWith(
        expect.objectContaining({ catalogId: "catalog-1" }),
        { skipErrorToast: true },
      ),
    );
    await waitFor(() =>
      expect(listTasksMock).toHaveBeenCalledWith(
        expect.objectContaining({ catalogId: "catalog-1" }),
        { skipErrorToast: true },
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.discoverTabSchedules" }));
    expect(await screen.findByText("schedule list unavailable")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.discoverTabTasks" }));
    expect(await screen.findByText("task list unavailable")).toBeInTheDocument();
  });

  it("keeps discover tabs reachable without task_manage and skips protected requests", async () => {
    getCatalogMock.mockResolvedValue({
      id: "catalog-1",
      name: "Orders",
      operations: ["view_detail"],
    });

    render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    expect(await screen.findByText("dataConnect.permissionRequired")).toHaveAttribute(
      "data-alert-type",
      "warning",
    );
    expect(screen.getByRole("button", { name: "dataConnect.discoverTabTasks" })).toBeTruthy();
    const schedulesTab = screen.getByRole("button", { name: "dataConnect.discoverTabSchedules" });
    expect(schedulesTab).toBeTruthy();
    fireEvent.click(schedulesTab);
    expect(screen.getByText("dataConnect.permissionRequired")).toBeTruthy();
    expect(listTasksMock).not.toHaveBeenCalled();
    expect(listSchedulesMock).not.toHaveBeenCalled();
  });

  it.each([false, undefined])(
    "does not start discovery requests without declared support (%s)",
    async (supportDiscover) => {
      getCatalogMock.mockResolvedValue({
        id: "catalog-1",
        name: "API",
        type: "physical",
        category: "api",
        connectorType: "http",
        operations: ["task_manage", "view_detail"],
      });
      listConnectorTypesMock.mockResolvedValue([
        { type: "http", available: true, enabled: true, supportDiscover },
      ]);
      render(<DataConnectDiscoverScene catalogId="catalog-1" />);
      expect(await screen.findByText("dataConnect.discoverUnavailable")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "dataConnect.discoverRunNow" })).toBeNull();
      expect(listTasksMock).not.toHaveBeenCalled();
      expect(listSchedulesMock).not.toHaveBeenCalled();
    },
  );

  it("authorizes a direct catalog route with an exact catalog lookup", async () => {
    render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    await waitFor(() => expect(listTasksMock).toHaveBeenCalled());
    expect(getCatalogMock).toHaveBeenCalledWith("catalog-1", { skipErrorToast: true });
  });

  it("keeps the newest direct catalog authorization when lookups resolve out of order", async () => {
    const firstLookup = deferred<{
      id: string;
      name: string;
      operations: string[];
      connectorType?: string;
    }>();
    const secondLookup = deferred<{
      id: string;
      name: string;
      operations: string[];
      connectorType?: string;
    }>();
    getCatalogMock.mockImplementation((id: string) =>
      id === "catalog-1" ? firstLookup.promise : secondLookup.promise,
    );
    const view = render(<DataConnectDiscoverScene catalogId="catalog-1" />);
    await waitFor(() =>
      expect(getCatalogMock).toHaveBeenCalledWith("catalog-1", { skipErrorToast: true }),
    );

    view.rerender(<DataConnectDiscoverScene catalogId="catalog-2" />);
    await waitFor(() =>
      expect(getCatalogMock).toHaveBeenCalledWith("catalog-2", { skipErrorToast: true }),
    );
    await act(async () => {
      secondLookup.resolve({
        id: "catalog-2",
        name: "Customers",
        connectorType: "postgresql",
        operations: ["task_manage", "view_detail"],
      });
      await secondLookup.promise;
    });
    await waitFor(() =>
      expect(listTasksMock).toHaveBeenCalledWith(
        expect.objectContaining({ catalogId: "catalog-2" }),
        { skipErrorToast: true },
      ),
    );

    await act(async () => {
      firstLookup.resolve({
        id: "catalog-1",
        name: "Orders",
        operations: ["view_detail"],
      });
      await firstLookup.promise;
    });

    expect(screen.queryByText("dataConnect.permissionRequired")).toBeNull();
  });

  it("shows no permission only for a forbidden direct catalog lookup", async () => {
    getCatalogMock.mockRejectedValue(
      new AxiosError("Forbidden", undefined, undefined, undefined, {
        status: 403,
        statusText: "Forbidden",
        headers: new AxiosHeaders(),
        config: { headers: new AxiosHeaders() },
        data: {},
      }),
    );

    render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    expect(await screen.findByText("dataConnect.permissionRequired")).toBeTruthy();
    expect(listTasksMock).not.toHaveBeenCalled();
    expect(listSchedulesMock).not.toHaveBeenCalled();
  });

  it("keeps lookup failures distinct from permission denials", async () => {
    getCatalogMock.mockRejectedValue(new Error("Catalog lookup failed"));

    render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    expect(await screen.findByText("Catalog lookup failed")).toBeTruthy();
    expect(screen.queryByText("dataConnect.permissionRequired")).toBeNull();
    expect(screen.queryByRole("button", { name: "common.retry" })).toBeNull();
    expect(screen.getByText("dataConnect.loadErrorRefreshHint")).toBeTruthy();
    expect(listTasksMock).not.toHaveBeenCalled();
    expect(listSchedulesMock).not.toHaveBeenCalled();
  });

  it.each([
    ["tasks", listTasksMock],
    ["schedules", listSchedulesMock],
  ])("shows a manual refresh hint without a retry button for %s errors", async (tab, listMock) => {
    listMock.mockRejectedValue(new Error(`${tab} unavailable`));
    render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    if (tab === "schedules") {
      fireEvent.click(
        await screen.findByRole("button", { name: "dataConnect.discoverTabSchedules" }),
      );
    }

    expect(await screen.findByText(`${tab} unavailable`)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "common.retry" })).toBeNull();
    expect(screen.getByText("dataConnect.loadErrorRefreshHint")).toBeTruthy();
  });

  it("refreshes the discover schedule version after an update conflict", async () => {
    render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    await openScheduleEditor();
    fireEvent.click(screen.getByRole("button", { name: "submit schedule 100" }));

    await waitFor(() => expect(getScheduleMock).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("button", { name: "submit schedule 200" })).toBeTruthy();
  });

  it("clears the submitting state before closing a successfully saved schedule", async () => {
    updateScheduleMock.mockResolvedValue(undefined);
    render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    await openScheduleEditor();
    fireEvent.click(screen.getByRole("button", { name: "submit schedule 100" }));

    await waitFor(() => expect(updateScheduleMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.moreActions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "common.edit" }));
    await waitFor(() => expect(getScheduleMock).toHaveBeenCalledTimes(2));

    expect(screen.getByTestId("schedule-submitting").textContent).toBe("false");
  });

  it("sends cleared schedule times to the update service", async () => {
    updateScheduleMock.mockResolvedValue(undefined);
    render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    await openScheduleEditor();
    fireEvent.click(screen.getByRole("button", { name: "submit schedule 100" }));

    await waitFor(() => {
      expect(updateScheduleMock).toHaveBeenCalledWith("schedule-1", {
        catalogId: "catalog-1",
        cronExpr: "0 * * * *",
        enabled: true,
        endTime: undefined,
        expectedUpdateTime: 100,
        name: "nightly",
        startTime: undefined,
        strategy: "full_sync",
      });
    });
  });

  it("clears the submitting state when a schedule modal closes during submission", async () => {
    let resolveUpdate: (() => void) | undefined;
    updateScheduleMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveUpdate = resolve;
        }),
    );
    render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    await openScheduleEditor();
    fireEvent.click(screen.getByRole("button", { name: "submit schedule 100" }));
    await waitFor(() => expect(screen.getByTestId("schedule-submitting").textContent).toBe("true"));

    fireEvent.click(screen.getByRole("button", { name: "cancel schedule" }));
    await waitFor(() => expect(screen.queryByTestId("schedule-submitting")).toBeNull());
    resolveUpdate?.();

    fireEvent.click(screen.getByRole("button", { name: "dataConnect.moreActions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "common.edit" }));
    await waitFor(() => expect(getScheduleMock).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByTestId("schedule-submitting").textContent).toBe("false"),
    );
  });

  it("shows partial completion for exact count tasks with failures or skips", async () => {
    listTasksMock.mockResolvedValue({
      items: [
        {
          catalogId: "catalog-1",
          createTime: 100,
          id: "count-task",
          progress: 100,
          queuePriority: 20,
          status: "completed",
          strategy: "count_only",
          triggerType: "manual",
          result: {
            catalogId: "catalog-1",
            updatedCount: 1,
            failedCount: 1,
            skippedCount: 2,
            newCount: 0,
            restoredCount: 0,
            staleCount: 0,
            unchangedCount: 0,
          },
        },
      ],
      total: 1,
    });
    render(<DataConnectDiscoverScene catalogId="catalog-1" />);
    expect(await screen.findByText("dataConnect.discoverPartialCompletion")).toHaveClass(
      lightStatusStyles.warning,
    );
  });

  it("renders pending task status and progress with the neutral light style", async () => {
    listTasksMock.mockResolvedValue({
      items: [
        {
          catalogId: "catalog-1",
          createTime: 100,
          id: "discover-task-pending",
          progress: 0,
          queuePriority: 10,
          status: "pending",
          strategy: "full_sync",
          triggerType: "manual",
        },
      ],
      total: 1,
    });

    render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    const table = await screen.findByTestId("app-table");
    const status = await within(table).findByText("dataConnect.discoverTaskStatuses.pending");
    expect(status).toHaveClass(lightStatusStyles.neutral);
    expect(document.querySelector(`.${taskStyles.progressFillMuted}`)).not.toBeNull();
  });

  it("keeps task toolbar filters available when no task matches", async () => {
    render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    await waitFor(() => expect(listTasksMock).toHaveBeenCalled());
    expect(screen.getByTestId("app-table")).toHaveAttribute("data-filter-columns", "0");
    fireEvent.change(screen.getByRole("combobox", { name: "dataConnect.discoverStrategy" }), {
      target: { value: "full_sync" },
    });
    fireEvent.change(
      screen.getByRole("combobox", { name: "dataCatalog.taskManagement.sort.label" }),
      { target: { value: "finish_time:asc" } },
    );
    await waitFor(() =>
      expect(listTasksMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          catalogId: "catalog-1",
          direction: "asc",
          page: 1,
          sort: "finish_time",
          strategy: "full_sync",
        }),
        { skipErrorToast: true },
      ),
    );
  });

  it("sorts schedules by name by default and keeps the filters scoped to this connection", async () => {
    render(<DataConnectDiscoverScene catalogId="catalog-1" activeTab="schedules" />);

    await waitFor(() =>
      expect(listSchedulesMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ catalogId: "catalog-1", direction: "asc", sort: "name" }),
        { skipErrorToast: true },
      ),
    );
    fireEvent.change(screen.getByRole("combobox", { name: "dataConnect.discoverStatusFilter" }), {
      target: { value: "disabled" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "dataConnect.discoverStrategy" }), {
      target: { value: "create_only" },
    });
    fireEvent.change(
      screen.getByRole("combobox", { name: "dataCatalog.taskManagement.sort.label" }),
      { target: { value: "next_run:desc" } },
    );
    await waitFor(() =>
      expect(listSchedulesMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          catalogId: "catalog-1",
          direction: "desc",
          enabled: false,
          page: 1,
          sort: "next_run",
          strategy: "create_only",
        }),
        { skipErrorToast: true },
      ),
    );
  });

  it("clears selected tasks and task details when the catalog changes", async () => {
    listTasksMock.mockResolvedValue({
      items: [
        {
          catalogId: "catalog-1",
          createTime: 100,
          id: "discover-task-1",
          progress: 100,
          queuePriority: 10,
          status: "completed",
          strategy: "full_sync",
          triggerType: "manual",
        },
      ],
      total: 1,
    });

    const view = render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    await screen.findByText("discover-task-1");
    fireEvent.click(screen.getByRole("button", { name: "select first task" }));
    fireEvent.click(screen.getByRole("button", { name: "discover-task-1" }));
    expect(screen.getByTestId("selected-task-keys").textContent).toBe("discover-task-1");
    expect(screen.getByText("drawer:discover-task-1")).toBeTruthy();

    view.rerender(<DataConnectDiscoverScene catalogId="catalog-2" />);

    await waitFor(() => {
      expect(screen.getByTestId("selected-task-keys").textContent).toBe("");
      expect(screen.queryByText("drawer:discover-task-1")).toBeNull();
    });
  });

  it("closes the active schedule editor when the catalog changes", async () => {
    const view = render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    await openScheduleEditor();
    expect(await screen.findByRole("button", { name: "submit schedule 100" })).toBeTruthy();

    view.rerender(<DataConnectDiscoverScene catalogId="catalog-2" />);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "submit schedule 100" })).toBeNull();
    });
  });

  it("resets schedule submission state when the catalog changes", async () => {
    const update = deferred<void>();
    updateScheduleMock.mockReturnValueOnce(update.promise);
    const view = render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    await openScheduleEditor();
    fireEvent.click(screen.getByRole("button", { name: "submit schedule 100" }));
    await waitFor(() => expect(screen.getByTestId("schedule-submitting").textContent).toBe("true"));

    view.rerender(<DataConnectDiscoverScene catalogId="catalog-2" />);
    await waitFor(() => expect(screen.queryByTestId("schedule-submitting")).toBeNull());
    await openScheduleEditor(2);

    expect(screen.getByTestId("schedule-submitting").textContent).toBe("false");

    await act(async () => {
      update.resolve();
      await update.promise;
    });
  });

  it("does not trigger a schedule confirmed after the catalog changes", async () => {
    const view = render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    await waitFor(() => expect(listSchedulesMock).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.discoverTabSchedules" }));
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.moreActions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "dataConnect.discoverRunSchedule" }));
    const confirmation = appServicesMock.modal.confirm.mock.calls.at(-1)?.[0] as
      { onOk?: () => Promise<void> } | undefined;
    expect(confirmation?.onOk).toBeTypeOf("function");

    view.rerender(<DataConnectDiscoverScene catalogId="catalog-2" />);
    await waitFor(() =>
      expect(getCatalogMock).toHaveBeenCalledWith("catalog-2", { skipErrorToast: true }),
    );
    await act(async () => {
      await confirmation?.onOk?.();
    });

    expect(triggerDiscoverMock).not.toHaveBeenCalled();
  });

  it("closes the run-now modal when the catalog changes", async () => {
    const view = render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    await waitFor(() => expect(listTasksMock).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.discoverRunNow" }));
    expect(screen.getByText("run now modal")).toBeTruthy();

    view.rerender(<DataConnectDiscoverScene catalogId="catalog-2" />);

    await waitFor(() => {
      expect(screen.queryByText("run now modal")).toBeNull();
    });
  });

  it("ignores a run-now result after the catalog changes", async () => {
    const run = deferred<{ id: string }>();
    triggerDiscoverMock.mockReturnValueOnce(run.promise);
    const view = render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    await waitFor(() => expect(listTasksMock).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.discoverRunNow" }));
    fireEvent.click(screen.getByRole("button", { name: "submit run now" }));
    await waitFor(() => expect(screen.getByTestId("run-now-submitting").textContent).toBe("true"));

    view.rerender(<DataConnectDiscoverScene catalogId="catalog-2" />);
    await waitFor(() => expect(screen.queryByText("run now modal")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.discoverRunNow" }));
    expect(screen.getByTestId("run-now-submitting").textContent).toBe("false");

    await act(async () => {
      run.resolve({ id: "discover-task-stale" });
      await run.promise;
    });

    expect(screen.getByText("run now modal")).toBeTruthy();
    expect(screen.queryByText("drawer:discover-task-stale")).toBeNull();
  });

  it.each(["single", "batch"] as const)(
    "refreshes the current task query after a pending %s deletion",
    async (deletionType) => {
      const deletion = deferred<void>();
      deleteTaskMock.mockReturnValueOnce(deletion.promise);
      const scopedTask = task("catalog-1", "scheduled-task");
      const otherTask = task("catalog-1", "other-task");
      let deleted = false;
      listTasksMock.mockImplementation(({ scheduleId }: { scheduleId?: string }) => {
        const items = scheduleId ? [] : [otherTask];
        if (!deleted) items.unshift(scopedTask);
        return Promise.resolve({ items, total: items.length });
      });
      const view = render(
        <DataConnectDiscoverScene catalogId="catalog-1" taskScheduleId="schedule-1" />,
      );
      await screen.findByText(scopedTask.id);

      if (deletionType === "batch") {
        fireEvent.click(screen.getByRole("button", { name: "select first task" }));
        fireEvent.click(screen.getByRole("button", { name: "dataCatalog.task.batchDelete (1)" }));
      } else {
        fireEvent.click(screen.getByRole("button", { name: "dataConnect.moreActions" }));
        fireEvent.click(screen.getByRole("menuitem", { name: "common.delete" }));
      }
      const confirmation = appServicesMock.modal.confirm.mock.calls.at(-1)?.[0] as {
        onOk: () => Promise<void>;
      };
      const deletionResult = confirmation.onOk();
      expect(deleteTaskMock).toHaveBeenCalledWith(scopedTask.id);

      view.rerender(<DataConnectDiscoverScene catalogId="catalog-1" taskScheduleId={null} />);
      await screen.findByText(otherTask.id);
      const requestsBeforeDeletion = listTasksMock.mock.calls.length;

      await act(async () => {
        deleted = true;
        deletion.resolve();
        await deletionResult;
      });

      expect(listTasksMock).toHaveBeenCalledTimes(requestsBeforeDeletion + 1);
      expect(listTasksMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ catalogId: "catalog-1", scheduleId: undefined }),
        { skipErrorToast: true },
      );
      expect(screen.getByText(otherTask.id)).toBeVisible();
      expect(screen.queryByText(scopedTask.id)).toBeNull();
    },
  );

  it("reloads the last valid schedule page after the total shrinks", async () => {
    listSchedulesMock.mockResolvedValue({ items: [schedule(100)], total: 11 });
    render(<DataConnectDiscoverScene catalogId="catalog-1" activeTab="schedules" />);

    fireEvent.click(await screen.findByRole("button", { name: "page 2" }));
    await waitFor(() =>
      expect(listSchedulesMock).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }), {
        skipErrorToast: true,
      }),
    );
    listSchedulesMock
      .mockResolvedValueOnce({ items: [], total: 10 })
      .mockResolvedValue({ items: [schedule(100)], total: 10 });
    fireEvent.click(screen.getByRole("button", { name: "common.refresh" }));

    await waitFor(() =>
      expect(listSchedulesMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ catalogId: "catalog-1", page: 1, pageSize: 10 }),
        { skipErrorToast: true },
      ),
    );
    expect(screen.getByLabelText("current page")).toHaveTextContent("1");
  });

  it("loads the last valid page after deleting the only task on the last page", async () => {
    const firstPage = Array.from({ length: 10 }, (_, index) => task("catalog-1", `task-${index}`));
    const lastTask = task("catalog-1", "last-task");
    let deleted = false;
    deleteTaskMock.mockImplementation(() => {
      deleted = true;
      return Promise.resolve();
    });
    listTasksMock.mockImplementation(({ page }: { page: number }) =>
      Promise.resolve({
        items: page === 1 ? firstPage : deleted ? [] : [lastTask],
        total: deleted ? firstPage.length : firstPage.length + 1,
      }),
    );
    render(<DataConnectDiscoverScene catalogId="catalog-1" taskScheduleId="schedule-1" />);

    await screen.findByText(firstPage[0].id);
    fireEvent.click(screen.getByRole("button", { name: "page 2" }));
    await screen.findByText(lastTask.id);
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.moreActions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "common.delete" }));

    const confirmation = appServicesMock.modal.confirm.mock.calls.at(-1)?.[0] as {
      onOk: () => Promise<void>;
    };
    await act(async () => {
      await confirmation.onOk();
    });

    expect(deleteTaskMock).toHaveBeenCalledWith(lastTask.id);
    expect(listTasksMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ catalogId: "catalog-1", page: 1, scheduleId: "schedule-1" }),
      { skipErrorToast: true },
    );
    expect(screen.getByLabelText("current page")).toHaveTextContent("1");
    expect(screen.getByText(firstPage[0].id)).toBeVisible();
    expect(screen.queryByText(lastTask.id)).toBeNull();
  });

  it("does not refresh the previous catalog after a pending mutation completes", async () => {
    const deletion = deferred<void>();
    deleteTaskMock.mockReturnValueOnce(deletion.promise);
    listTasksMock.mockImplementation(({ catalogId }: { catalogId?: string }) =>
      Promise.resolve({
        items: [task(catalogId ?? "", catalogId === "catalog-1" ? "task-old" : "task-new")],
        total: 1,
      }),
    );
    const view = render(<DataConnectDiscoverScene catalogId="catalog-1" />);

    await screen.findByText("task-old");
    fireEvent.click(screen.getByRole("button", { name: "select first task" }));
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.task.batchDelete (1)" }));
    expect(appServicesMock.modal.confirm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: "dataCatalog.task.batchDeleteDiscoveryConfirmTitle",
        content: "dataCatalog.task.deleteConfirmContent",
      }),
    );
    expect(deleteTaskMock).not.toHaveBeenCalled();
    const confirmation = appServicesMock.modal.confirm.mock.calls.at(-1)?.[0] as
      { onOk?: () => Promise<void> } | undefined;
    expect(confirmation?.onOk).toBeTypeOf("function");
    const deletionResult = confirmation?.onOk?.();
    await waitFor(() => expect(deleteTaskMock).toHaveBeenCalledWith("task-old"));

    view.rerender(<DataConnectDiscoverScene catalogId="catalog-2" />);
    expect(await screen.findByText("task-new")).toBeTruthy();

    await act(async () => {
      deletion.resolve();
      await deletionResult;
    });

    expect(screen.queryByText("task-old")).toBeNull();
    expect(screen.getByText("task-new")).toBeTruthy();
    expect(
      listTasksMock.mock.calls.filter(
        ([query]) => (query as { catalogId?: string }).catalogId === "catalog-1",
      ),
    ).toHaveLength(1);
  });

  it("does not replace the new catalog task list with a stale response", async () => {
    const firstTasks = deferred<{ items: ReturnType<typeof task>[]; total: number }>();
    const secondTasks = deferred<{ items: ReturnType<typeof task>[]; total: number }>();
    listTasksMock.mockImplementation(({ catalogId }: { catalogId?: string }) =>
      catalogId === "catalog-1" ? firstTasks.promise : secondTasks.promise,
    );
    const view = render(<DataConnectDiscoverScene catalogId="catalog-1" />);
    await waitFor(() =>
      expect(listTasksMock).toHaveBeenCalledWith(
        expect.objectContaining({ catalogId: "catalog-1" }),
        { skipErrorToast: true },
      ),
    );

    view.rerender(<DataConnectDiscoverScene catalogId="catalog-2" />);
    await waitFor(() =>
      expect(listTasksMock).toHaveBeenCalledWith(
        expect.objectContaining({ catalogId: "catalog-2" }),
        { skipErrorToast: true },
      ),
    );
    await act(async () => {
      secondTasks.resolve({ items: [task("catalog-2", "task-new")], total: 1 });
      await secondTasks.promise;
    });
    expect(await screen.findByText("task-new")).toBeTruthy();

    await act(async () => {
      firstTasks.resolve({ items: [task("catalog-1", "task-stale")], total: 1 });
      await firstTasks.promise;
    });

    expect(screen.queryByText("task-stale")).toBeNull();
    expect(screen.getByText("task-new")).toBeTruthy();
  });

  it("does not show an older task-list error after changing catalogs", async () => {
    const oldTasks = deferred<{ items: ReturnType<typeof task>[]; total: number }>();
    listTasksMock.mockImplementation(({ catalogId }: { catalogId?: string }) =>
      catalogId === "catalog-1"
        ? oldTasks.promise
        : Promise.resolve({ items: [task("catalog-2", "task-new")], total: 1 }),
    );

    const view = render(<DataConnectDiscoverScene catalogId="catalog-1" />);
    await waitFor(() =>
      expect(listTasksMock).toHaveBeenCalledWith(
        expect.objectContaining({ catalogId: "catalog-1" }),
        { skipErrorToast: true },
      ),
    );

    view.rerender(<DataConnectDiscoverScene catalogId="catalog-2" />);
    expect(await screen.findByText("task-new")).toBeInTheDocument();

    await act(async () => {
      oldTasks.reject(new Error("outdated task request failed"));
      await oldTasks.promise.catch(() => undefined);
    });
    expect(screen.queryByText("outdated task request failed")).toBeNull();
    expect(screen.getByText("task-new")).toBeInTheDocument();
  });
});
