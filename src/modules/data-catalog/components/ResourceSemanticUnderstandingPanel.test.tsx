/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { FormInstance } from "antd";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { deleteSemanticUnderstandingTask } from "@/modules/data-catalog/services/semantic-understanding-task.service";
import type {
  SemanticUnderstandingTask,
  SemanticUnderstandingTaskSummary,
  listSemanticUnderstandingTasks,
} from "@/modules/data-catalog/services/semantic-understanding-task.service";

import sharedStyles from "@/modules/data-catalog/components/shared.module.css";
import type { CatalogResource } from "@/modules/data-catalog/types/data-catalog";
import type { CatalogRecord } from "@/shared/catalog";

import styles from "./ResourceSemanticUnderstandingPanel.module.css";

const {
  applySemanticUnderstandingTaskMock,
  getSemanticUnderstandingTaskMock,
  createResourceSemanticUnderstandingTaskMock,
  listSemanticUnderstandingTasksMock,
  modalConfirmMock,
  runtimeConfigMock,
} = vi.hoisted(() => ({
  runtimeConfigMock: {
    locale: "zh-CN",
    currentUser: { permissions: ["catalog:task_manage", "catalog:view_detail"] },
  },
  applySemanticUnderstandingTaskMock: vi.fn(),
  getSemanticUnderstandingTaskMock: vi.fn(),
  createResourceSemanticUnderstandingTaskMock: vi.fn(),
  listSemanticUnderstandingTasksMock: vi.fn(),
  modalConfirmMock: vi.fn<(config: { onOk: () => Promise<void> }) => void>(),
}));

vi.mock("antd", async (importOriginal) => {
  const actual = await importOriginal<typeof import("antd")>();
  // Keep the real dialog and controls, without frame-dependent entrance styles.
  function ModalWithoutTransitions(props: ComponentProps<typeof actual.Modal>) {
    return <actual.Modal {...props} transitionName="" maskTransitionName="" />;
  }
  return { ...actual, Modal: Object.assign(ModalWithoutTransitions, actual.Modal) };
});

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, values?: { field?: string }) =>
      values?.field ? `${key}: ${values.field}` : key,
  }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: { success: vi.fn() },
    modal: { confirm: modalConfirmMock },
    runtimeConfig: runtimeConfigMock,
  }),
}));

vi.mock("@/framework/permission/PermissionGate", () => ({
  PermissionGate: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock("@/modules/data-catalog/services/semantic-understanding-task.service", () => ({
  applySemanticUnderstandingTask: applySemanticUnderstandingTaskMock,
  getSemanticUnderstandingTask: getSemanticUnderstandingTaskMock,
  createResourceSemanticUnderstandingTask: createResourceSemanticUnderstandingTaskMock,
  deleteSemanticUnderstandingTask: vi.fn(),
  listSemanticUnderstandingTasks: listSemanticUnderstandingTasksMock,
}));

import { ResourceSemanticUnderstandingPanel } from "./ResourceSemanticUnderstandingPanel";
import {
  semanticUnderstandingTaskFormDefaults,
  useSemanticUnderstandingTaskFormDefaults,
} from "./semantic-understanding-task-form";

const resource: CatalogResource = {
  catalogId: "catalog-1",
  localIndexStatus: "unavailable",
  category: "table",
  columnCount: 1,
  description: "",
  id: "resource-1",
  name: "orders",
  operations: ["query_data", "view_detail"],
  rowCount: 1,
  schema: [{ name: "id", type: "string" }],
  sourceIdentifier: "orders",
  updateTime: "2026-08-11T00:00:00Z",
  expectedUpdateTime: 0,
};

const manageableCatalog = {
  id: "catalog-1",
  builtin: false,
  operations: ["task_manage", "view_detail"],
} as CatalogRecord;

const appliedTask: SemanticUnderstandingTaskSummary = {
  agentId: "resource-semantic-understanding",
  applied: true,
  applyMode: "fill_empty",
  catalogId: resource.catalogId,
  confidence: 0.8,
  confidenceThreshold: 0.75,
  createTime: 1,
  creator: { id: "user-1", name: "User", type: "user" },
  id: "applied-task",
  resourceId: resource.id,
  scope: "resource",
  status: "completed",
};

function deferTaskList() {
  type TaskList = Awaited<ReturnType<typeof listSemanticUnderstandingTasks>>;
  let resolve!: (value: TaskList) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<TaskList>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function SemanticUnderstandingTaskFormDefaultsHarness({
  form,
  open,
}: {
  form: Pick<FormInstance, "setFieldsValue">;
  open: boolean;
}) {
  useSemanticUnderstandingTaskFormDefaults(form, open);
  return null;
}

describe("ResourceSemanticUnderstandingPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    runtimeConfigMock.locale = "zh-CN";
    modalConfirmMock.mockImplementation(({ onOk }) => {
      void onOk();
    });
    listSemanticUnderstandingTasksMock.mockResolvedValue({ items: [], total: 0 });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      dispatchEvent: vi.fn(),
      matches: false,
      media: query,
      onchange: null,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    }));
  });

  it("confirms semantic task batch deletion before calling the service", async () => {
    modalConfirmMock.mockImplementation(() => {});
    listSemanticUnderstandingTasksMock.mockResolvedValue({
      items: [
        {
          agentId: "resource-semantic-understanding",
          applied: false,
          applyMode: "dry_run",
          catalogId: resource.catalogId,
          confidence: 0.8,
          confidenceThreshold: 0.75,
          createTime: 1,
          creator: { id: "user-1", type: "user" },
          id: "finished-task",
          resourceId: resource.id,
          scope: "resource",
          status: "completed",
        },
      ],
      total: 1,
    });
    render(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );
    await screen.findByText("finished-task");
    fireEvent.click(
      screen.getByText("finished-task").closest("tr")!.querySelector("input[type=checkbox]")!,
    );
    fireEvent.click(screen.getByRole("button", { name: /dataCatalog.task.batchDelete \(1\)/ }));
    expect(modalConfirmMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "dataCatalog.task.batchDeleteSemanticConfirmTitle",
        content: "dataCatalog.task.deleteConfirmContent",
      }),
    );
    expect(deleteSemanticUnderstandingTask).not.toHaveBeenCalled();
  });

  it("shows the empty-state title only once when there are no tasks", async () => {
    render(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );

    await waitFor(() => expect(listSemanticUnderstandingTasksMock).toHaveBeenCalled());
    expect(screen.getAllByText("dataCatalog.semanticWorkspace.empty")).toHaveLength(1);
  });

  it("shows no permission and skips requests when the current catalog omits task_manage", () => {
    render(
      <ResourceSemanticUnderstandingPanel
        active
        catalog={{ ...manageableCatalog, operations: ["view_detail"] }}
        resource={resource}
      />,
    );

    expect(screen.getByText("dataCatalog.permissionRequired").closest(".ant-alert")).toHaveClass(
      "ant-alert-warning",
    );
    expect(listSemanticUnderstandingTasksMock).not.toHaveBeenCalled();
    expect(screen.queryByText("dataCatalog.semanticWorkspace.create")).toBeNull();
    expect(screen.queryByText("dataCatalog.task.batchDelete")).toBeNull();
  });

  it("resets sample rows to ten each time the creation dialog opens", () => {
    const form = { setFieldsValue: vi.fn() } as unknown as Pick<FormInstance, "setFieldsValue">;
    const { rerender } = render(
      <SemanticUnderstandingTaskFormDefaultsHarness form={form} open={false} />,
    );

    rerender(<SemanticUnderstandingTaskFormDefaultsHarness form={form} open />);
    expect(form.setFieldsValue).toHaveBeenCalledWith(semanticUnderstandingTaskFormDefaults);

    vi.mocked(form.setFieldsValue).mockClear();
    rerender(<SemanticUnderstandingTaskFormDefaultsHarness form={form} open={false} />);
    rerender(<SemanticUnderstandingTaskFormDefaultsHarness form={form} open />);
    expect(form.setFieldsValue).toHaveBeenCalledWith(semanticUnderstandingTaskFormDefaults);
  });

  it("initializes the semantic task defaults before opening the creation dialog", async () => {
    createResourceSemanticUnderstandingTaskMock.mockResolvedValue({ id: "task-1" });

    render(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /dataCatalog\.semanticWorkspace\.create/ }));

    await waitFor(() =>
      expect(screen.getByText("dataCatalog.taskManagement.applyMode.fillEmpty")).toBeTruthy(),
    );
    expect(screen.getByRole("spinbutton").getAttribute("value")).toBe("0.75");

    fireEvent.click(screen.getByRole("button", { name: /dataCatalog\.semanticWorkspace\.start/ }));

    await waitFor(() =>
      expect(modalConfirmMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "dataCatalog.semanticWorkspace.startConfirmTitle",
        }),
      ),
    );

    await waitFor(() =>
      expect(createResourceSemanticUnderstandingTaskMock).toHaveBeenCalledWith({
        applyMode: "fill_empty",
        language: "zh-CN",
        confidenceThreshold: 0.75,
        includeSampleRows: false,
        resourceId: "resource-1",
      }),
    );
  });

  it("follows UI language changes before an explicit selection and submits that language", async () => {
    createResourceSemanticUnderstandingTaskMock.mockResolvedValue({ id: "task-1" });
    const { container, rerender } = render(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );
    fireEvent.click(
      within(container).getByRole("button", { name: /dataCatalog\.semanticWorkspace\.create/ }),
    );
    const dialog = within(
      screen.getByRole("dialog", { name: "dataCatalog.semanticWorkspace.createTitle" }),
    );
    expect(
      dialog.getByLabelText("dataCatalog.semanticWorkspace.outputLanguage"),
    ).toBeInTheDocument();
    expect(dialog.getByText("shell.language.zhCN")).toBeVisible();

    runtimeConfigMock.locale = "en-US";
    rerender(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );
    expect(dialog.getByText("shell.language.enUS")).toBeVisible();
    fireEvent.click(dialog.getByRole("button", { name: "dataCatalog.semanticWorkspace.start" }));
    await waitFor(() =>
      expect(createResourceSemanticUnderstandingTaskMock).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ language: "en-US" }),
      ),
    );
  });

  it("preserves the explicit output language across UI language changes", async () => {
    createResourceSemanticUnderstandingTaskMock.mockResolvedValue({ id: "task-1" });
    runtimeConfigMock.locale = "en-US";
    const { container, rerender } = render(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );
    fireEvent.click(
      within(container).getByRole("button", { name: /dataCatalog\.semanticWorkspace\.create/ }),
    );
    const dialog = within(
      screen.getByRole("dialog", { name: "dataCatalog.semanticWorkspace.createTitle" }),
    );
    fireEvent.mouseDown(dialog.getByLabelText("dataCatalog.semanticWorkspace.outputLanguage"));
    fireEvent.click(await screen.findByText("shell.language.zhCN"));

    runtimeConfigMock.locale = "zh-CN";
    rerender(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );
    runtimeConfigMock.locale = "en-US";
    rerender(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );
    expect(dialog.getByText("shell.language.zhCN")).toBeVisible();
    fireEvent.click(dialog.getByRole("button", { name: "dataCatalog.semanticWorkspace.start" }));
    await waitFor(() =>
      expect(createResourceSemanticUnderstandingTaskMock).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ language: "zh-CN" }),
      ),
    );
  });

  it("resets the output language to the current UI language when reopening after creation", async () => {
    createResourceSemanticUnderstandingTaskMock.mockResolvedValue({ id: "task-1" });
    runtimeConfigMock.locale = "en-US";
    const { container } = render(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );
    const createButton = within(container).getByRole("button", {
      name: /dataCatalog\.semanticWorkspace\.create/,
    });
    fireEvent.click(createButton);
    const dialogElement = screen.getByRole("dialog", {
      name: "dataCatalog.semanticWorkspace.createTitle",
    });
    const dialog = within(dialogElement);
    fireEvent.mouseDown(dialog.getByLabelText("dataCatalog.semanticWorkspace.outputLanguage"));
    fireEvent.click(await screen.findByText("shell.language.zhCN"));
    fireEvent.click(dialog.getByRole("button", { name: "dataCatalog.semanticWorkspace.start" }));
    await waitFor(() =>
      expect(createResourceSemanticUnderstandingTaskMock).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ language: "zh-CN" }),
      ),
    );
    await waitFor(() => expect(dialogElement).not.toBeVisible());

    fireEvent.click(createButton);
    const reopenedDialog = within(
      screen.getByRole("dialog", { name: "dataCatalog.semanticWorkspace.createTitle" }),
    );
    expect(reopenedDialog.getByText("shell.language.enUS")).toBeVisible();
  });

  it("lets users choose up to twenty sample rows", async () => {
    createResourceSemanticUnderstandingTaskMock.mockResolvedValue({ id: "task-1" });

    render(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /dataCatalog\.semanticWorkspace\.create/ }));
    fireEvent.click(
      screen.getByRole("checkbox", { name: "dataCatalog.semanticWorkspace.includeSamples" }),
    );

    const sampleRowsInput = (await screen.findAllByRole("spinbutton")).at(-1);
    expect(sampleRowsInput?.getAttribute("value")).toBe("10");
    fireEvent.change(sampleRowsInput!, { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: /dataCatalog\.semanticWorkspace\.start/ }));

    await waitFor(() =>
      expect(createResourceSemanticUnderstandingTaskMock).toHaveBeenCalledWith({
        applyMode: "fill_empty",
        language: "zh-CN",
        confidenceThreshold: 0.75,
        includeSampleRows: true,
        resourceId: "resource-1",
        sampleMaxRows: 20,
      }),
    );
  }, 20_000);

  it("disables sample rows without query_data while keeping task creation available", async () => {
    createResourceSemanticUnderstandingTaskMock.mockResolvedValue({ id: "task-1" });

    render(
      <ResourceSemanticUnderstandingPanel
        active
        catalog={manageableCatalog}
        resource={{ ...resource, operations: ["view_detail"] }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /dataCatalog\.semanticWorkspace\.create/ }));

    const includeSamples = screen.getByRole("checkbox", {
      name: "dataCatalog.semanticWorkspace.includeSamples",
    });
    expect((includeSamples as HTMLInputElement).disabled).toBe(true);
    expect(
      screen.getByText("dataCatalog.semanticWorkspace.includeSamplesPermissionHint"),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /dataCatalog\.semanticWorkspace\.start/ }));

    await waitFor(() =>
      expect(createResourceSemanticUnderstandingTaskMock).toHaveBeenCalledWith({
        applyMode: "fill_empty",
        language: "zh-CN",
        confidenceThreshold: 0.75,
        includeSampleRows: false,
        resourceId: "resource-1",
      }),
    );
  });

  it("rejects manually entered out-of-range sample rows", async () => {
    render(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /dataCatalog\.semanticWorkspace\.create/ }));
    fireEvent.click(
      screen.getByRole("checkbox", { name: "dataCatalog.semanticWorkspace.includeSamples" }),
    );
    fireEvent.input((await screen.findAllByRole("spinbutton")).at(-1)!, {
      target: { value: "30" },
    });
    fireEvent.click(screen.getByRole("button", { name: /dataCatalog\.semanticWorkspace\.start/ }));

    await screen.findByText("dataCatalog.semanticWorkspace.sampleRowsInvalid");
    expect(modalConfirmMock).not.toHaveBeenCalled();
    expect(createResourceSemanticUnderstandingTaskMock).not.toHaveBeenCalled();
  }, 20_000);

  it("keeps application and confidence headers on one line when no task matches", async () => {
    render(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );

    await waitFor(() => expect(listSemanticUnderstandingTasksMock).toHaveBeenCalled());
    const calls = listSemanticUnderstandingTasksMock.mock.calls as unknown as Array<
      [unknown, { limit: number; offset: number }]
    >;
    expect(calls.filter(([, window]) => window.limit === 10)).toHaveLength(1);
    for (const column of ["applyMode", "applied"]) {
      const header = screen.getByRole("columnheader", {
        name: (name) => name.startsWith(`dataCatalog.taskManagement.columns.${column}`),
      });
      expect(header).toHaveClass(styles.singleLineHeader);
      expect(within(header).queryByRole("button", { name: "filter" })).not.toBeInTheDocument();
      expect(
        screen.getByRole("combobox", { name: `dataCatalog.taskManagement.columns.${column}` }),
      ).toBeInTheDocument();
    }
    expect(
      screen.getByRole("columnheader", { name: "dataCatalog.taskManagement.columns.confidence" }),
    ).toHaveClass(styles.singleLineHeader);
  });

  it.each([false, true])(
    "refreshes after application even if the drawer closes: %s",
    async (closeWhilePending) => {
      const task: SemanticUnderstandingTask = {
        agentId: "resource-semantic-understanding",
        applied: false,
        applyMode: "dry_run",
        catalogId: resource.catalogId,
        resourceId: resource.id,
        scope: "resource",
        status: "completed",
        confidence: 0.9,
        confidenceThreshold: 0.75,
        createTime: 100,
        creator: { id: "user-1", type: "user" },
        id: "saved-task",
        resultJson: "{}",
      };
      listSemanticUnderstandingTasksMock.mockResolvedValue({ items: [task], total: 1 });
      getSemanticUnderstandingTaskMock.mockResolvedValue(task);
      let complete!: (value: SemanticUnderstandingTask) => void;
      applySemanticUnderstandingTaskMock.mockImplementation(
        () =>
          new Promise((resolve) => {
            complete = resolve;
          }),
      );
      const onApplied = vi.fn();
      render(
        <ResourceSemanticUnderstandingPanel
          active
          catalog={{ ...manageableCatalog, operations: ["task_manage", "resource_manage"] }}
          onApplied={onApplied}
          resource={{ ...resource, operations: ["view_detail", "modify"] }}
        />,
      );
      fireEvent.click(await screen.findByRole("button", { name: "saved-task" }));
      const listRequests = listSemanticUnderstandingTasksMock.mock.calls.length;
      fireEvent.click(
        await screen.findByRole("button", {
          name: "dataCatalog.taskManagement.semantic.applyResult",
        }),
      );
      if (closeWhilePending) fireEvent.click(screen.getByRole("button", { name: "Close" }));
      await act(async () => {
        complete({ ...task, applied: true });
        await Promise.resolve();
      });
      await waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1));
      expect(applySemanticUnderstandingTaskMock).toHaveBeenCalledWith("saved-task", "fill_empty");
      expect(listSemanticUnderstandingTasksMock.mock.calls.length).toBeGreaterThan(listRequests);
    },
  );

  it("does not offer application when the catalog allows it but the Resource denies modify", async () => {
    const task = {
      id: "saved-task",
      scope: "resource",
      status: "completed",
      applyMode: "dry_run",
      catalogId: resource.catalogId,
      resourceId: resource.id,
      applied: false,
      confidence: 0.9,
      confidenceThreshold: 0.75,
      createTime: 100,
      creator: { id: "user-1", type: "user" },
      resultJson: "{}",
    };
    listSemanticUnderstandingTasksMock.mockResolvedValue({ items: [task], total: 1 });
    getSemanticUnderstandingTaskMock.mockResolvedValue(task);
    render(
      <ResourceSemanticUnderstandingPanel
        active
        catalog={{ ...manageableCatalog, operations: ["task_manage", "resource_manage"] }}
        resource={resource}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "saved-task" }));
    await screen.findByText("dataCatalog.taskManagement.semantic.fields.inputHash");
    expect(
      screen.queryByRole("button", { name: "dataCatalog.taskManagement.semantic.applyResult" }),
    ).not.toBeInTheDocument();
  });

  it("shows finish time before create time", async () => {
    listSemanticUnderstandingTasksMock.mockResolvedValue({
      items: [
        {
          agentId: "resource-semantic-understanding",
          applied: false,
          applyMode: "dry_run",
          catalogId: resource.catalogId,
          confidence: 0.8,
          confidenceThreshold: 0.75,
          createTime: 100,
          creator: { id: "user-1", name: "User", type: "user" },
          finishTime: 200,
          id: "semantic-task-1",
          resourceId: resource.id,
          scope: "resource",
          status: "completed",
        },
      ],
      total: 1,
    });

    render(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );

    await screen.findByText("semantic-task-1");
    const finishTime = screen.getByRole("columnheader", { name: /dataCatalog\.task\.finishedAt/ });
    const createTime = screen.getByRole("columnheader", { name: /dataCatalog\.task\.createTime/ });
    const applicationState = screen.getByText("dataCatalog.taskManagement.applied.notApplied");
    expect(
      finishTime.compareDocumentPosition(createTime) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expect(finishTime).not.toHaveAttribute("tabindex");
    expect(createTime).not.toHaveAttribute("tabindex");
    expect(createTime).toHaveAttribute("aria-sort", "descending");
    expect(document.querySelector('col[style*="width: 160px"]')).not.toBeNull();
    expect(document.querySelectorAll('col[style*="width: 180px"]')).toHaveLength(2);
    expect(applicationState.classList.contains(sharedStyles.tag)).toBe(true);

    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "dataCatalog.taskManagement.columns.applied" }),
    );
    fireEvent.click(
      await screen.findByRole("option", { name: "dataCatalog.taskManagement.applied.notApplied" }),
    );
    await waitFor(() =>
      expect(listSemanticUnderstandingTasksMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ applied: false, resourceId: resource.id, scope: "resource" }),
        { limit: 10, offset: 0 },
      ),
    );

    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "dataCatalog.taskManagement.sort.label" }),
    );
    fireEvent.click(
      await screen.findByRole("option", {
        name: "dataCatalog.taskManagement.sort.asc: dataCatalog.task.finishedAt",
      }),
    );
    await waitFor(() =>
      expect(listSemanticUnderstandingTasksMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          applied: false,
          direction: "asc",
          resourceId: resource.id,
          scope: "resource",
          sort: "finish_time",
        }),
        { limit: 10, offset: 0 },
      ),
    );
    expect(finishTime).toHaveAttribute("aria-sort", "ascending");
  });

  it("paginates the complete history and disables active task selection", async () => {
    const tasks = Array.from({ length: 11 }, (_, index) => ({
      agentId: "resource-semantic-understanding",
      applied: false,
      applyMode: "dry_run",
      catalogId: resource.catalogId,
      confidence: 0.8,
      confidenceThreshold: 0.75,
      createTime: 11 - index,
      creator: { id: "user-1", name: "User", type: "user" },
      id: `semantic-task-${index + 1}`,
      resourceId: resource.id,
      scope: "resource",
      status: index === 0 ? "running" : "completed",
    }));
    listSemanticUnderstandingTasksMock.mockImplementation(
      (_filters: unknown, window: { limit: number; offset: number }) =>
        Promise.resolve({
          items: tasks.slice(window.offset, window.offset + window.limit),
          total: tasks.length,
        }),
    );

    render(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );

    await screen.findByText("semantic-task-1");
    expect(screen.queryByText("semantic-task-11")).toBeNull();
    expect(
      screen
        .getByText("semantic-task-1")
        .closest("tr")
        ?.querySelector("input[type=checkbox]")
        ?.hasAttribute("disabled"),
    ).toBe(true);
    const selectedOnFirstPage = screen
      .getByText("semantic-task-2")
      .closest("tr")
      ?.querySelector("input[type=checkbox]") as HTMLInputElement;
    fireEvent.click(selectedOnFirstPage);
    expect(selectedOnFirstPage.checked).toBe(true);

    fireEvent.click(screen.getByTitle("2"));

    await screen.findByText("semantic-task-11");
    expect(screen.queryByText("semantic-task-1")).toBeNull();

    fireEvent.click(screen.getByTitle("1"));

    await screen.findByText("semantic-task-2");
    expect(
      (
        screen
          .getByText("semantic-task-2")
          .closest("tr")
          ?.querySelector("input[type=checkbox]") as HTMLInputElement
      ).checked,
    ).toBe(false);
  });

  it("shows loading on first entry until the applied summary arrives", async () => {
    const applied = deferTaskList();
    listSemanticUnderstandingTasksMock.mockImplementation((filters: { applied?: boolean }) => {
      if (filters.applied) return applied.promise;
      return Promise.resolve({ items: [], total: 20 });
    });

    const { rerender } = render(
      <ResourceSemanticUnderstandingPanel
        active={false}
        catalog={manageableCatalog}
        resource={resource}
      />,
    );
    expect(listSemanticUnderstandingTasksMock).not.toHaveBeenCalled();
    expect(screen.queryByText("dataCatalog.semanticWorkspace.noResult")).not.toBeInTheDocument();
    expect(screen.getByText("dataCatalog.semanticWorkspace.loading")).toBeVisible();

    rerender(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );
    expect(listSemanticUnderstandingTasksMock).toHaveBeenCalledWith(
      expect.objectContaining({
        applied: true,
        resourceId: resource.id,
        statuses: ["completed"],
      }),
      { limit: 1, offset: 0 },
    );
    expect(screen.getByText("dataCatalog.semanticWorkspace.loading")).toBeVisible();
    expect(screen.queryByText("dataCatalog.semanticWorkspace.noResult")).not.toBeInTheDocument();

    await act(async () => {
      applied.resolve({ items: [appliedTask], total: 1 });
      await applied.promise;
    });
    expect(screen.getByText("dataCatalog.semanticWorkspace.applied")).toBeVisible();
    expect(screen.queryByText("dataCatalog.semanticWorkspace.noResult")).not.toBeInTheDocument();
  });

  it.each([
    { trigger: "refresh", keepsSummary: true },
    { trigger: "tab re-entry", keepsSummary: true },
    { trigger: "resource change", keepsSummary: false },
  ])(
    "shows the correct summary while reloading after $trigger",
    async ({ trigger, keepsSummary }) => {
      const latest = deferTaskList();
      const loadApplied = vi
        .fn<() => typeof latest.promise>()
        .mockResolvedValueOnce({ items: [appliedTask], total: 1 })
        .mockReturnValueOnce(latest.promise);
      listSemanticUnderstandingTasksMock.mockImplementation((filters: { applied?: boolean }) => {
        if (filters.applied) return loadApplied();
        return Promise.resolve({ items: [], total: 0 });
      });
      const { rerender } = render(
        <ResourceSemanticUnderstandingPanel
          active
          catalog={manageableCatalog}
          resource={resource}
        />,
      );
      expect(await screen.findByText("dataCatalog.semanticWorkspace.applied")).toBeVisible();

      if (trigger === "refresh") {
        fireEvent.click(screen.getByRole("button", { name: "common.refresh" }));
      } else if (trigger === "tab re-entry") {
        rerender(
          <ResourceSemanticUnderstandingPanel
            active={false}
            catalog={manageableCatalog}
            resource={resource}
          />,
        );
        rerender(
          <ResourceSemanticUnderstandingPanel
            active
            catalog={manageableCatalog}
            resource={resource}
          />,
        );
      } else {
        rerender(
          <ResourceSemanticUnderstandingPanel
            active
            catalog={manageableCatalog}
            resource={{ ...resource, id: "resource-2" }}
          />,
        );
      }
      expect(loadApplied).toHaveBeenCalledTimes(2);
      if (keepsSummary) {
        expect(screen.getByText("dataCatalog.semanticWorkspace.applied")).toBeVisible();
        expect(screen.getByText("dataCatalog.semanticWorkspace.refreshing")).toBeVisible();
        expect(screen.queryByText("dataCatalog.semanticWorkspace.loading")).not.toBeInTheDocument();
      } else {
        expect(screen.getByText("dataCatalog.semanticWorkspace.loading")).toBeVisible();
        expect(screen.queryByText("dataCatalog.semanticWorkspace.applied")).not.toBeInTheDocument();
        expect(
          screen.queryByText("dataCatalog.semanticWorkspace.refreshing"),
        ).not.toBeInTheDocument();
      }

      await act(async () => {
        latest.resolve({ items: [], total: 0 });
        await latest.promise;
      });
      expect(screen.getByText("dataCatalog.semanticWorkspace.noResult")).toBeVisible();
      expect(screen.queryByText("dataCatalog.semanticWorkspace.applied")).not.toBeInTheDocument();
      expect(
        screen.queryByText("dataCatalog.semanticWorkspace.refreshing"),
      ).not.toBeInTheDocument();
    },
  );

  it("shows no result only after the fallback summary query returns no tasks", async () => {
    const applied = deferTaskList();
    const recent = deferTaskList();
    listSemanticUnderstandingTasksMock.mockImplementation(
      (filters: { applied?: boolean }, { limit }: { limit: number }) => {
        if (filters.applied) return applied.promise;
        if (limit === 1) return recent.promise;
        return Promise.resolve({ items: [], total: 0 });
      },
    );
    render(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );
    expect(screen.getByText("dataCatalog.semanticWorkspace.loading")).toBeVisible();
    expect(screen.queryByText("dataCatalog.semanticWorkspace.noResult")).not.toBeInTheDocument();

    await act(async () => {
      applied.resolve({ items: [], total: 0 });
      await applied.promise;
    });
    expect(listSemanticUnderstandingTasksMock).toHaveBeenCalledWith(
      { resourceId: resource.id, scope: "resource", direction: "desc", sort: "create_time" },
      { limit: 1, offset: 0 },
    );
    expect(screen.getByText("dataCatalog.semanticWorkspace.loading")).toBeVisible();
    expect(screen.queryByText("dataCatalog.semanticWorkspace.noResult")).not.toBeInTheDocument();

    await act(async () => {
      recent.resolve({ items: [], total: 0 });
      await recent.promise;
    });
    expect(screen.getByText("dataCatalog.semanticWorkspace.noResult")).toBeVisible();
    expect(screen.queryByText("dataCatalog.semanticWorkspace.loading")).not.toBeInTheDocument();
  });

  it("shows a summary error instead of no result when loading the summary fails", async () => {
    const applied = deferTaskList();
    listSemanticUnderstandingTasksMock.mockImplementation((filters: { applied?: boolean }) => {
      if (filters.applied) return applied.promise;
      return Promise.resolve({ items: [], total: 0 });
    });

    render(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );
    expect(screen.getByText("dataCatalog.semanticWorkspace.loading")).toBeVisible();
    expect(screen.queryByText("dataCatalog.semanticWorkspace.noResult")).not.toBeInTheDocument();

    await act(async () => {
      applied.reject(new Error("Summary unavailable"));
      await expect(applied.promise).rejects.toThrow("Summary unavailable");
    });
    expect(screen.getByText("Summary unavailable")).toBeVisible();
    expect(screen.queryByText("dataCatalog.semanticWorkspace.loading")).not.toBeInTheDocument();
    expect(screen.queryByText("dataCatalog.semanticWorkspace.noResult")).not.toBeInTheDocument();
  });

  it.each(["refresh", "resource change"])(
    "ignores an older summary response after a %s",
    async (trigger) => {
      const older = deferTaskList();
      const latest = deferTaskList();
      const loadApplied = vi
        .fn<() => typeof older.promise>()
        .mockReturnValueOnce(older.promise)
        .mockReturnValueOnce(latest.promise);
      listSemanticUnderstandingTasksMock.mockImplementation((filters: { applied?: boolean }) => {
        if (filters.applied) return loadApplied();
        return Promise.resolve({ items: [], total: 0 });
      });
      const { rerender } = render(
        <ResourceSemanticUnderstandingPanel
          active
          catalog={manageableCatalog}
          resource={resource}
        />,
      );
      if (trigger === "refresh") {
        fireEvent.click(screen.getByRole("button", { name: "common.refresh" }));
      } else {
        rerender(
          <ResourceSemanticUnderstandingPanel
            active
            catalog={manageableCatalog}
            resource={{ ...resource, id: "resource-2" }}
          />,
        );
      }
      expect(loadApplied).toHaveBeenCalledTimes(2);

      await act(async () => {
        older.reject(new Error("Outdated summary error"));
        await expect(older.promise).rejects.toThrow("Outdated summary error");
      });
      expect(screen.queryByText("Outdated summary error")).not.toBeInTheDocument();
      expect(screen.getByText("dataCatalog.semanticWorkspace.loading")).toBeVisible();

      await act(async () => {
        latest.resolve({ items: [], total: 0 });
        await latest.promise;
      });
      expect(screen.getByText("dataCatalog.semanticWorkspace.noResult")).toBeVisible();
    },
  );

  it("returns to the first page after creating a task", async () => {
    const tasks = Array.from({ length: 11 }, (_, index) => ({
      agentId: "resource-semantic-understanding",
      applied: false,
      applyMode: "dry_run" as const,
      catalogId: resource.catalogId,
      confidence: 0.8,
      confidenceThreshold: 0.75,
      createTime: 11 - index,
      creator: { id: "user-1", name: "User", type: "user" as const },
      id: `semantic-task-${index + 1}`,
      resourceId: resource.id,
      scope: "resource" as const,
      status: "completed" as const,
    }));
    listSemanticUnderstandingTasksMock.mockImplementation(
      (_filters: unknown, window: { limit: number; offset: number }) =>
        Promise.resolve({
          items: tasks.slice(window.offset, window.offset + window.limit),
          total: tasks.length,
        }),
    );
    createResourceSemanticUnderstandingTaskMock.mockResolvedValue({ id: "new-task" });

    render(
      <ResourceSemanticUnderstandingPanel active catalog={manageableCatalog} resource={resource} />,
    );
    await screen.findByText("semantic-task-1");
    fireEvent.click(screen.getByTitle("2"));
    await screen.findByText("semantic-task-11");

    listSemanticUnderstandingTasksMock.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /dataCatalog\.semanticWorkspace\.create/ }));
    fireEvent.click(screen.getByRole("button", { name: /dataCatalog\.semanticWorkspace\.start/ }));

    await screen.findByText("semantic-task-1");
    expect(screen.queryByText("semantic-task-11")).toBeNull();
    const calls = listSemanticUnderstandingTasksMock.mock.calls as unknown as Array<
      [unknown, { limit: number; offset: number }]
    >;
    expect(calls.every(([, window]) => window.offset === 0)).toBe(true);
  }, 20_000);
});
