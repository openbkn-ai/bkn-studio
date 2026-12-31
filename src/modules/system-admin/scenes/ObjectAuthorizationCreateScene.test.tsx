/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import axios from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listAuthorizableObjectsPageMock = vi.hoisted(() => vi.fn());
const listUsersMock = vi.hoisted(() => vi.fn());
const listUsersPageMock = vi.hoisted(() => vi.fn());
const upsertObjectGrantMock = vi.hoisted(() => vi.fn());
const messageErrorMock = vi.hoisted(() => vi.fn());
const capability = vi.hoisted((): { current: string } => ({ current: "available" }));
/** Per-capability overrides; anything not listed answers `capability.current`. */
const capabilities = vi.hoisted((): Record<string, string> => ({}));
const searchParams = vi.hoisted(() => new URLSearchParams());
const translation = vi.hoisted(() => ({
  i18n: { exists: () => false, language: "zh-CN" },
  t: (key: string) => key,
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => translation,
}));

vi.mock("react-router-dom", () => ({
  useLocation: () => ({ state: null }),
  useNavigate: () => vi.fn(),
  useSearchParams: () => [searchParams],
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: { error: messageErrorMock, success: vi.fn() },
    runtimeConfig: { currentUser: { permissions: ["admin-authz:grant"] } },
  }),
}));

vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useCapability: (name: string) => capabilities[name] ?? capability.current,
}));

vi.mock("@/framework/entitlement/RequireEdition", () => ({
  RequireEdition: () => <div>entitlement-state-unknown</div>,
}));

vi.mock("@/modules/system-admin/services/admin.service", () => ({
  getUser: vi.fn(),
  listDepartments: vi.fn(() => Promise.resolve([])),
  listUsers: listUsersMock,
  listUsersPage: listUsersPageMock,
}));

vi.mock("@/modules/system-admin/services/authz.service", () => ({
  listAuthorizableObjectsPage: listAuthorizableObjectsPageMock,
  upsertObjectGrant: upsertObjectGrantMock,
}));

vi.mock("@/modules/system-admin/services/authz-objects.service", () => ({
  resolveGrantNames: vi.fn(),
}));

import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";

import { getAssistantPage } from "@/shared/assistant";

import { ObjectAuthorizationCreateScene } from "./ObjectAuthorizationCreateScene";

describe("ObjectAuthorizationCreateScene object picker", () => {
  afterEach(() => {
    resetExtensionsForTesting();
  });

  beforeEach(() => {
    // The execution resource group exists only in a build that carries the execution factory.
    registerExtension({
      id: "test-authz-resources",
      slots: {
        agentCypherAuthzResources: {
          resourceTypes: ["action_type", "function", "mcp", "metric", "skill", "tool_box"],
          typeGroups: [{ key: "execution", types: ["function", "tool_box", "mcp", "skill"] }],
          vocabulary: {
            objectTypes: ["function", "tool_box", "mcp", "skill"],
            resourceTypes: [{ type: "function", operations: ["view", "modify", "execute"] }],
            fallbackLabels: { function: "函数集", tool_box: "工具集", mcp: "MCP", skill: "Skill" },
            operationRequirements: { "function:modify": ["view"] },
            descriptionTypes: [],
            requestOperations: {},
          },
        },
      },
    } as unknown as Parameters<typeof registerExtension>[0]);
    vi.clearAllMocks();
    capability.current = "available";
    for (const name of Object.keys(capabilities)) delete capabilities[name];
    searchParams.delete("object");
    listUsersMock.mockResolvedValue([]);
    listUsersPageMock.mockResolvedValue({ total: 0, users: [] });
    listAuthorizableObjectsPageMock.mockResolvedValue({
      items: [{ id: "catalog-1", name: "Customer data", type: "catalog" }],
      total: 1,
    });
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

  it("loads objects only after a resource type is selected", async () => {
    render(<ObjectAuthorizationCreateScene />);
    await act(async () => {});

    expect(screen.getByText("systemAdmin.objectGrants.modeFineTitle")).not.toBeNull();
    expect(screen.getByLabelText("systemAdmin.objectGrants.authorizationModeHelp")).not.toBeNull();
    expect(screen.queryByText("systemAdmin.objectGrants.modeFineDescription")).toBeNull();
    expect(screen.getByRole("button", { name: /common\.back/ })).not.toBeNull();
    expect(screen.queryByRole("button", { name: "common.cancel" })).toBeNull();
    expect(listAuthorizableObjectsPageMock).not.toHaveBeenCalled();

    const [typePicker] = screen.getAllByRole("combobox");
    fireEvent.mouseDown(typePicker);
    fireEvent.click(await screen.findByText("数据目录"));
    await act(async () => {});

    expect(listAuthorizableObjectsPageMock).toHaveBeenCalledWith("catalog", {
      keyword: "",
      page: 0,
    });
  });

  it("rejects wildcard-bearing objects in deep links", async () => {
    capability.current = "not-installed";
    searchParams.set("object", "catalog::*");
    listUsersMock.mockResolvedValue([{ account: "li.mubai", id: "user-1", name: "Mubai Li" }]);
    listUsersPageMock.mockResolvedValue({
      total: 1,
      users: [{ account: "li.mubai", id: "user-1", name: "Mubai Li" }],
    });

    render(<ObjectAuthorizationCreateScene />);
    await act(async () => {});

    expect(
      screen
        .getByRole("button", {
          name: "systemAdmin.objectGrants.confirmGrant",
        })
        .hasAttribute("disabled"),
    ).toBe(true);
    expect(screen.getByText("systemAdmin.objectGrants.summaryNextPickObject")).not.toBeNull();
    expect(upsertObjectGrantMock).not.toHaveBeenCalled();
  });

  it("has no unsaved edits just because the edition became known after a deep link opened", async () => {
    capabilities.knowledge_base = "not-installed";
    searchParams.set("object", "knowledge_base::kb1");
    const { rerender } = render(<ObjectAuthorizationCreateScene />);
    await act(async () => {});
    delete capabilities.knowledge_base;
    rerender(<ObjectAuthorizationCreateScene />);
    await act(async () => {});
    expect(getAssistantPage().dirty).toBeFalsy();
  });

  it("omits model resources while keeping execution-factory resources", async () => {
    render(<ObjectAuthorizationCreateScene />);
    await act(async () => {});

    expect(listUsersMock).toHaveBeenCalledWith({ excludeAppAccounts: true });
    const [typePicker] = screen.getAllByRole("combobox");
    fireEvent.mouseDown(typePicker);

    const executionGroup = screen.getByText("systemAdmin.objectGrants.objectTypeGroups.execution");
    const functionSet = screen.getByText("函数集");

    expect(screen.queryByText("systemAdmin.objectGrants.objectTypeGroups.model")).toBeNull();
    expect(screen.queryByText("小模型")).toBeNull();
    expect(screen.queryByText("大模型")).toBeNull();
    expect(
      executionGroup.compareDocumentPosition(functionSet) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("offers no execution resource group without an extension that provides it", async () => {
    resetExtensionsForTesting();
    render(<ObjectAuthorizationCreateScene />);
    await act(async () => {});

    fireEvent.mouseDown(screen.getAllByRole("combobox")[0]);

    expect(screen.getByText("数据目录")).toBeTruthy();
    expect(screen.queryByText("systemAdmin.objectGrants.objectTypeGroups.execution")).toBeNull();
    expect(screen.queryByText("函数集")).toBeNull();
  });

  it("offers knowledge bases only while the knowledge base product is available", async () => {
    const { unmount } = render(<ObjectAuthorizationCreateScene />);
    await act(async () => {});
    fireEvent.mouseDown(screen.getAllByRole("combobox")[0]);
    expect(screen.getByText("知识库")).toBeTruthy();
    unmount();

    // Fine-grained grants alone are not enough: without kb-api there is nothing to list.
    capabilities.knowledge_base = "not-installed";
    render(<ObjectAuthorizationCreateScene />);
    await act(async () => {});
    fireEvent.mouseDown(screen.getAllByRole("combobox")[0]);
    expect(screen.getByText("函数集")).toBeTruthy();
    expect(screen.queryByText("知识库")).toBeNull();
  });

  it("keeps the operation code visible and explains a locked prerequisite separately", async () => {
    listAuthorizableObjectsPageMock.mockResolvedValue({
      items: [{ id: "function-1", name: "Order settlement", type: "function" }],
      total: 1,
    });
    render(<ObjectAuthorizationCreateScene />);
    await act(async () => {});

    const [typePicker] = screen.getAllByRole("combobox");
    fireEvent.mouseDown(typePicker);
    fireEvent.click(screen.getByText("函数集"));
    await act(async () => {});

    const [, objectPicker] = screen.getAllByRole("combobox");
    fireEvent.mouseDown(objectPicker);
    fireEvent.click(await screen.findByText("Order settlement"));

    const modifyButton = (await screen.findByText("modify")).closest("button");
    expect(modifyButton).not.toBeNull();
    fireEvent.click(modifyButton!);

    const viewCode = screen.getByText("view");
    const viewButton = viewCode.closest("button");
    expect(viewButton?.textContent).toContain("查看");
    expect(viewButton?.textContent).toContain("view");
    expect(viewButton?.textContent).not.toContain("systemAdmin.objectGrants.requiredBySelection");
    expect(screen.getByLabelText("systemAdmin.objectGrants.requiredBySelection")).not.toBeNull();
    expect(screen.getByText("systemAdmin.objectGrants.requiredSelectionNotice")).not.toBeNull();
  });

  it("keeps submission disabled until the live configuration summary is complete", async () => {
    listUsersMock.mockResolvedValue([{ account: "li.mubai", id: "user-1", name: "Mubai Li" }]);
    listUsersPageMock.mockResolvedValue({
      total: 1,
      users: [{ account: "li.mubai", id: "user-1", name: "Mubai Li" }],
    });
    render(<ObjectAuthorizationCreateScene />);
    await act(async () => {});

    const confirmButton = screen.getByRole("button", {
      name: "systemAdmin.objectGrants.confirmGrant",
    });
    expect(confirmButton.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("systemAdmin.objectGrants.summaryNextPickObject")).not.toBeNull();

    const [typePicker] = screen.getAllByRole("combobox");
    fireEvent.mouseDown(typePicker);
    fireEvent.click(screen.getByText("数据目录"));
    await act(async () => {});

    const [, objectPicker] = screen.getAllByRole("combobox");
    fireEvent.mouseDown(objectPicker);
    fireEvent.click(await screen.findByText("Customer data"));

    const [, , granteePicker] = screen.getAllByRole("combobox");
    fireEvent.mouseDown(granteePicker);
    fireEvent.click(await screen.findByRole("option", { name: /Mubai Li/ }));

    expect(screen.getByText("systemAdmin.objectGrants.summaryReady")).not.toBeNull();
    expect(confirmButton.hasAttribute("disabled")).toBe(false);
  });

  it("keeps the selected object's name when a server search excludes it", async () => {
    listUsersMock.mockResolvedValue([{ account: "li.mubai", id: "user-1", name: "Mubai Li" }]);
    listUsersPageMock.mockResolvedValue({
      total: 1,
      users: [{ account: "li.mubai", id: "user-1", name: "Mubai Li" }],
    });
    listAuthorizableObjectsPageMock.mockImplementation(
      (_type: string, { keyword }: { keyword: string }) =>
        Promise.resolve(
          keyword === "missing"
            ? { items: [], total: 0 }
            : { items: [{ id: "catalog-1", name: "Customer data", type: "catalog" }], total: 1 },
        ),
    );
    render(<ObjectAuthorizationCreateScene />);
    await act(async () => {});

    const [typePicker] = screen.getAllByRole("combobox");
    fireEvent.mouseDown(typePicker);
    fireEvent.click(screen.getByText("数据目录"));
    await act(async () => {});

    const [, objectPicker] = screen.getAllByRole("combobox");
    fireEvent.mouseDown(objectPicker);
    fireEvent.click(await screen.findByText("Customer data"));

    fireEvent.change(objectPicker, { target: { value: "missing" } });
    await waitFor(() => {
      expect(listAuthorizableObjectsPageMock).toHaveBeenLastCalledWith("catalog", {
        keyword: "missing",
        page: 0,
      });
    });

    // The summary is derived from selectedObject and would show the raw ID if
    // the selected metadata were lost while replacing the search candidates.
    expect(screen.getByText("Customer data", { selector: "dd" })).not.toBeNull();
  });

  it("falls back to the Community full-package mode and hides child resource types", async () => {
    capability.current = "not-installed";
    listUsersMock.mockResolvedValue([{ account: "li.mubai", id: "user-1", name: "Mubai Li" }]);
    listUsersPageMock.mockResolvedValue({
      total: 1,
      users: [{ account: "li.mubai", id: "user-1", name: "Mubai Li" }],
    });
    render(<ObjectAuthorizationCreateScene />);
    await act(async () => {});

    expect(screen.getByText("systemAdmin.objectGrants.modeCommunityTitle")).not.toBeNull();
    const [typePicker] = screen.getAllByRole("combobox");
    fireEvent.mouseDown(typePicker);
    expect(screen.queryByText("数据资源")).toBeNull();
    expect(screen.queryByText("systemAdmin.objectGrants.effectDeny")).toBeNull();
    fireEvent.click(screen.getByText("数据目录"));
    await act(async () => {});

    const [, objectPicker] = screen.getAllByRole("combobox");
    fireEvent.mouseDown(objectPicker);
    fireEvent.click(await screen.findByText("Customer data"));

    const [, , granteePicker] = screen.getAllByRole("combobox");
    fireEvent.mouseDown(granteePicker);
    fireEvent.click(await screen.findByRole("option", { name: /Mubai Li/ }));

    const confirmButton = screen.getByRole("button", {
      name: "systemAdmin.objectGrants.confirmGrant",
    });
    const bundleButton = screen.getByRole("button", { name: /full_business_access/ });
    expect(bundleButton.getAttribute("aria-pressed")).toBe("false");
    expect(confirmButton.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("systemAdmin.objectGrants.grantNeedsBundle")).not.toBeNull();

    fireEvent.click(bundleButton);

    expect(bundleButton.getAttribute("aria-pressed")).toBe("true");
    expect(confirmButton.hasAttribute("disabled")).toBe(false);
    fireEvent.click(confirmButton);
    await act(async () => {});

    expect(upsertObjectGrantMock).toHaveBeenCalledWith(
      {
        accessorId: "user-1",
        bundle: "full_business_access",
        objId: "catalog-1",
        objName: "Customer data",
        objSub: undefined,
        objType: "catalog",
      },
      { skipErrorToast: true },
    );
  });

  it("shows one error when a grant request is rejected", async () => {
    capability.current = "not-installed";
    searchParams.set("object", "catalog::catalog-1");
    listUsersMock.mockResolvedValue([{ account: "li.mubai", id: "user-1", name: "Mubai Li" }]);
    listUsersPageMock.mockResolvedValue({
      total: 1,
      users: [{ account: "li.mubai", id: "user-1", name: "Mubai Li" }],
    });
    upsertObjectGrantMock.mockRejectedValueOnce(
      new axios.AxiosError("Request failed", undefined, undefined, undefined, {
        config: { headers: new axios.AxiosHeaders() },
        data: { description: "请求参数无效" },
        headers: {},
        status: 400,
        statusText: "Bad Request",
      }),
    );

    render(<ObjectAuthorizationCreateScene />);
    await waitFor(() =>
      expect(listAuthorizableObjectsPageMock).toHaveBeenCalledWith("catalog", {
        keyword: "",
        page: 0,
      }),
    );

    const granteePicker = await screen.findByRole("combobox", {
      name: "systemAdmin.objectGrants.pickerGranteePlaceholder",
    });
    fireEvent.mouseDown(granteePicker);
    fireEvent.click(await screen.findByRole("option", { name: /Mubai Li/ }));

    fireEvent.click(screen.getByRole("button", { name: /full_business_access/ }));
    fireEvent.click(
      screen.getByRole("button", {
        name: "systemAdmin.objectGrants.confirmGrant",
      }),
    );

    await waitFor(() => expect(messageErrorMock).toHaveBeenCalledTimes(1));
    expect(messageErrorMock).toHaveBeenCalledWith("请求参数无效");
    expect(upsertObjectGrantMock).toHaveBeenCalledWith(
      expect.objectContaining({ accessorId: "user-1", objId: "catalog-1" }),
      { skipErrorToast: true },
    );
  });

  it("does not downgrade an unknown capability snapshot to Community grant creation", async () => {
    capability.current = "unknown";

    render(<ObjectAuthorizationCreateScene />);
    await act(async () => {});

    expect(screen.getByText("entitlement-state-unknown")).not.toBeNull();
    expect(screen.queryByText("systemAdmin.objectGrants.modeCommunityTitle")).toBeNull();
    expect(screen.queryByRole("button", { name: /full_business_access/ })).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: "systemAdmin.objectGrants.confirmGrant",
      }),
    ).toBeNull();
    expect(upsertObjectGrantMock).not.toHaveBeenCalled();
  });
});
