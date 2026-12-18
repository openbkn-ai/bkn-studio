/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { precisionPreservingValueText } from "@/framework/request/precision-safe-json";

const getMock = vi.hoisted(() => vi.fn());
const postMock = vi.hoisted(() => vi.fn());

vi.mock("@/framework/request/http", () => ({
  http: { get: getMock, post: postMock },
}));

import {
  createBuildTask,
  getBuildTask,
  mapBuildTask,
  pauseBuildTask,
  snapshotFieldsOf,
} from "@/modules/data-catalog/services/build-task.service";
import { mockBuildTasks, mockResources } from "@/modules/data-catalog/services/mock-db";

describe("snapshotFieldsOf", () => {
  it("retains the effective analyzer for every fulltext field", () => {
    const snapshot = snapshotFieldsOf({
      id: "task-1",
      index_config: {
        incremental_fields: ["updated_at", "revision"],
        primary_key_fields: ["tenant_id", "coupon_code"],
        features: {
          coupon_code: { fulltext: { analyzer: "standard" } },
          status: { fulltext: { analyzer: "hanlp_index" } },
        },
      },
    });

    expect(snapshot.fulltextAnalyzer).toBe("standard");
    expect(snapshot.primaryKeyFields).toEqual(["tenant_id", "coupon_code"]);
    expect(snapshot.incrementalFields).toEqual(["updated_at", "revision"]);
    expect(snapshot.fulltextAnalyzers).toEqual({
      coupon_code: "standard",
      status: "hanlp_index",
    });
  });

  it("uses standard for fulltext fields without an analyzer in the snapshot", () => {
    const snapshot = snapshotFieldsOf({
      id: "task-1",
      index_config: {
        features: {
          title: { fulltext: {} },
          status: { fulltext: { config: { analyzer: "hanlp_index" } } },
        },
      },
    });

    expect(snapshot.fulltextAnalyzer).toBe("standard");
    expect(snapshot.fulltextAnalyzers).toEqual({
      title: "standard",
      status: "hanlp_index",
    });
  });

  it("uses the SmallModel snapshot for vector fields", () => {
    const snapshot = snapshotFieldsOf({
      id: "task-1",
      index_config: {
        features: {
          content: {
            vector: {
              batch_size: 32,
              embedding_dim: 1024,
              max_tokens: 8192,
              model_id: "model-uuid",
              model_name: "bge-m3",
              model_type: "embedding",
            },
          },
        },
      },
    });

    expect(snapshot.embeddingFields).toEqual(["content"]);
    expect(snapshot.embeddingModel).toBe("model-uuid");
    expect(snapshot.embeddingConfigs).toEqual({
      content: {
        batchSize: 32,
        dimensions: 1024,
        maxTokens: 8192,
        modelId: "model-uuid",
        modelName: "bge-m3",
        modelType: "embedding",
      },
    });
  });
});

describe("mapBuildTask", () => {
  it("maps the current schedule name and tolerates responses without it", () => {
    expect(
      mapBuildTask({
        id: "scheduled-task",
        schedule_id: "plan-1",
        schedule_name: "Nightly warehouse rebuild",
        trigger_type: "scheduled",
      }),
    ).toMatchObject({ scheduleId: "plan-1", scheduleName: "Nightly warehouse rebuild" });
    expect(mapBuildTask({ id: "old-task", schedule_id: "deleted-plan" })).toMatchObject({
      scheduleId: "deleted-plan",
      scheduleName: "",
    });
  });

  it("keeps scheduled provenance independent from Task execution failure", () => {
    expect(
      mapBuildTask({
        id: "task-1",
        resource_id: "resource-1",
        schedule_id: "deleted-plan",
        trigger_type: "scheduled",
        status: "failed",
        error_msg: "Build failed",
      }),
    ).toMatchObject({
      scheduleId: "deleted-plan",
      triggerType: "scheduled",
      status: "failed",
      error: "Build failed",
    });
    expect(mapBuildTask({ id: "legacy-task" })).toMatchObject({
      scheduleId: "",
      triggerType: "manual",
    });
  });

  it("keeps backend task times as millisecond timestamps", () => {
    const task = mapBuildTask({
      create_time: 100,
      id: "task-1",
      status: "completed",
      finish_time: 200,
      last_progress_time: 180,
      start_time: 120,
    });

    expect(task.createTime).toBe(100);
    expect(task.startTime).toBe(120);
    expect(task.finishTime).toBe(200);
    expect(task.lastProgressTime).toBe(180);
    expect(task).not.toHaveProperty("createdAt");
    expect(task).not.toHaveProperty("updatedAt");
  });

  it("does not expose a finish time for an active task", () => {
    const task = mapBuildTask({ id: "task-1", last_progress_time: 200, status: "running" });

    expect(task.finishTime).toBeNull();
  });

  it.each(["full", "incremental", "keys"] as const)("retains the batch execute type %s", (type) => {
    const task = mapBuildTask({
      id: "task-1",
      mode: "batch",
      execute_type: type,
    });

    expect(task.executeType).toBe(type);
  });

  it("does not invent an execution type when the backend response is incomplete", () => {
    const task = mapBuildTask({ id: "task-1", mode: "batch" });

    expect(task.executeType).toBeUndefined();
  });

  it("does not assign an execution type to streaming tasks", () => {
    const task = mapBuildTask({ id: "task-1", mode: "streaming" });

    expect(task.executeType).toBeUndefined();
  });

  it("keeps stopping distinct and preserves cancelled", () => {
    expect(mapBuildTask({ id: "task-1", status: "stopping" }).status).toBe("stopping");
    expect(mapBuildTask({ id: "task-2", status: "stopped" }).status).toBe("stopped");
    expect(mapBuildTask({ id: "task-3", status: "cancelled" }).status).toBe("cancelled");
  });
});

describe("getBuildTask", () => {
  it("returns the stored primary key values for a mock task", async () => {
    const task = await getBuildTask("bt-keys-completed-01");

    expect(task?.keys).toHaveLength(4);
    expect(task?.keys?.[0]).toEqual({ customer_id: 101 });
  });

  describe("when using the API", () => {
    beforeEach(() => {
      vi.resetModules();
      vi.stubEnv("VITE_USE_MOCK", "false");
      getMock.mockReset();
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      vi.resetModules();
    });

    it("reads full integer key literals without changing timestamps and counts", async () => {
      const raw =
        '{"id":"task-1","mode":"batch","execute_type":"keys","create_time":1795000000000000,"total_count":1000000000000000,"synced_count":1,"index_config":{"primary_key_fields":["tenant","order_id"]},"keys":[{"order_id":9223372036854775807,"tenant":"0002"},{"order_id":-9223372036854775808,"tenant":"0003"}]}';
      getMock.mockImplementationOnce(
        (_url: string, options: { transformResponse: (data: unknown) => unknown }) =>
          Promise.resolve({ data: options.transformResponse(raw) }),
      );
      const { getBuildTask: getWithAPI } = await import("./build-task.service");
      const task = await getWithAPI("task-1");

      expect(getMock).toHaveBeenCalledOnce();
      expect(getMock.mock.calls[0]?.[0]).toBe("/vega-backend/v1/build-tasks/task-1");
      expect(task).toMatchObject({
        createTime: 1795000000000000,
        totalCount: 1000000000000000,
        syncedCount: 1,
        primaryKeyFields: ["tenant", "order_id"],
      });
      expect(
        task?.keys?.map(({ order_id, tenant }) => [tenant, precisionPreservingValueText(order_id)]),
      ).toEqual([
        ["0002", "9223372036854775807"],
        ["0003", "-9223372036854775808"],
      ]);
    });

    it.each(["keys", "full", "incremental"] as const)(
      "accepts a %s detail without primary key values",
      async (executeType) => {
        getMock.mockImplementationOnce(
          (_url: string, options: { transformResponse: (data: unknown) => unknown }) =>
            Promise.resolve({
              data: options.transformResponse(
                JSON.stringify({ id: "task-1", mode: "batch", execute_type: executeType }),
              ),
            }),
        );
        const { getBuildTask: getWithAPI } = await import("./build-task.service");

        const task = await getWithAPI("task-1");
        expect(task?.executeType).toBe(executeType);
        expect(task).not.toHaveProperty("keys");
      },
    );
  });
});

describe("mock full-build restart", () => {
  it.each(["retryBuildTask", "resumeBuildTask"] as const)(
    "%s rejects a stale index configuration without mutating the task or resource",
    async (method) => {
      vi.resetModules();
      const { getCatalogResource, updateCatalogResource } = await import("./resource.service");
      const tasks = await import("./build-task.service");
      const resourceId = "res-api-orders-list";
      const current = await getCatalogResource(resourceId);
      if (!current) throw new Error("Expected the mock API resource");
      const originalConfig = { primaryKeyFields: ["order_id"] };
      await updateCatalogResource(resourceId, {
        ...current,
        tags: current.tags ?? [],
        indexConfig: originalConfig,
      });
      const task = await tasks.createBuildTask({ resourceId, mode: "batch", executeType: "full" });
      task.status = method === "retryBuildTask" ? "failed" : "stopped";
      const published = await getCatalogResource(resourceId);
      if (!published) throw new Error("Expected the published mock API resource");
      const changed = await updateCatalogResource(resourceId, {
        ...published,
        tags: published.tags ?? [],
        indexConfig: { primaryKeyFields: [] },
      });
      const before = { ...task };
      await expect(tasks[method](task.id)).rejects.toMatchObject({
        response: { status: 409, data: { error_code: "VegaBackend.BuildTask.IndexConfigChanged" } },
      });
      expect(await getCatalogResource(resourceId)).toMatchObject({
        localIndexStatus: "stale",
        expectedUpdateTime: changed.expectedUpdateTime,
      });
      expect(task).toEqual(before);

      await updateCatalogResource(resourceId, {
        ...changed,
        tags: changed.tags ?? [],
        indexConfig: originalConfig,
      });
      await tasks[method](task.id);
      expect(task.status).toBe("completed");
      expect((await getCatalogResource(resourceId))?.localIndexStatus).toBe("available");
    },
  );
});

describe("createBuildTask", () => {
  it.each([
    ["res-api-orders-list", "order_id"],
    ["res-orders-with-customer-sql", "order_id"],
    ["res-query-source-left-join", "record_id"],
  ])(
    "requires a full build and a valid primary key before publishing %s in mock mode",
    async (resourceId, key) => {
      vi.resetModules();
      const { getCatalogResource, updateCatalogResource } = await import("./resource.service");
      const { createBuildTask, listBuildTaskPage } = await import("./build-task.service");
      const resource = await getCatalogResource(resourceId);
      if (!resource) throw new Error("Expected the mock resource");

      const fullBuild = { resourceId, mode: "batch", executeType: "full" } as const;
      const unsupportedBuilds = [
        { resourceId, mode: "batch", executeType: "incremental" },
        { resourceId, mode: "streaming" },
      ] as const;
      for (const input of unsupportedBuilds) {
        await expect(createBuildTask(input)).rejects.toMatchObject({
          response: {
            status: 400,
            data: { error_code: "VegaBackend.BuildTask.InvalidExecuteType" },
          },
        });
      }
      const primaryKeyError = {
        response: {
          status: 400,
          data: { error_code: "VegaBackend.BuildTask.InvalidParameter.PrimaryKeyFields" },
        },
      };
      await expect(createBuildTask(fullBuild)).rejects.toMatchObject(primaryKeyError);

      const invalid = await updateCatalogResource(resourceId, {
        ...resource,
        tags: resource.tags ?? [],
        indexConfig: { primaryKeyFields: ["missing_field"] },
      });
      await expect(createBuildTask(fullBuild)).rejects.toMatchObject(primaryKeyError);
      expect((await listBuildTaskPage({ resourceId })).items).toEqual([]);
      expect((await getCatalogResource(resourceId))?.localIndexStatus).toBe("unavailable");

      await updateCatalogResource(resourceId, {
        ...invalid,
        tags: invalid.tags ?? [],
        indexConfig: { primaryKeyFields: [key] },
      });
      await expect(createBuildTask(fullBuild)).resolves.toMatchObject({ status: "completed" });
      expect((await getCatalogResource(resourceId))?.localIndexStatus).toBe("available");
    },
  );

  it("retains the selected incremental type in mock mode", async () => {
    const task = await createBuildTask({
      executeType: "incremental",
      mode: "batch",
      resourceId: "mock-incremental-task-resource",
    });

    expect(task.executeType).toBe("incremental");
    expect(task.status).toBe("completed");
  });

  it("clamps an unsafe mock resource row count to a safe task total", async () => {
    const resourceId = "unsafe-row-count-resource";
    mockResources.push({
      ...mockResources[0],
      id: resourceId,
      rowCount: "9007199254740993",
    });

    try {
      const task = await createBuildTask({ mode: "batch", resourceId });

      expect(task.totalCount).toBe(Number.MAX_SAFE_INTEGER);
    } finally {
      const resourceIndex = mockResources.findIndex((item) => item.id === resourceId);
      if (resourceIndex >= 0) {
        mockResources.splice(resourceIndex, 1);
      }
      const taskIndex = mockBuildTasks.findIndex((item) => item.resourceId === resourceId);
      if (taskIndex >= 0) {
        mockBuildTasks.splice(taskIndex, 1);
      }
    }
  });

  describe("when using the API", () => {
    beforeEach(() => {
      vi.resetModules();
      vi.stubEnv("VITE_USE_MOCK", "false");
      getMock.mockReset();
      postMock.mockReset();
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      vi.resetModules();
    });

    it("filters by source and does not allow manual creation to forge it", async () => {
      getMock.mockResolvedValueOnce({
        data: {
          entries: [{ id: "scheduled-task", schedule_id: "plan-1", trigger_type: "scheduled" }],
          total_count: 1,
        },
      });
      const { listBuildTaskPage, createBuildTask } = await import("./build-task.service");
      const result = await listBuildTaskPage({ scheduleId: "plan-1", triggerType: "scheduled" });
      expect(getMock.mock.calls[0]?.[1]).toMatchObject({
        params: { schedule_id: "plan-1", trigger_type: "scheduled" },
      });
      expect(result.items[0]).toMatchObject({ scheduleId: "plan-1", triggerType: "scheduled" });
      postMock.mockResolvedValue({ data: { id: "manual-task" } });
      getMock.mockResolvedValueOnce({
        data: { id: "manual-task", trigger_type: "manual", schedule_id: "" },
      });
      await createBuildTask({
        mode: "batch",
        resourceId: "resource-1",
        ...{ scheduleId: "forged-plan", triggerType: "scheduled" },
      });
      expect(postMock.mock.calls[0]?.[1]).toEqual({ mode: "batch", resource_id: "resource-1" });
    });

    it("rejects when the created task cannot be retrieved", async () => {
      postMock.mockResolvedValue({ data: { id: "task-1" } });
      getMock.mockResolvedValue({ data: null });
      const { createBuildTask: createWithAPI } =
        await import("@/modules/data-catalog/services/build-task.service");

      await expect(createWithAPI({ mode: "batch", resourceId: "resource-1" })).rejects.toThrow(
        "Created build task task-1 could not be retrieved",
      );
    });

    it("sends repeated backend status parameters without active", async () => {
      getMock.mockResolvedValue({ data: { entries: [], total_count: 37 } });
      const { listBuildTaskPage } =
        await import("@/modules/data-catalog/services/build-task.service");

      const result = await listBuildTaskPage({
        page: 1,
        pageSize: 20,
        statuses: ["stopping", "stopped", "cancelled"],
      });

      expect(result.total).toBe(37);

      expect(getMock).toHaveBeenCalledOnce();
      expect(getMock.mock.calls[0]?.[0]).toBe("/vega-backend/v1/build-tasks");
      const config = getMock.mock.calls[0]?.[1] as {
        params: Record<string, unknown>;
        paramsSerializer: { indexes: null };
      };
      expect(config.params.status).toEqual(["stopping", "stopped", "cancelled"]);
      expect(config.params.sort).toBe("create_time");
      expect(config.params.direction).toBe("desc");
      expect(config.paramsSerializer).toEqual({ indexes: null });
      expect(config.params).not.toHaveProperty("active");
    });

    it("uses the shared sort and direction query parameters", async () => {
      getMock.mockResolvedValue({ data: { entries: [], total_count: 0 } });
      const { listBuildTaskPage } =
        await import("@/modules/data-catalog/services/build-task.service");

      await listBuildTaskPage({
        direction: "asc",
        page: 1,
        pageSize: 20,
        sort: "last_progress_time",
      });

      const config = getMock.mock.calls[0]?.[1] as {
        params: Record<string, unknown>;
      };
      expect(config.params.sort).toBe("last_progress_time");
      expect(config.params.direction).toBe("asc");
      expect(config.params).not.toHaveProperty("order_by");
      expect(config.params).not.toHaveProperty("order");
    });

    it("allows an active-task status lookup to suppress the global error toast", async () => {
      getMock.mockResolvedValue({ data: { entries: [], total_count: 0 } });
      const { listBuildTaskPage } =
        await import("@/modules/data-catalog/services/build-task.service");

      await listBuildTaskPage(
        { limit: 1, resourceId: "resource-1", statuses: ["running"] },
        { skipErrorToast: true },
      );

      expect(getMock).toHaveBeenCalledWith(
        "/vega-backend/v1/build-tasks",
        expect.objectContaining({ skipErrorToast: true }),
      );
    });
  });
});

describe("pauseBuildTask", () => {
  it("records progress without assigning a finish time", async () => {
    const task = mockBuildTasks.find((item) => item.id === "bt-orders-01");
    expect(task).toBeDefined();
    if (!task) return;

    const original = { ...task };
    task.status = "running";
    task.finishTime = null;
    task.lastProgressTime = null;
    vi.useFakeTimers();
    vi.setSystemTime(new Date(500));

    const paused = pauseBuildTask(task.id);
    await vi.advanceTimersByTimeAsync(120);
    await paused;

    expect(task.status).toBe("stopped");
    expect(task.finishTime).toBeNull();
    expect(task.lastProgressTime).toBe(500);

    Object.assign(task, original);
    vi.useRealTimers();
  });

  it("stops a pending task", async () => {
    const task = mockBuildTasks.find((item) => item.id === "bt-pending-01");
    expect(task).toBeDefined();
    if (!task) return;

    const original = { ...task };
    vi.useFakeTimers();
    vi.setSystemTime(new Date(600));

    try {
      task.status = "pending";
      task.finishTime = null;
      task.lastProgressTime = null;

      const paused = pauseBuildTask(task.id);
      await vi.advanceTimersByTimeAsync(120);
      await paused;

      expect(task.status).toBe("stopped");
      expect(task.finishTime).toBeNull();
      expect(task.lastProgressTime).toBe(600);
    } finally {
      Object.assign(task, original);
      vi.useRealTimers();
    }
  });
});
