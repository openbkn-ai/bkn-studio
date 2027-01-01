/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { DataConnectFormScene } from "@/modules/data-connect/scenes/DataConnectFormScene";
import type {
  DataConnectConnectorType,
  DataConnectMutationPayload,
  DataConnectUpdatePayload,
} from "@/modules/data-connect/types/data-connect";
import {
  parsePrecisionPreservingJSON,
  transformPrecisionSafeJSONRequest,
} from "@/framework/request/precision-safe-json";

vi.setConfig({ testTimeout: 20_000 });

const permissionState = vi.hoisted(() => ({
  values: new Set<string>(),
}));
type ModalConfirmOptions = {
  onOk?: () => void | Promise<void>;
};
/** 集群档位。默认没有快照——社区部署,也是卖点该出现的那一侧。 */
const entitlementState = vi.hoisted(() => ({
  loading: false,
  snapshot: null as { capabilities: string[]; edition: string; extensions: string[] } | null,
}));
const createDataConnectRecordMock = vi.hoisted(() => vi.fn());
const getDataConnectConnectorTypeMock = vi.hoisted(() => vi.fn());
const getDataConnectRecordMock = vi.hoisted(() => vi.fn());
const listDataConnectConnectorTypesMock = vi.hoisted(() => vi.fn());
const testDataConnectConfigMock = vi.hoisted(() => vi.fn());
const testDataConnectRecordMock = vi.hoisted(() => vi.fn());
const updateDataConnectRecordMock = vi.hoisted(() => vi.fn());
const messageErrorMock = vi.hoisted(() => vi.fn());
const messageSuccessMock = vi.hoisted(() => vi.fn());
const modalConfirmMock = vi.hoisted(() => vi.fn<(options: ModalConfirmOptions) => void>());

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: {
      error: messageErrorMock,
      success: messageSuccessMock,
      warning: vi.fn(),
    },
    modal: {
      confirm: modalConfirmMock,
    },
    runtimeConfig: {
      currentUser: { permissions: [...permissionState.values] },
    },
  }),
}));

vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useEntitlementContext: () => entitlementState,
}));

vi.mock("@/framework/permission/PermissionGate", () => ({
  PermissionGate: ({
    children,
    fallback = null,
    permissions,
  }: {
    children: ReactNode;
    fallback?: ReactNode;
    permissions: string | string[];
  }) => {
    const required = Array.isArray(permissions) ? permissions : [permissions];
    return required.every((permission) => permissionState.values.has(permission))
      ? children
      : fallback;
  },
}));

vi.mock("react-i18next", async (importOriginal) => {
  const original = await importOriginal<typeof import("react-i18next")>();
  return {
    ...original,
    useTranslation: () => ({
      t: (key: string) => key,
    }),
  };
});

vi.mock("react-router-dom", async (importOriginal) => {
  const original = await importOriginal<typeof import("react-router-dom")>();
  return {
    ...original,
    useNavigate: () => vi.fn(),
  };
});

vi.mock("@/modules/data-connect/services/data-connect.service", () => ({
  createDataConnectRecord: createDataConnectRecordMock,
  getDataConnectConnectorType: getDataConnectConnectorTypeMock,
  getDataConnectRecord: getDataConnectRecordMock,
  isDataConnectConnectionTestFailure: vi.fn(() => false),
  listDataConnectConnectorTypes: listDataConnectConnectorTypesMock,
  testDataConnectConfig: testDataConnectConfigMock,
  testDataConnectRecord: testDataConnectRecordMock,
  updateDataConnectRecord: updateDataConnectRecordMock,
}));

/**
 * 走完整卡片选择 + 连接器表单的两条用例,本机就要 3s 出头,占掉默认 10s 超时的三分之一。
 * CI 的 runner 慢上数倍,那点余量不够——已经因此红过一次。这两条是真的重,不是卡住了。
 */
const HEAVY_SCENE_TIMEOUT_MS = 30_000;

/*
  `findBy*` 默认只等 1s。这一整页是真场景渲染 + antd 的异步表单校验,CI 的 runner 慢上
  数倍,断言会在提示渲染出来之前就放弃——已经因此红过一次(「rejects invalid JSON
  options」找不到 dataConnect.jsonObjectInvalid)。放宽只影响失败路径要多等多久。
*/
configure({ asyncUtilTimeout: 5_000 });

/**
 * 按名字取连接器卡片。
 *
 * 走 `findByText` 再上溯到按钮,而不是 `findByRole("button", { name })`:后者要对整片
 * 卡片逐个算 accessible name,而且每轮轮询重算一次——本机单条查询就要 3s,CI 的机器慢
 * 上数倍,直接把用例顶穿 10s 超时。
 */
async function findConnectorCard(name: string) {
  const label = await screen.findByText(name);
  const card = label.closest("button");

  if (!card) {
    throw new Error(`connector card not found: ${name}`);
  }

  return card;
}

// Avoid recalculating accessible names for every connector card on each step.
function getFormAction(name: string) {
  const button = screen.getByText(name).closest("button");
  if (!button) throw new Error(`form action not found: ${name}`);
  return button;
}

describe("DataConnectFormScene · connection preflight", () => {
  beforeAll(() => {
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

  beforeEach(() => {
    vi.useRealTimers();
    permissionState.values = new Set(["catalog:modify"]);

    entitlementState.snapshot = null;
    messageErrorMock.mockReset();
    messageSuccessMock.mockReset();
    modalConfirmMock.mockReset();
    createDataConnectRecordMock.mockReset();
    createDataConnectRecordMock.mockResolvedValue(undefined);
    getDataConnectConnectorTypeMock.mockReset();
    getDataConnectConnectorTypeMock.mockImplementation((type: string) => {
      if (type === "sqlserver") {
        return {
          category: "table",
          description: "",
          enabled: true,
          fieldConfig: {
            api_token: connectorField("API Token", "string", false, true),
            application_name: connectorField("应用名称", "string", false),
            database: connectorField("数据库名", "string", true),
            host: connectorField("主机地址", "string", true),
            options: connectorField("连接参数", "object", false),
            password: connectorField("密码", "string", true, true),
            port: connectorField("端口号", "integer", true),
            schemas: connectorField("Schema 列表", "array", false),
            session_settings: connectorField("会话设置", "object", false),
            username: connectorField("用户名", "string", true),
          },
          mode: "local",
          name: "SQL Server",
          type,
        };
      }

      return {
        category: "table",
        description: "",
        enabled: true,
        fieldConfig: { host: connectorField("Host", "string", true) },
        mode: "local",
        name: "PostgreSQL",
        type,
      };
    });
    getDataConnectRecordMock.mockReset();
    testDataConnectConfigMock.mockReset();
    testDataConnectConfigMock.mockResolvedValue(undefined);
    testDataConnectRecordMock.mockReset();
    testDataConnectRecordMock.mockResolvedValue(undefined);
    updateDataConnectRecordMock.mockReset();
    updateDataConnectRecordMock.mockResolvedValue(undefined);
    listDataConnectConnectorTypesMock.mockResolvedValue([
      {
        available: true,
        category: "table",
        description: "",
        enabled: true,
        fieldConfig: {
          host: {
            description: "",
            encrypted: false,
            name: "Host",
            required: true,
            type: "string",
          },
        },
        mode: "local",
        name: "PostgreSQL",
        type: "postgresql",
      },
    ]);
    getDataConnectRecordMock.mockResolvedValue({
      category: "table",
      connectorConfig: { host: "db.example.com" },
      connectorType: "postgresql",
      createTime: "-",
      creatorName: "-",
      description: "",
      enabled: true,
      expectedUpdateTime: 100,
      healthCheckResult: "",
      healthStatus: "healthy",
      id: "catalog-1",
      lastCheckTime: "-",
      metadata: {},
      mode: "local",
      name: "orders",
      operations: ["modify", "view_detail"],
      status: "enabled",
      tags: [],
      type: "physical",
      updateTime: "-",
      updaterName: "-",
    });
  });

  it("shows a manual refresh hint without a retry button when connector types fail to load", async () => {
    permissionState.values = new Set(["catalog:create"]);
    listDataConnectConnectorTypesMock.mockRejectedValue(new Error("connectors unavailable"));

    render(<DataConnectFormScene mode="create" />);

    expect(await screen.findByText("connectors unavailable")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "common.retry" })).toBeNull();
    expect(screen.getByText("dataConnect.loadErrorRefreshHint")).toBeInTheDocument();
  });

  it(
    "confirms before leaving a create form with unsaved changes",
    async () => {
      permissionState.values = new Set(["catalog:create"]);
      const onBack = vi.fn();

      render(<DataConnectFormScene mode="create" onBack={onBack} />);

      fireEvent.click(await findConnectorCard("PostgreSQL"));
      fireEvent.click(screen.getByRole("button", { name: "common.next" }));
      fireEvent.change(await screen.findByPlaceholderText("dataConnect.namePlaceholder"), {
        target: { value: "orders" },
      });
      fireEvent.click(screen.getByRole("button", { name: /common\.back/ }));

      expect(modalConfirmMock).toHaveBeenCalledWith(
        expect.objectContaining({
          cancelText: "common.cancel",
          content: "dataConnect.discardChangesDescription",
          okText: "dataConnect.discardChangesConfirm",
          title: "dataConnect.discardChangesTitle",
        }),
      );
      expect(onBack).not.toHaveBeenCalled();

      const onOk = modalConfirmMock.mock.calls[0]?.[0]?.onOk;
      if (!onOk) {
        throw new Error("Expected the discard confirmation to provide an onOk callback");
      }
      await onOk();
      expect(onBack).toHaveBeenCalledOnce();
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );

  it(
    "leaves immediately when the form has no user changes",
    async () => {
      permissionState.values = new Set(["catalog:create"]);
      const onBack = vi.fn();

      render(<DataConnectFormScene mode="create" onBack={onBack} />);

      await findConnectorCard("PostgreSQL");
      fireEvent.click(screen.getByRole("button", { name: /common\.back/ }));

      expect(modalConfirmMock).not.toHaveBeenCalled();
      expect(onBack).toHaveBeenCalledOnce();
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );

  it(
    "does not advance with a stale connector definition after the selection changes",
    async () => {
      permissionState.values = new Set(["catalog:create"]);
      const postgresqlDetail = createDeferred<DataConnectConnectorType>();
      getDataConnectConnectorTypeMock.mockImplementation((type: string) =>
        type === "postgresql"
          ? postgresqlDetail.promise
          : Promise.resolve({
              category: "table",
              description: "",
              enabled: true,
              fieldConfig: { database: connectorField("Database", "string", true) },
              mode: "local",
              name: "SQL Server",
              type,
            }),
      );
      listDataConnectConnectorTypesMock.mockResolvedValue([
        {
          available: true,
          category: "table",
          description: "",
          enabled: true,
          fieldConfig: {},
          mode: "local",
          name: "PostgreSQL",
          type: "postgresql",
        },
        {
          available: true,
          category: "table",
          description: "",
          enabled: true,
          fieldConfig: {},
          mode: "local",
          name: "SQL Server",
          type: "sqlserver",
        },
      ]);

      render(<DataConnectFormScene mode="create" />);

      fireEvent.click(await findConnectorCard("PostgreSQL"));
      fireEvent.click(screen.getByRole("button", { name: "common.next" }));
      await waitFor(() => {
        expect(getDataConnectConnectorTypeMock).toHaveBeenCalledWith("postgresql");
      });
      fireEvent.click(await findConnectorCard("SQL Server"));
      postgresqlDetail.resolve({
        available: true,
        category: "table",
        description: "",
        enabled: true,
        fieldConfig: { host: connectorField("Host", "string", true) },
        mode: "local",
        name: "PostgreSQL",
        type: "postgresql",
      });

      await waitFor(() => {
        expect(
          screen.getByText("common.next").closest("button")?.classList.contains("ant-btn-loading"),
        ).toBe(false);
      });
      fireEvent.click(screen.getByRole("button", { name: "common.next" }));

      expect(await screen.findByPlaceholderText("dataConnect.namePlaceholder")).toBeTruthy();
      expect(getDataConnectConnectorTypeMock).toHaveBeenLastCalledWith("sqlserver");
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );

  it(
    "does not show an error from a stale connector definition request",
    async () => {
      permissionState.values = new Set(["catalog:create"]);
      const postgresqlDetail = createDeferred<DataConnectConnectorType>();
      getDataConnectConnectorTypeMock.mockImplementation((type: string) =>
        type === "postgresql"
          ? postgresqlDetail.promise
          : Promise.resolve({
              category: "table",
              description: "",
              enabled: true,
              fieldConfig: { database: connectorField("Database", "string", true) },
              mode: "local",
              name: "SQL Server",
              type,
            }),
      );
      listDataConnectConnectorTypesMock.mockResolvedValue([
        {
          available: true,
          category: "table",
          description: "",
          enabled: true,
          fieldConfig: {},
          mode: "local",
          name: "PostgreSQL",
          type: "postgresql",
        },
        {
          available: true,
          category: "table",
          description: "",
          enabled: true,
          fieldConfig: {},
          mode: "local",
          name: "SQL Server",
          type: "sqlserver",
        },
      ]);

      render(<DataConnectFormScene mode="create" />);

      fireEvent.click(await findConnectorCard("PostgreSQL"));
      fireEvent.click(screen.getByRole("button", { name: "common.next" }));
      await waitFor(() => {
        expect(getDataConnectConnectorTypeMock).toHaveBeenCalledWith("postgresql");
      });
      fireEvent.click(await findConnectorCard("SQL Server"));
      postgresqlDetail.reject(new Error("PostgreSQL definition unavailable"));

      await waitFor(() => {
        expect(
          screen.getByText("common.next").closest("button")?.classList.contains("ant-btn-loading"),
        ).toBe(false);
      });
      expect(messageErrorMock).not.toHaveBeenCalled();
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );

  afterEach(() => {
    vi.useRealTimers();
  });

  it("tests the saved record for an editor without catalog create permission", async () => {
    render(<DataConnectFormScene mode="edit" recordId="catalog-1" />);

    await screen.findByDisplayValue("orders");
    fireEvent.click(screen.getByRole("button", { name: "common.testConnection" }));

    await waitFor(() => expect(testDataConnectRecordMock).toHaveBeenCalledWith("catalog-1"));
    expect(testDataConnectConfigMock).not.toHaveBeenCalled();
  });

  it("does not test an unsaved draft through the saved-record endpoint", async () => {
    render(<DataConnectFormScene mode="edit" recordId="catalog-1" />);

    fireEvent.change(await screen.findByDisplayValue("orders"), {
      target: { value: "changed orders" },
    });
    const button = screen.getByRole("button", { name: "common.testConnection" });

    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.getAttribute("title")).toBe("dataConnect.saveBeforeTesting");
    expect(testDataConnectRecordMock).not.toHaveBeenCalled();
  });

  it("tests connector fields even when an unrelated catalog field is invalid", async () => {
    permissionState.values.add("catalog:create");
    render(<DataConnectFormScene mode="edit" recordId="catalog-1" />);

    const nameInput = await screen.findByDisplayValue("orders");
    fireEvent.change(nameInput, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "common.testConnection" }));

    await waitFor(() => {
      expect(testDataConnectConfigMock).toHaveBeenCalledWith({
        connectorConfig: { host: "db.example.com" },
        connectorType: "postgresql",
      });
    });
    expect(messageSuccessMock).toHaveBeenCalledWith("dataConnect.testConnectionSuccess");
  });

  it("shows backend connection details when the preflight fails", async () => {
    permissionState.values.add("catalog:create");
    testDataConnectConfigMock.mockRejectedValue(
      new Error("dial tcp db.example.com:3306: i/o timeout"),
    );
    render(<DataConnectFormScene mode="edit" recordId="catalog-1" />);

    await screen.findByDisplayValue("orders");
    fireEvent.click(screen.getByRole("button", { name: "common.testConnection" }));

    await waitFor(() => {
      expect(messageErrorMock).toHaveBeenCalledWith("dial tcp db.example.com:3306: i/o timeout");
    });
    expect(messageSuccessMock).not.toHaveBeenCalled();
  });

  it("reloads the latest record after an update conflict", async () => {
    updateDataConnectRecordMock.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 409 },
    });
    getDataConnectRecordMock
      .mockResolvedValueOnce({
        category: "table",
        connectorConfig: { host: "db.example.com" },
        connectorType: "postgresql",
        createTime: "-",
        creatorName: "-",
        description: "",
        enabled: true,
        expectedUpdateTime: 100,
        healthCheckResult: "",
        healthStatus: "healthy",
        id: "catalog-1",
        lastCheckTime: "-",
        metadata: {},
        mode: "local",
        name: "orders",
        operations: ["modify", "view_detail"],
        status: "enabled",
        tags: [],
        type: "physical",
        updateTime: "-",
        updaterName: "-",
      })
      .mockResolvedValueOnce({
        category: "table",
        connectorConfig: { host: "db.example.com" },
        connectorType: "postgresql",
        createTime: "-",
        creatorName: "-",
        description: "changed elsewhere",
        enabled: true,
        expectedUpdateTime: 200,
        healthCheckResult: "",
        healthStatus: "healthy",
        id: "catalog-1",
        lastCheckTime: "-",
        metadata: {},
        mode: "local",
        name: "latest orders",
        operations: ["modify", "view_detail"],
        status: "enabled",
        tags: [],
        type: "physical",
        updateTime: "-",
        updaterName: "-",
      });

    render(<DataConnectFormScene mode="edit" recordId="catalog-1" />);

    await screen.findByDisplayValue("orders");
    fireEvent.change(screen.getByDisplayValue("db.example.com"), {
      target: { value: "changed.example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));

    expect(await screen.findByDisplayValue("latest orders")).toBeTruthy();
    expect(getDataConnectRecordMock).toHaveBeenCalledTimes(2);
    expect(updateDataConnectRecordMock).toHaveBeenCalledWith(
      "catalog-1",
      expect.objectContaining({ expectedUpdateTime: 100 }),
      { skipErrorToast: true },
    );
    fireEvent.change(screen.getByPlaceholderText("dataConnect.namePlaceholder"), {
      target: { value: "Renamed after refresh" },
    });
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(updateDataConnectRecordMock).toHaveBeenCalledTimes(2));
    expect(updateDataConnectRecordMock.mock.lastCall?.[1]).toMatchObject({
      connectorConfig: undefined,
    });
    expect(updateDataConnectRecordMock.mock.lastCall?.[1]).toMatchObject({
      expectedUpdateTime: 200,
    });
  });

  it("preserves non-API raw variables through editing, connection testing and replacement", async () => {
    permissionState.values.add("catalog:create");
    const variables = {
      tenant: "public",
      count: 0,
      flag: false,
      empty: "",
      nested: [null, { value: "business", sensitive: true }],
      business: { value: "domain-value", sensitive: true },
    };
    mockSQLServerEditCatalog({}, { variables });
    const connector: DataConnectConnectorType = {
      available: true,
      category: "table",
      description: "",
      enabled: true,
      fieldConfig: {
        host: connectorField("Host", "string", true),
        variables: connectorField("Variables", "object", false),
      },
      mode: "local",
      name: "SQL Server",
      type: "sqlserver",
    };
    listDataConnectConnectorTypesMock.mockResolvedValue([connector]);
    getDataConnectConnectorTypeMock.mockResolvedValue(connector);
    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
    expect(await screen.findByDisplayValue(JSON.stringify(variables))).toHaveValue(
      JSON.stringify(variables),
    );
    fireEvent.click(getFormAction("common.testConnection"));
    await waitFor(() => expect(testDataConnectConfigMock).toHaveBeenCalledTimes(1));
    expect(testDataConnectConfigMock.mock.lastCall?.[0]).toMatchObject({
      connectorConfig: { variables },
    });
    fireEvent.change(screen.getByDisplayValue("sqlserver.example.com"), {
      target: { value: "sqlserver-updated.example.com" },
    });
    fireEvent.click(getFormAction("common.save"));
    await waitFor(() => expect(updateDataConnectRecordMock).toHaveBeenCalledTimes(1));
    expect(updateDataConnectRecordMock.mock.lastCall?.[1]).toMatchObject({
      connectorConfig: { host: "sqlserver-updated.example.com", variables },
    });
  });

  it("omits declared sensitive variables when hydrating an existing connector form", async () => {
    mockSensitiveVariableEditCatalog(["api_key", "arbitrary"]);
    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
    await screen.findByDisplayValue("sqlserver-orders");
    fireEvent.click(screen.getByRole("tab", { name: "dataConnect.apiCatalog.variables" }));
    await screen.findByLabelText("dataConnect.apiCatalog.variableValue public_value");
    const values = Array.from(
      document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input,textarea"),
      (element) => element.value,
    ).join(" ");
    expect(values).not.toContain("private-option");
    expect(values).not.toContain("private-key");
    expect(values).toContain("public");
  });

  it.each([["api_key", "arbitrary"], "invalid"])(
    "preserves stored configuration on metadata-only edits with sensitive declaration %j",
    async (declaration) => {
      mockSensitiveVariableEditCatalog(declaration);
      render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
      await screen.findByDisplayValue("sqlserver-orders");
      fireEvent.change(screen.getByPlaceholderText("dataConnect.namePlaceholder"), {
        target: { value: "Renamed API" },
      });
      fireEvent.click(screen.getByRole("button", { name: "common.save" }));
      await waitFor(() => expect(updateDataConnectRecordMock).toHaveBeenCalledTimes(1));
      expect(updateDataConnectRecordMock.mock.lastCall?.[1]).toMatchObject({ name: "Renamed API" });
      expect(updateDataConnectRecordMock.mock.lastCall?.[1]).toMatchObject({
        connectorConfig: undefined,
      });
      expect(messageErrorMock).not.toHaveBeenCalled();
    },
  );

  it("does not require hidden connector credentials for metadata-only edits", async () => {
    mockSQLServerEditCatalog({}, { password: undefined });
    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
    await screen.findByDisplayValue("sqlserver-orders");
    fireEvent.change(screen.getByPlaceholderText("dataConnect.namePlaceholder"), {
      target: { value: "Renamed SQL Server" },
    });
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(updateDataConnectRecordMock).toHaveBeenCalledTimes(1));
    expect(updateDataConnectRecordMock.mock.lastCall?.[1]).toMatchObject({
      connectorConfig: undefined,
    });
    expect(document.querySelector(".ant-form-item-has-error")).toBeNull();
  });

  it("requires declared sensitive variables when replacing connection configuration", async () => {
    mockSensitiveVariableEditCatalog(["api_key", "arbitrary"]);
    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
    await screen.findByDisplayValue("sqlserver-orders");
    fireEvent.click(screen.getByRole("tab", { name: "dataConnect.apiCatalog.variables" }));
    const variables = await screen.findByLabelText(
      "dataConnect.apiCatalog.variableValue public_value",
    );
    fireEvent.change(variables, { target: { value: "changed" } });
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    expect(
      await screen.findByText("dataConnect.apiCatalog.errors.missingSensitiveValue"),
    ).toBeTruthy();
    expect(updateDataConnectRecordMock).not.toHaveBeenCalled();
    expect(testDataConnectConfigMock).not.toHaveBeenCalled();
  });

  it("submits complete replacement variables when new credentials are entered", async () => {
    mockSensitiveVariableEditCatalog(["api_key", "arbitrary"]);
    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
    await screen.findByDisplayValue("sqlserver-orders");
    fireEvent.click(screen.getByRole("tab", { name: "dataConnect.apiCatalog.variables" }));
    const variables = await screen.findByLabelText(
      "dataConnect.apiCatalog.variableValue public_value",
    );
    const replacement = {
      api_key: { value: "new-key", sensitive: true },
      arbitrary: { value: "new-option", sensitive: true },
      public_value: { value: "changed", sensitive: false },
    };
    fireEvent.change(variables, { target: { value: "changed" } });
    fireEvent.change(screen.getByLabelText("dataConnect.apiCatalog.sensitiveValue api_key"), {
      target: { value: "new-key" },
    });
    fireEvent.change(screen.getByLabelText("dataConnect.apiCatalog.sensitiveValue arbitrary"), {
      target: { value: "new-option" },
    });
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(updateDataConnectRecordMock).toHaveBeenCalledTimes(1));
    expect(updateDataConnectRecordMock.mock.lastCall?.[1]).toMatchObject({
      connectorConfig: {
        variables: replacement,
      },
    });
  });

  it("creates an API Catalog graphically without persisting displayed platform defaults", async () => {
    permissionState.values.add("catalog:create");
    mockSensitiveVariableEditCatalog([]);
    render(<DataConnectFormScene mode="create" />);
    fireEvent.click(await findConnectorCard("HTTP API"));
    fireEvent.click(getFormAction("common.next"));
    const address = await screen.findByLabelText("dataConnect.apiCatalog.baseUrl");
    fireEvent.change(screen.getByPlaceholderText("dataConnect.namePlaceholder"), {
      target: { value: "API service" },
    });
    fireEvent.change(address, { target: { value: "https://api.example.com/" } });
    fireEvent.click(getFormAction("common.confirm"));
    await waitFor(() => expect(createDataConnectRecordMock).toHaveBeenCalledTimes(1));
    expect(createDataConnectRecordMock.mock.lastCall?.[0]).toMatchObject({
      connectorType: "http",
      connectorConfig: { base_url: "https://api.example.com/" },
    });
    expect(
      (createDataConnectRecordMock.mock.lastCall?.[0] as DataConnectMutationPayload)
        .connectorConfig,
    ).not.toHaveProperty("options");
    expect(document.querySelector(".monaco-editor")).toBeNull();
    expect(testDataConnectConfigMock).not.toHaveBeenCalled();
  });

  it("keeps exact nested API configuration when replacing an unrelated field", async () => {
    const exact = parsePrecisionPreservingJSON("9007199254740993.00000000001");
    mockSensitiveVariableEditCatalog([], {
      variables: {
        exact: { value: exact, sensitive: false },
        nested: { value: { flag: false, absent: null }, sensitive: false },
      },
    });
    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
    const address = await screen.findByLabelText("dataConnect.apiCatalog.baseUrl");
    fireEvent.change(address, { target: { value: "https://api.example.com/v2/" } });
    fireEvent.click(getFormAction("common.save"));
    await waitFor(() => expect(updateDataConnectRecordMock).toHaveBeenCalledTimes(1));
    const text = transformPrecisionSafeJSONRequest(
      (updateDataConnectRecordMock.mock.lastCall?.[1] as DataConnectUpdatePayload).connectorConfig,
    );
    expect(text).toContain('"exact":{"value":9007199254740993.00000000001,"sensitive":false}');
    expect(text).toContain('"nested":{"value":{"flag":false,"absent":null},"sensitive":false}');
  });

  it("retains newly entered API credentials when returning through connector selection", async () => {
    permissionState.values.add("catalog:create");
    mockSensitiveVariableEditCatalog([]);
    render(<DataConnectFormScene mode="create" />);
    fireEvent.click(await findConnectorCard("HTTP API"));
    fireEvent.click(getFormAction("common.next"));
    await screen.findByLabelText("dataConnect.apiCatalog.baseUrl");
    fireEvent.click(screen.getByRole("tab", { name: "dataConnect.apiCatalog.variables" }));
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.apiCatalog.addVariable" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "dataConnect.apiCatalog.sensitive" }));
    fireEvent.change(screen.getByLabelText("dataConnect.apiCatalog.sensitiveValue variable1"), {
      target: { value: "synthetic-new-credential" },
    });
    fireEvent.click(getFormAction("common.previous"));
    fireEvent.click(getFormAction("common.next"));
    await screen.findByLabelText("dataConnect.apiCatalog.baseUrl");
    fireEvent.click(screen.getByRole("tab", { name: "dataConnect.apiCatalog.variables" }));
    expect(screen.getByLabelText("dataConnect.apiCatalog.sensitiveValue variable1")).toHaveValue(
      "synthetic-new-credential",
    );
    expect(createDataConnectRecordMock).not.toHaveBeenCalled();
  });

  it("retains the API draft on conflict and reloads only after explicit confirmation", async () => {
    mockSensitiveVariableEditCatalog(["api_key", "arbitrary"]);
    updateDataConnectRecordMock.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 409 },
    });
    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
    await screen.findByDisplayValue("sqlserver-orders");
    fireEvent.change(screen.getByPlaceholderText("dataConnect.namePlaceholder"), {
      target: { value: "API draft" },
    });
    fireEvent.click(getFormAction("common.save"));
    await screen.findByText("dataConnect.apiCatalog.conflict");
    expect(screen.getByDisplayValue("API draft")).toBeTruthy();
    expect(getDataConnectRecordMock).toHaveBeenCalledTimes(1);
    expect(getFormAction("common.save")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.apiCatalog.reload" }));
    expect(getDataConnectRecordMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await modalConfirmMock.mock.lastCall?.[0].onOk?.();
    });
    expect(getDataConnectRecordMock).toHaveBeenCalledTimes(2);
    expect(screen.getByDisplayValue("sqlserver-orders")).toBeTruthy();
  });

  it("tests only saved API configuration for a modify-only user and labels the result", async () => {
    mockSensitiveVariableEditCatalog(["api_key", "arbitrary"]);
    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
    await screen.findByDisplayValue("sqlserver-orders");
    fireEvent.change(screen.getByPlaceholderText("dataConnect.namePlaceholder"), {
      target: { value: "Unsaved name" },
    });
    fireEvent.click(getFormAction("common.testConnection"));
    await screen.findByText("dataConnect.apiCatalog.transportTestHint");
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.apiCatalog.startTest" }));
    await screen.findAllByText("dataConnect.apiCatalog.connectionSuccess");
    expect(testDataConnectRecordMock.mock.lastCall?.[0]).toBe("catalog-sqlserver");
    expect(
      (testDataConnectRecordMock.mock.lastCall?.[1] as { signal: AbortSignal }).signal,
    ).toBeInstanceOf(AbortSignal);
    expect(testDataConnectConfigMock).not.toHaveBeenCalled();
    expect(screen.getAllByText("dataConnect.apiCatalog.savedResult").length).toBeGreaterThan(0);
    expect(updateDataConnectRecordMock).not.toHaveBeenCalled();
  });

  it("aborts a closed API test and ignores its late success", async () => {
    mockSensitiveVariableEditCatalog([]);
    let resolve: () => void = () => {};
    testDataConnectRecordMock.mockReturnValueOnce(
      new Promise<void>((done) => {
        resolve = done;
      }),
    );
    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
    await screen.findByDisplayValue("sqlserver-orders");
    fireEvent.click(getFormAction("common.testConnection"));
    fireEvent.click(
      await screen.findByRole("button", { name: "dataConnect.apiCatalog.startTest" }),
    );
    await waitFor(() => expect(testDataConnectRecordMock).toHaveBeenCalledTimes(1));
    const signal = (testDataConnectRecordMock.mock.lastCall?.[1] as { signal: AbortSignal }).signal;
    fireEvent.click(screen.getByRole("button", { name: "common.close" }));
    await waitFor(() => expect(signal.aborted).toBe(true));
    await act(async () => {
      resolve();
      await Promise.resolve();
    });
    expect(screen.queryByText("dataConnect.apiCatalog.connectionSuccess")).toBeNull();
  });

  it.each([true, false])(
    "tests saved login configuration without a scope (success: %s)",
    async (success) => {
      mockSensitiveVariableEditCatalog(["api_key"], {
        login_request: {
          request: { method: "POST", path: "login" },
          response: {
            content_type: "application/json",
            statuses: { "200": { description: "Login", schema: { type: "object" } } },
          },
          success_rule: { http_status: [200] },
        },
      });
      if (success) testDataConnectRecordMock.mockResolvedValue({ success: true });
      else testDataConnectRecordMock.mockRejectedValue(new Error("Login success rule failed."));
      render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
      await screen.findByDisplayValue("sqlserver-orders");
      fireEvent.click(getFormAction("common.testConnection"));
      expect(
        screen.queryByRole("combobox", { name: "dataConnect.apiCatalog.testTarget" }),
      ).not.toBeInTheDocument();
      await screen.findByText("dataConnect.apiCatalog.loginTestHint");
      fireEvent.click(screen.getByRole("button", { name: "dataConnect.apiCatalog.startTest" }));
      await screen.findAllByText(
        success ? "dataConnect.apiCatalog.connectionSuccess" : "Login success rule failed.",
      );
      const [id, options] = testDataConnectRecordMock.mock.lastCall as [
        string,
        { signal: AbortSignal },
      ];
      expect(id).toBe("catalog-sqlserver");
      expect(Object.keys(options)).toEqual(["signal"]);
      expect(options.signal).toBeInstanceOf(AbortSignal);
      expect(testDataConnectConfigMock).not.toHaveBeenCalled();
      expect(updateDataConnectRecordMock).not.toHaveBeenCalled();
    },
  );

  it("tests the current draft login configuration without a validation scope or saving it", async () => {
    permissionState.values.add("catalog:create");
    mockSensitiveVariableEditCatalog([], {
      login_request: {
        request: { method: "GET", path: "login" },
        response: {
          content_type: "application/json",
          statuses: { "200": { description: "Login", schema: { type: "object" } } },
        },
        success_rule: { http_status: [200] },
      },
    });
    testDataConnectConfigMock.mockResolvedValue({ success: true });
    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
    const address = await screen.findByLabelText("dataConnect.apiCatalog.baseUrl");
    fireEvent.change(address, { target: { value: "https://api.example.com/draft/" } });
    fireEvent.click(getFormAction("common.testConnection"));
    await screen.findByText("dataConnect.apiCatalog.loginTestHint");
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.apiCatalog.startTest" }));
    await screen.findAllByText("dataConnect.apiCatalog.connectionSuccess");
    expect(testDataConnectConfigMock).toHaveBeenCalledTimes(1);
    const [payload, options] = testDataConnectConfigMock.mock.lastCall as [
      DataConnectMutationPayload,
      { signal: AbortSignal },
    ];
    expect(payload.connectorType).toBe("http");
    expect(payload.connectorConfig).toMatchObject({
      base_url: "https://api.example.com/draft/",
      login_request: { request: { method: "GET", path: "login" } },
    });
    expect(payload).not.toHaveProperty("scope");
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(testDataConnectRecordMock).not.toHaveBeenCalled();
    expect(updateDataConnectRecordMock).not.toHaveBeenCalled();
  });

  it("keeps an unsupported API configuration read-only while allowing metadata edits", async () => {
    mockSensitiveVariableEditCatalog([], { future_fixed_field: { retain: true } });
    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
    await screen.findByText("dataConnect.apiCatalog.readonly");
    expect(screen.queryByLabelText("dataConnect.apiCatalog.baseUrl")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("dataConnect.namePlaceholder"), {
      target: { value: "Metadata only" },
    });
    fireEvent.click(getFormAction("common.save"));
    await waitFor(() => expect(updateDataConnectRecordMock).toHaveBeenCalledTimes(1));
    expect(
      (updateDataConnectRecordMock.mock.lastCall?.[1] as DataConnectUpdatePayload).connectorConfig,
    ).toBeUndefined();
  });

  it("blocks API editing for an insufficient edition", async () => {
    mockSensitiveVariableEditCatalog([]);
    entitlementState.snapshot = { edition: "community", capabilities: [], extensions: [] };
    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
    await screen.findByText("dataConnect.apiCatalog.unavailable");
    expect(getFormAction("common.save")).toBeDisabled();
    expect(getFormAction("common.testConnection")).toBeDisabled();
    expect(updateDataConnectRecordMock).not.toHaveBeenCalled();
  });

  it("marks a draft test result stale after a subsequent API configuration edit", async () => {
    permissionState.values.add("catalog:create");
    mockSensitiveVariableEditCatalog([]);
    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
    const address = await screen.findByLabelText("dataConnect.apiCatalog.baseUrl");
    fireEvent.change(address, { target: { value: "https://api.example.com/v2/" } });
    fireEvent.click(getFormAction("common.testConnection"));
    fireEvent.click(
      await screen.findByRole("button", { name: "dataConnect.apiCatalog.startTest" }),
    );
    await screen.findAllByText("dataConnect.apiCatalog.connectionSuccess");
    expect(
      (testDataConnectConfigMock.mock.lastCall?.[0] as DataConnectMutationPayload).connectorConfig
        .base_url,
    ).toBe("https://api.example.com/v2/");
    expect(
      (testDataConnectConfigMock.mock.lastCall?.[1] as { signal: AbortSignal }).signal,
    ).toBeInstanceOf(AbortSignal);
    fireEvent.click(screen.getByRole("button", { name: "common.close" }));
    fireEvent.change(address, { target: { value: "https://api.example.com/v3/" } });
    await screen.findByText("dataConnect.apiCatalog.staleResult");
    expect(updateDataConnectRecordMock).not.toHaveBeenCalled();
  });

  it("normalizes SQL Server schemas and options in the connection test request", async () => {
    permissionState.values.add("catalog:create");
    mockSQLServerEditCatalog({ "connection timeout": 15, encrypt: true });

    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);

    await screen.findByDisplayValue("sqlserver-orders");
    fireEvent.click(screen.getByRole("button", { name: "common.testConnection" }));

    await waitFor(() => {
      expect(testDataConnectConfigMock).toHaveBeenCalledWith({
        connectorConfig: {
          database: "orders",
          host: "sqlserver.example.com",
          options: { "connection timeout": 15, encrypt: true },
          password: "test-password",
          port: 1433,
          schemas: ["sales", "audit"],
          username: "readonly_user",
        },
        connectorType: "sqlserver",
      });
    });
  });

  it.each([
    ["mysql", "time_zone", undefined],
    ["mysql", "time_zone", "Asia/Shanghai"],
    ["mysql", "time_zone", "-08:00"],
    ["postgresql", "timezone", undefined],
    ["postgresql", "timezone", ""],
    ["postgresql", "timezone", "+08:00"],
  ] as const)(
    "preserves %s %s=%j in connection tests and saved payloads",
    async (type, key, zone) => {
      permissionState.values.add("catalog:create");
      const options = zone === undefined ? {} : { [key]: zone };
      mockSQLServerEditCatalog(options, {}, type);
      getDataConnectConnectorTypeMock.mockResolvedValue({
        available: true,
        category: "table",
        description: "",
        enabled: true,
        fieldConfig: {
          host: connectorField("Host", "string", true),
          options: connectorField("Options", "object", false),
        },
        mode: "local",
        name: type,
        type,
      });
      render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
      await screen.findByDisplayValue("sqlserver-orders");
      fireEvent.click(screen.getByRole("button", { name: "common.testConnection" }));
      await waitFor(() => expect(testDataConnectConfigMock).toHaveBeenCalled());
      const tested = testDataConnectConfigMock.mock.lastCall?.[0] as {
        connectorType: string;
        connectorConfig: Record<string, unknown>;
      };
      expect(tested.connectorType).toBe(type);
      expect(tested.connectorConfig.options).toEqual(options);
      fireEvent.change(screen.getByDisplayValue("sqlserver.example.com"), {
        target: { value: "sqlserver-updated.example.com" },
      });
      fireEvent.click(screen.getByRole("button", { name: "common.save" }));
      await waitFor(() =>
        expect(updateDataConnectRecordMock).toHaveBeenCalledWith(
          "catalog-sqlserver",
          expect.objectContaining({ connectorType: type }),
          { skipErrorToast: true },
        ),
      );
      const saved = updateDataConnectRecordMock.mock.lastCall?.[1] as {
        connectorConfig: Record<string, unknown>;
      };
      expect(saved.connectorConfig.options).toEqual(options);
    },
  );

  it("blocks connection tests and saving when a MySQL time_zone is empty", async () => {
    permissionState.values.add("catalog:create");
    mockSQLServerEditCatalog({ time_zone: "" }, {}, "mysql");
    getDataConnectConnectorTypeMock.mockResolvedValue({
      available: true,
      category: "table",
      description: "",
      enabled: true,
      fieldConfig: {
        host: connectorField("Host", "string", true),
        options: connectorField("Options", "object", false),
      },
      mode: "local",
      name: "mysql",
      type: "mysql",
    });

    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);
    fireEvent.change(await screen.findByDisplayValue("sqlserver.example.com"), {
      target: { value: "mysql-updated.example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "common.testConnection" }));
    await screen.findByText("dataConnect.optionEditor.errors.nonEmptyText");
    expect(testDataConnectConfigMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(document.querySelector(".ant-form-item-has-error")).not.toBeNull());
    expect(updateDataConnectRecordMock).not.toHaveBeenCalled();
  });

  it("rejects invalid structured option values before testing the connection", async () => {
    permissionState.values.add("catalog:create");
    mockSQLServerEditCatalog({ encrypt: "true" });

    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);

    await screen.findByDisplayValue("sqlserver-orders");
    fireEvent.click(screen.getByRole("button", { name: "common.testConnection" }));

    await waitFor(() => expect(document.querySelector(".ant-form-item-has-error")).not.toBeNull());
    expect(screen.getAllByText("dataConnect.optionEditor.errors.boolean")).toHaveLength(1);
    expect(testDataConnectConfigMock).not.toHaveBeenCalled();
  });

  it("omits options when the last structured parameter is removed", async () => {
    permissionState.values.add("catalog:create");
    mockSQLServerEditCatalog({ encrypt: true });

    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);

    await screen.findByDisplayValue("sqlserver-orders");
    fireEvent.click(screen.getByRole("button", { name: "dataConnect.optionEditor.remove" }));
    fireEvent.click(screen.getByRole("button", { name: "common.testConnection" }));

    await waitFor(() => {
      expect(testDataConnectConfigMock).toHaveBeenCalledWith({
        connectorConfig: {
          database: "orders",
          host: "sqlserver.example.com",
          password: "test-password",
          port: 1433,
          schemas: ["sales", "audit"],
          username: "readonly_user",
        },
        connectorType: "sqlserver",
      });
    });
  });

  it("omits null options returned by the backend from the connection test", async () => {
    permissionState.values.add("catalog:create");
    mockSQLServerEditCatalog(null);

    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);

    await screen.findByDisplayValue("sqlserver-orders");
    fireEvent.click(screen.getByRole("button", { name: "common.testConnection" }));

    await waitFor(() => {
      expect(testDataConnectConfigMock).toHaveBeenCalledWith({
        connectorConfig: {
          database: "orders",
          host: "sqlserver.example.com",
          password: "test-password",
          port: 1433,
          schemas: ["sales", "audit"],
          username: "readonly_user",
        },
        connectorType: "sqlserver",
      });
    });
  });

  it("omits empty optional encrypted fields from the connection test", async () => {
    permissionState.values.add("catalog:create");
    mockSQLServerEditCatalog({}, { api_token: "" });

    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);

    await screen.findByDisplayValue("sqlserver-orders");
    fireEvent.click(screen.getByRole("button", { name: "common.testConnection" }));

    await waitFor(() => {
      expect(testDataConnectConfigMock).toHaveBeenCalledWith({
        connectorConfig: {
          database: "orders",
          host: "sqlserver.example.com",
          options: {},
          password: "test-password",
          port: 1433,
          schemas: ["sales", "audit"],
          username: "readonly_user",
        },
        connectorType: "sqlserver",
      });
    });
  });

  it("trims and preserves empty or null-like values outside options", async () => {
    permissionState.values.add("catalog:create");
    mockSQLServerEditCatalog(
      {},
      {
        application_name: "   ",
        host: "  null  ",
        password: "  padded-password  ",
        session_settings: { ansi_nulls: true },
      },
    );

    render(<DataConnectFormScene mode="edit" recordId="catalog-sqlserver" />);

    await screen.findByDisplayValue("sqlserver-orders");
    fireEvent.click(screen.getByRole("button", { name: "common.testConnection" }));

    await waitFor(() => {
      expect(testDataConnectConfigMock).toHaveBeenCalledWith({
        connectorConfig: {
          application_name: "",
          database: "orders",
          host: "null",
          options: {},
          password: "  padded-password  ",
          port: 1433,
          schemas: ["sales", "audit"],
          session_settings: { ansi_nulls: true },
          username: "readonly_user",
        },
        connectorType: "sqlserver",
      });
    });
  });

  it(
    "社区版显示 SQL Server 版本提示,并服从服务端 available 禁用选择",
    async () => {
      permissionState.values = new Set(["catalog:create"]);
      entitlementState.snapshot = {
        capabilities: [],
        edition: "community",
        extensions: [],
      };
      listDataConnectConnectorTypesMock.mockResolvedValue([sqlServerConnectorType(true, false)]);

      render(
        <MemoryRouter>
          <DataConnectFormScene mode="create" />
        </MemoryRouter>,
      );

      const sqlServerButton = await findConnectorCard("SQL Server");

      expect(sqlServerButton.hasAttribute("disabled")).toBe(true);
      expect(sqlServerButton.textContent).toContain("dataConnect.connectorTypeUnavailable");
      expect(sqlServerButton.textContent).not.toContain("dataConnect.connectorTypeDisabled");
      expect(
        within(sqlServerButton.parentElement!).getByRole("button", {
          name: /^dataConnect\.connectorTypeUnlock common\.entitlement\.editionsShort\./,
        }),
      ).toHaveAttribute("aria-haspopup", "dialog");
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );

  it(
    "专业版及以上隐藏 SQL Server 的升级提示",
    async () => {
      permissionState.values = new Set(["catalog:create"]);
      entitlementState.snapshot = {
        capabilities: [],
        edition: "professional",
        extensions: [],
      };
      listDataConnectConnectorTypesMock.mockResolvedValue([sqlServerConnectorType(true, true)]);

      render(
        <MemoryRouter>
          <DataConnectFormScene mode="create" />
        </MemoryRouter>,
      );

      const sqlServerButton = await findConnectorCard("SQL Server");

      expect(sqlServerButton.hasAttribute("disabled")).toBe(false);
      expect(
        within(sqlServerButton.parentElement!).queryByRole("button", {
          name: /^dataConnect\.connectorTypeUnlock common\.entitlement\.editionsShort\./,
        }),
      ).not.toBeInTheDocument();
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );

  it.each([
    ["professional", false],
    ["enterprise", true],
    ["industry", true],
  ])(
    "HANA 在 %s 档位显示对应企业版门控",
    async (edition, available) => {
      permissionState.values = new Set(["catalog:create"]);
      entitlementState.snapshot = { capabilities: [], edition, extensions: [] };
      listDataConnectConnectorTypesMock.mockResolvedValue([
        {
          available,
          category: "table",
          description: "",
          enabled: true,
          fieldConfig: {},
          mode: "local",
          name: "SAP HANA",
          requiredEdition: "enterprise",
          type: "hana",
        },
      ]);

      render(
        <MemoryRouter>
          <DataConnectFormScene mode="create" />
        </MemoryRouter>,
      );
      const hanaButton = await findConnectorCard("SAP HANA");
      expect(hanaButton.hasAttribute("disabled")).toBe(!available);
      if (available) {
        expect(
          within(hanaButton.parentElement!).queryByRole("button", {
            name: /^dataConnect\.connectorTypeUnlock common\.entitlement\.editionsShort\./,
          }),
        ).not.toBeInTheDocument();
        expect(hanaButton.textContent).not.toContain("dataConnect.connectorTypeUnavailable");
      } else {
        expect(
          within(hanaButton.parentElement!).getByRole("button", {
            name: /^dataConnect\.connectorTypeUnlock common\.entitlement\.editionsShort\./,
          }),
        ).toHaveAttribute("aria-haspopup", "dialog");
        expect(hanaButton.textContent).toContain("dataConnect.connectorTypeUnavailable");
      }
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );

  it(
    "SQL Server 停用状态与版本不足提示独立展示",
    async () => {
      permissionState.values = new Set(["catalog:create"]);
      entitlementState.snapshot = {
        capabilities: [],
        edition: "community",
        extensions: [],
      };
      listDataConnectConnectorTypesMock.mockResolvedValue([sqlServerConnectorType(false, true)]);

      render(
        <MemoryRouter>
          <DataConnectFormScene mode="create" />
        </MemoryRouter>,
      );

      const sqlServerButton = await findConnectorCard("SQL Server");

      expect(sqlServerButton.hasAttribute("disabled")).toBe(true);
      expect(sqlServerButton.textContent).toContain("dataConnect.connectorTypeDisabled");
      expect(sqlServerButton.textContent).not.toContain("dataConnect.connectorTypeUnavailable");
      expect(
        within(sqlServerButton.parentElement!).getByRole("button", {
          name: /^dataConnect\.connectorTypeUnlock common\.entitlement\.editionsShort\./,
        }),
      ).toHaveAttribute("aria-haspopup", "dialog");
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );

  it(
    "连接器同时不可用且停用时优先显示停用标签",
    async () => {
      permissionState.values = new Set(["catalog:create"]);
      entitlementState.snapshot = {
        capabilities: [],
        edition: "community",
        extensions: [],
      };
      listDataConnectConnectorTypesMock.mockResolvedValue([sqlServerConnectorType(false, false)]);

      render(
        <MemoryRouter>
          <DataConnectFormScene mode="create" />
        </MemoryRouter>,
      );

      const sqlServerButton = await findConnectorCard("SQL Server");

      expect(sqlServerButton.hasAttribute("disabled")).toBe(true);
      expect(sqlServerButton.textContent).not.toContain("dataConnect.connectorTypeUnavailable");
      expect(sqlServerButton.textContent).toContain("dataConnect.connectorTypeDisabled");
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );

  it(
    "creates a SQL Server catalog with the default port",
    async () => {
      permissionState.values = new Set(["catalog:create"]);
      getDataConnectConnectorTypeMock.mockResolvedValue({
        category: "table",
        description: "Microsoft SQL Server 关系型数据库连接器",
        enabled: true,
        fieldConfig: {
          database: connectorField("数据库名", "string", true),
          host: connectorField("主机地址", "string", true),
          password: connectorField("密码", "string", true, true),
          port: connectorField("端口号", "integer", true),
          username: connectorField("用户名", "string", true),
        },
        mode: "local",
        name: "SQL Server",
        type: "sqlserver",
      });
      listDataConnectConnectorTypesMock.mockResolvedValue([
        {
          available: true,
          category: "table",
          description: "Microsoft SQL Server 关系型数据库连接器",
          enabled: true,
          fieldConfig: {
            host: connectorField("主机地址", "string", true),
            port: connectorField("端口号", "integer", true),
            username: connectorField("用户名", "string", true),
            password: connectorField("密码", "string", true, true),
            database: connectorField("数据库名", "string", true),
          },
          mode: "local",
          name: "SQL Server",
          type: "sqlserver",
        },
      ]);

      render(<DataConnectFormScene mode="create" />);

      fireEvent.click(await findConnectorCard("SQL Server"));
      fireEvent.click(screen.getByRole("button", { name: "common.next" }));

      fireEvent.change(await screen.findByPlaceholderText("dataConnect.namePlaceholder"), {
        target: { value: "sqlserver-orders" },
      });
      expect(getDataConnectConnectorTypeMock).toHaveBeenCalledWith("sqlserver");
      fireEvent.change(screen.getByPlaceholderText("例如 db.example.internal"), {
        target: { value: "sqlserver.example.com" },
      });
      fireEvent.change(screen.getByPlaceholderText("例如 readonly_user"), {
        target: { value: "readonly_user" },
      });
      fireEvent.change(screen.getByPlaceholderText("dataConnect.encryptedFieldPlaceholder"), {
        target: { value: "test-password" },
      });
      fireEvent.change(screen.getByPlaceholderText("例如 supply_chain"), {
        target: { value: "orders" },
      });
      fireEvent.click(screen.getByRole("button", { name: "common.confirm" }));

      await waitFor(() => {
        expect(createDataConnectRecordMock).toHaveBeenCalledWith(
          {
            connectorConfig: {
              database: "orders",
              host: "sqlserver.example.com",
              password: "test-password",
              port: 1433,
              username: "readonly_user",
            },
            connectorType: "sqlserver",
            description: "",
            enabled: true,
            healthCheckSchedule: { cronExpr: undefined, mode: "inherit" },
            name: "sqlserver-orders",
            tags: [],
          },
          { skipErrorToast: true },
        );
      });
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );

  it(
    "creates a StarRocks connection in the default catalog with automatic database discovery",
    async () => {
      permissionState.values = new Set(["catalog:create"]);
      getDataConnectConnectorTypeMock.mockResolvedValue(starrocksConnector);
      listDataConnectConnectorTypesMock.mockResolvedValue([starrocksConnector]);
      render(<DataConnectFormScene mode="create" />);

      fireEvent.click(await findConnectorCard("StarRocks"));
      fireEvent.click(getFormAction("common.next"));
      fireEvent.change(await screen.findByPlaceholderText("dataConnect.namePlaceholder"), {
        target: { value: "starrocks-orders" },
      });
      fireEvent.change(screen.getByPlaceholderText("例如 db.example.internal"), {
        target: { value: "fe.example.com" },
      });
      fireEvent.change(screen.getByPlaceholderText("例如 readonly_user"), {
        target: { value: "reader" },
      });
      fireEvent.click(getFormAction("common.confirm"));

      await waitFor(() => expect(createDataConnectRecordMock).toHaveBeenCalled());
      expect(createDataConnectRecordMock.mock.lastCall?.[0]).toMatchObject({
        connectorType: "starrocks",
        connectorConfig: {
          host: "fe.example.com",
          port: 9030,
          source_catalog: "default_catalog",
          username: "reader",
        },
      });
      expect(
        (createDataConnectRecordMock.mock.lastCall?.[0] as DataConnectMutationPayload)
          .connectorConfig.databases,
      ).toBeUndefined();
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );

  it(
    "keeps invalid StarRocks port input in the field and blocks creation until corrected",
    async () => {
      permissionState.values = new Set(["catalog:create"]);
      getDataConnectConnectorTypeMock.mockResolvedValue(starrocksConnector);
      listDataConnectConnectorTypesMock.mockResolvedValue([starrocksConnector]);
      testDataConnectConfigMock.mockResolvedValue({ success: true });
      render(<DataConnectFormScene mode="create" />);

      fireEvent.click(await findConnectorCard("StarRocks"));
      fireEvent.click(getFormAction("common.next"));
      fireEvent.change(await screen.findByPlaceholderText("dataConnect.namePlaceholder"), {
        target: { value: "starrocks-orders" },
      });
      fireEvent.change(screen.getByPlaceholderText("例如 db.example.internal"), {
        target: { value: "fe.example.com" },
      });
      fireEvent.change(screen.getByPlaceholderText("例如 readonly_user"), {
        target: { value: "reader" },
      });

      const port = screen.getByDisplayValue("9030");
      for (const value of ["abc", "0", "65536", "-1", "1.5", "", "   "]) {
        const errorKey = value.trim() === "" ? "common.required" : "dataConnect.portInvalid";
        fireEvent.change(port, { target: { value } });
        fireEvent.blur(port);
        fireEvent.click(getFormAction("common.confirm"));

        expect(port).toHaveValue(value);
        await waitFor(() => expect(port).toHaveAccessibleDescription(errorKey));
        expect(port).toHaveAttribute("aria-invalid", "true");
        expect(createDataConnectRecordMock).not.toHaveBeenCalled();

        fireEvent.change(port, { target: { value: "9030" } });
        await waitFor(() => expect(port).not.toHaveAttribute("aria-invalid"));
      }

      fireEvent.change(port, { target: { value: "1" } });
      fireEvent.click(getFormAction("common.testConnection"));
      await waitFor(() => expect(testDataConnectConfigMock).toHaveBeenCalledTimes(1));
      expect(testDataConnectConfigMock.mock.lastCall?.[0]).toMatchObject({
        connectorConfig: { port: 1 },
      });

      fireEvent.change(port, { target: { value: " 65535 " } });
      fireEvent.click(getFormAction("common.confirm"));
      await waitFor(() => expect(createDataConnectRecordMock).toHaveBeenCalledTimes(1));
      expect(createDataConnectRecordMock.mock.lastCall?.[0]).toMatchObject({
        connectorConfig: { port: 65535 },
      });
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );

  it(
    "validates an optional port on another connector and omits it when cleared",
    async () => {
      permissionState.values = new Set(["catalog:create"]);
      const postgres: DataConnectConnectorType = {
        available: true,
        category: "table",
        description: "",
        enabled: true,
        fieldConfig: { port: connectorField("Port", "integer", false) },
        mode: "local",
        name: "PostgreSQL",
        type: "postgresql",
      };
      getDataConnectConnectorTypeMock.mockResolvedValue(postgres);
      listDataConnectConnectorTypesMock.mockResolvedValue([postgres]);
      testDataConnectConfigMock.mockResolvedValue({ success: true });
      render(<DataConnectFormScene mode="create" />);

      fireEvent.click(await findConnectorCard("PostgreSQL"));
      fireEvent.click(getFormAction("common.next"));
      fireEvent.change(await screen.findByPlaceholderText("dataConnect.namePlaceholder"), {
        target: { value: "postgres-orders" },
      });

      const port = screen.getByDisplayValue("5432");
      fireEvent.change(port, { target: { value: "65536" } });
      fireEvent.click(getFormAction("common.confirm"));
      await waitFor(() => expect(port).toHaveAccessibleDescription("dataConnect.portInvalid"));
      expect(createDataConnectRecordMock).not.toHaveBeenCalled();

      fireEvent.change(port, { target: { value: "   " } });
      fireEvent.click(getFormAction("common.testConnection"));
      await waitFor(() =>
        expect(testDataConnectConfigMock).toHaveBeenCalledWith({
          connectorConfig: {},
          connectorType: "postgresql",
        }),
      );

      fireEvent.change(port, { target: { value: "5433" } });
      fireEvent.click(getFormAction("common.confirm"));
      await waitFor(() => expect(createDataConnectRecordMock).toHaveBeenCalledTimes(1));
      expect(createDataConnectRecordMock.mock.lastCall?.[0]).toMatchObject({
        connectorConfig: { port: 5433 },
        connectorType: "postgresql",
      });
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );

  it(
    "uses the saved StarRocks catalog and database scope when testing an edited connection",
    async () => {
      permissionState.values.add("catalog:create");
      getDataConnectConnectorTypeMock.mockResolvedValue(starrocksConnector);
      listDataConnectConnectorTypesMock.mockResolvedValue([starrocksConnector]);
      const connectorConfig = {
        host: "fe.example.com",
        port: 9130,
        source_catalog: "analytics_catalog",
        databases: ["Sales"],
        username: "reader",
      };
      getDataConnectRecordMock.mockResolvedValue({
        id: "starrocks-orders",
        name: "orders",
        connectorType: "starrocks",
        connectorConfig,
        enabled: true,
        type: "physical",
        operations: ["modify", "view_detail"],
      });
      render(<DataConnectFormScene mode="edit" recordId="starrocks-orders" />);

      expect(await screen.findByDisplayValue("analytics_catalog")).toBeInTheDocument();
      expect(screen.getByText("Sales")).toBeInTheDocument();
      fireEvent.click(getFormAction("common.testConnection"));
      await waitFor(() =>
        expect(testDataConnectConfigMock).toHaveBeenCalledWith({
          connectorType: "starrocks",
          connectorConfig,
        }),
      );
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );

  it(
    "creates an Oracle catalog with a service name and the default port",
    async () => {
      permissionState.values = new Set(["catalog:create"]);
      const oracleConnector: DataConnectConnectorType = {
        available: true,
        category: "table",
        description: "Oracle 关系型数据库连接器",
        enabled: true,
        fieldConfig: {
          host: connectorField("主机地址", "string", true),
          port: connectorField("端口号", "integer", true),
          username: connectorField("用户名", "string", true),
          password: connectorField("密码", "string", true, true),
          service_name: connectorField("服务名", "string", true),
          schemas: connectorField("Schema 列表", "array", false),
          options: connectorField("连接参数", "object", false),
        },
        mode: "local",
        name: "Oracle",
        type: "oracle",
      };
      getDataConnectConnectorTypeMock.mockResolvedValue(oracleConnector);
      listDataConnectConnectorTypesMock.mockResolvedValue([oracleConnector]);

      render(<DataConnectFormScene mode="create" />);

      fireEvent.click(await findConnectorCard("Oracle"));
      fireEvent.click(screen.getByRole("button", { name: "common.next" }));

      fireEvent.change(await screen.findByPlaceholderText("dataConnect.namePlaceholder"), {
        target: { value: "oracle-orders" },
      });
      expect(getDataConnectConnectorTypeMock).toHaveBeenCalledWith("oracle");
      fireEvent.change(screen.getByPlaceholderText("例如 db.example.internal"), {
        target: { value: "oracle.example.com" },
      });
      fireEvent.change(screen.getByPlaceholderText("例如 readonly_user"), {
        target: { value: "readonly_user" },
      });
      fireEvent.change(screen.getByPlaceholderText("dataConnect.encryptedFieldPlaceholder"), {
        target: { value: "test-password" },
      });
      fireEvent.click(screen.getByRole("button", { name: "common.confirm" }));
      await screen.findByText("common.required");
      expect(createDataConnectRecordMock).not.toHaveBeenCalled();

      fireEvent.change(screen.getByPlaceholderText("例如 ORCLPDB1"), {
        target: { value: "ORCLPDB1" },
      });
      fireEvent.click(screen.getByRole("button", { name: "common.confirm" }));

      await waitFor(() => {
        expect(createDataConnectRecordMock).toHaveBeenCalledWith(
          {
            connectorConfig: {
              host: "oracle.example.com",
              password: "test-password",
              port: 1521,
              service_name: "ORCLPDB1",
              username: "readonly_user",
            },
            connectorType: "oracle",
            description: "",
            enabled: true,
            healthCheckSchedule: { cronExpr: undefined, mode: "inherit" },
            name: "oracle-orders",
            tags: [],
          },
          { skipErrorToast: true },
        );
      });
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );
  it(
    "creates a HANA catalog with a required tenant database on port 30015 without TLS options",
    async () => {
      permissionState.values = new Set(["catalog:create"]);
      const hanaConnector: DataConnectConnectorType = {
        available: true,
        category: "table",
        description: "SAP HANA 关系型数据库连接器",
        enabled: true,
        fieldConfig: {
          host: connectorField("主机地址", "string", true),
          port: connectorField("端口号", "integer", true),
          username: connectorField("用户名", "string", true),
          password: connectorField("密码", "string", true, true),
          database: connectorField("租户数据库名", "string", true),
          schemas: connectorField("Schema 列表", "array", false),
          options: connectorField("连接参数", "object", false),
        },
        mode: "local",
        name: "SAP HANA",
        type: "hana",
      };
      getDataConnectConnectorTypeMock.mockResolvedValue(hanaConnector);
      listDataConnectConnectorTypesMock.mockResolvedValue([hanaConnector]);

      render(<DataConnectFormScene mode="create" />);
      fireEvent.click(await findConnectorCard("SAP HANA"));
      fireEvent.click(screen.getByRole("button", { name: "common.next" }));

      fireEvent.change(await screen.findByPlaceholderText("dataConnect.namePlaceholder"), {
        target: { value: "hana-analytics" },
      });
      expect(getDataConnectConnectorTypeMock).toHaveBeenCalledWith("hana");
      fireEvent.change(screen.getByPlaceholderText("例如 db.example.internal"), {
        target: { value: "hana.example.com" },
      });
      fireEvent.change(screen.getByPlaceholderText("例如 readonly_user"), {
        target: { value: "readonly_user" },
      });
      fireEvent.change(screen.getByPlaceholderText("dataConnect.encryptedFieldPlaceholder"), {
        target: { value: "test-password" },
      });
      fireEvent.click(screen.getByRole("button", { name: "common.confirm" }));
      await screen.findByText("common.required");
      expect(createDataConnectRecordMock).not.toHaveBeenCalled();

      fireEvent.change(screen.getByPlaceholderText("例如 TENANT_DB"), {
        target: { value: "TENANT_DB" },
      });
      fireEvent.click(screen.getByRole("button", { name: "common.confirm" }));
      await waitFor(() => {
        expect(createDataConnectRecordMock).toHaveBeenCalledWith(
          {
            connectorConfig: {
              host: "hana.example.com",
              password: "test-password",
              port: 30015,
              database: "TENANT_DB",
              username: "readonly_user",
            },
            connectorType: "hana",
            description: "",
            enabled: true,
            healthCheckSchedule: { cronExpr: undefined, mode: "inherit" },
            name: "hana-analytics",
            tags: [],
          },
          { skipErrorToast: true },
        );
      });
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );

  it("replaces HANA defaults when switching to PostgreSQL without edited fields", async () => {
    permissionState.values = new Set(["catalog:create"]);
    const hana = {
      available: true,
      category: "table",
      description: "",
      enabled: true,
      fieldConfig: {
        port: connectorField("Port", "integer", false),
        options: connectorField("Options", "object", false),
      },
      mode: "local",
      name: "SAP HANA",
      type: "hana",
    } as DataConnectConnectorType;
    const postgres = {
      ...hana,
      name: "PostgreSQL",
      type: "postgresql",
    };
    listDataConnectConnectorTypesMock.mockResolvedValue([hana, postgres]);
    getDataConnectConnectorTypeMock.mockImplementation((type: string) =>
      Promise.resolve(type === "hana" ? hana : postgres),
    );

    render(<DataConnectFormScene mode="create" />);
    fireEvent.click(await findConnectorCard("SAP HANA"));
    fireEvent.click(screen.getByRole("button", { name: "common.next" }));
    expect(await screen.findByDisplayValue("30015")).toBeTruthy();
    expect(screen.queryByDisplayValue('{"tls":true}')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "common.previous" }));
    fireEvent.click(await findConnectorCard("PostgreSQL"));
    expect(modalConfirmMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "common.next" }));
    await screen.findByPlaceholderText("dataConnect.namePlaceholder");
    expect(screen.queryByDisplayValue("30015")).toBeNull();
    expect(screen.getByDisplayValue("5432")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "common.testConnection" }));
    await waitFor(() =>
      expect(testDataConnectConfigMock).toHaveBeenCalledWith({
        connectorConfig: { port: 5432 },
        connectorType: "postgresql",
      }),
    );
  }, 20_000);

  it(
    "preserves edited fields until continuing with a different connector",
    async () => {
      permissionState.values = new Set(["catalog:create"]);
      const hana = {
        available: true,
        category: "table",
        description: "",
        enabled: true,
        fieldConfig: {
          host: connectorField("Host", "string", false),
          options: connectorField("Options", "object", false),
        },
        mode: "local",
        name: "SAP HANA",
        type: "hana",
      } as DataConnectConnectorType;
      const postgres = { ...hana, name: "PostgreSQL", type: "postgresql" };
      listDataConnectConnectorTypesMock.mockResolvedValue([hana, postgres]);
      getDataConnectConnectorTypeMock.mockImplementation((type: string) =>
        Promise.resolve(type === "hana" ? hana : postgres),
      );

      render(<DataConnectFormScene mode="create" />);
      fireEvent.click(await findConnectorCard("SAP HANA"));
      fireEvent.click(getFormAction("common.next"));
      const host = await screen.findByPlaceholderText("例如 db.example.internal");
      fireEvent.change(host, { target: { value: "hana.example.com" } });
      fireEvent.click(screen.getByText("dataConnect.optionEditor.title"));
      fireEvent.mouseDown(screen.getByRole("combobox", { name: "dataConnect.optionEditor.add" }));
      fireEvent.click(
        await screen.findByText("dataConnect.optionEditor.labels.tls (tls)", {
          selector: ".ant-select-item-option-content",
        }),
      );
      fireEvent.mouseDown(
        screen.getByRole("combobox", { name: "dataConnect.optionEditor.labels.tls (tls)" }),
      );
      fireEvent.click(
        await screen.findByText("dataConnect.switchOn", {
          selector: ".ant-select-item-option-content",
        }),
      );
      fireEvent.change(screen.getByPlaceholderText("dataConnect.namePlaceholder"), {
        target: { value: "Shared name" },
      });
      fireEvent.click(getFormAction("common.previous"));
      fireEvent.click(await findConnectorCard("SAP HANA"));
      expect(modalConfirmMock).not.toHaveBeenCalled();
      fireEvent.click(getFormAction("common.next"));
      expect(await screen.findByDisplayValue("hana.example.com")).toBeTruthy();
      fireEvent.click(getFormAction("common.previous"));
      fireEvent.click(await findConnectorCard("PostgreSQL"));
      expect(modalConfirmMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "dataConnect.changeConnectorTitle",
          content: "dataConnect.changeConnectorDescription",
        }),
      );
      expect(await findConnectorCard("SAP HANA")).toHaveAttribute("aria-pressed", "true");

      const onOk = modalConfirmMock.mock.calls[0]?.[0]?.onOk;
      if (!onOk) throw new Error("Expected connector change confirmation");
      await act(async () => {
        await onOk();
      });
      fireEvent.click(await findConnectorCard("SAP HANA"));
      expect(modalConfirmMock).toHaveBeenCalledTimes(1);
      fireEvent.click(getFormAction("common.next"));
      expect(await screen.findByDisplayValue("hana.example.com")).toBeTruthy();
      expect(
        screen
          .getByRole("combobox", { name: "dataConnect.optionEditor.labels.tls (tls)" })
          .closest(".ant-select"),
      ).toHaveTextContent("dataConnect.switchOn");
      fireEvent.click(getFormAction("common.previous"));
      fireEvent.click(await findConnectorCard("PostgreSQL"));
      const confirmSwitch = modalConfirmMock.mock.calls[1]?.[0]?.onOk;
      if (!confirmSwitch) throw new Error("Expected connector change confirmation");
      await act(async () => {
        await confirmSwitch();
      });
      fireEvent.click(getFormAction("common.next"));
      await screen.findByPlaceholderText("dataConnect.namePlaceholder");
      expect(screen.getByDisplayValue("Shared name")).toBeTruthy();
      expect(screen.queryByDisplayValue("hana.example.com")).toBeNull();
      expect(
        screen.queryByRole("combobox", { name: "dataConnect.optionEditor.labels.tls (tls)" }),
      ).toBeNull();
      fireEvent.click(getFormAction("common.testConnection"));
      await waitFor(() =>
        expect(testDataConnectConfigMock).toHaveBeenCalledWith({
          connectorConfig: {},
          connectorType: "postgresql",
        }),
      );
    },
    HEAVY_SCENE_TIMEOUT_MS,
  );
});

function connectorField(_name: string, type: string, required: boolean, encrypted = false) {
  return {
    encrypted,
    required,
    type,
  };
}

function createDeferred<T>() {
  let resolve: (value: T) => void;
  let reject: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });

  return {
    promise,
    reject: (reason?: unknown) => reject(reason),
    resolve: (value: T) => resolve(value),
  };
}

const starrocksConnector: DataConnectConnectorType = {
  available: true,
  category: "table",
  description: "",
  enabled: true,
  fieldConfig: {
    host: connectorField("Host", "string", true),
    port: connectorField("Port", "integer", true),
    username: connectorField("Username", "string", true),
    password: connectorField("Password", "string", false, true),
    source_catalog: connectorField("Source catalog", "string", false),
    databases: connectorField("Database list", "array", false),
  },
  mode: "local",
  name: "StarRocks",
  type: "starrocks",
};

function sqlServerConnectorType(enabled: boolean, available: boolean): DataConnectConnectorType {
  return {
    available,
    category: "table",
    description: "",
    enabled,
    fieldConfig: {},
    mode: "local",
    name: "SQL Server",
    requiredEdition: "professional",
    type: "sqlserver",
  };
}

function mockSQLServerEditCatalog(
  options: unknown,
  connectorConfigOverrides: Record<string, unknown> = {},
  connectorType = "sqlserver",
) {
  listDataConnectConnectorTypesMock.mockResolvedValue([
    {
      available: true,
      category: "table",
      description: "",
      enabled: true,
      fieldConfig: {
        host: connectorField("主机地址", "string", true),
        port: connectorField("端口号", "integer", true),
        username: connectorField("用户名", "string", true),
        password: connectorField("密码", "string", true, true),
        database: connectorField("数据库名", "string", true),
        schemas: connectorField("Schema 列表", "array", false),
        options: connectorField("连接参数", "object", false),
        application_name: connectorField("应用名称", "string", false),
        session_settings: connectorField("会话设置", "object", false),
        api_token: connectorField("API Token", "string", false, true),
      },
      mode: "local",
      name: "SQL Server",
      type: connectorType,
    },
  ]);
  getDataConnectRecordMock.mockResolvedValue({
    category: "table",
    connectorConfig: {
      database: "orders",
      host: "sqlserver.example.com",
      options,
      password: "test-password",
      port: 1433,
      schemas: ["sales", "audit"],
      username: "readonly_user",
      ...connectorConfigOverrides,
    },
    connectorType,
    createTime: "-",
    creatorName: "-",
    description: "",
    enabled: true,
    healthCheckResult: "",
    healthStatus: "healthy",
    id: "catalog-sqlserver",
    lastCheckTime: "-",
    metadata: {},
    mode: "local",
    name: "sqlserver-orders",
    operations: ["modify", "view_detail"],
    status: "enabled",
    tags: [],
    type: "physical",
    updateTime: "-",
    updaterName: "-",
  });
}

function mockSensitiveVariableEditCatalog(
  declaration: unknown,
  overrides: Record<string, unknown> = {},
) {
  const connector: DataConnectConnectorType = {
    available: true,
    category: "api",
    description: "",
    enabled: true,
    fieldConfig: {
      base_url: connectorField("Service address", "string", true),
      variables: connectorField("Variables", "object", false),
      options: connectorField("Options", "object", false),
      login_request: connectorField("Login request", "object", false),
    },
    mode: "local",
    name: "HTTP API",
    type: "http",
    requiredEdition: "professional",
  };
  listDataConnectConnectorTypesMock.mockResolvedValue([connector]);
  getDataConnectConnectorTypeMock.mockResolvedValue(connector);
  getDataConnectRecordMock.mockResolvedValue({
    category: "api",
    connectorConfig: {
      base_url: "https://api.example.com/",
      variables: {
        api_key: {
          value: "private-key",
          sensitive: Array.isArray(declaration) ? declaration.includes("api_key") : declaration,
        },
        arbitrary: {
          value: "private-option",
          sensitive: Array.isArray(declaration) ? declaration.includes("arbitrary") : declaration,
        },
        public_value: { value: "public", sensitive: false },
      },
      ...overrides,
    },
    connectorType: "http",
    id: "catalog-sqlserver",
    name: "sqlserver-orders",
    description: "",
    enabled: true,
    builtin: false,
    expectedUpdateTime: 100,
    operations: ["modify", "view_detail"],
    tags: [],
    mode: "local",
    type: "physical",
  });
}
