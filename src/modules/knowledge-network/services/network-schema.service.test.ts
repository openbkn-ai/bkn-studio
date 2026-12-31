/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  getObjectTypeDefinitions,
  loadNetworkSchema,
  OBJECT_TYPE_DEFINITION_BATCH,
} from "./network-schema.service";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  listObjectTypes: vi.fn(),
  listRelationTypes: vi.fn(),
}));

vi.mock("@/framework/request/http", () => ({ http: { get: mocks.get } }));

vi.mock("@/modules/knowledge-network/services/object-type.service", () => ({
  listKnowledgeNetworkObjectTypes: mocks.listObjectTypes,
}));

vi.mock("@/modules/knowledge-network/services/relation-type.service", () => ({
  listKnowledgeNetworkRelationTypes: mocks.listRelationTypes,
}));

beforeEach(() => {
  mocks.get.mockReset();
  mocks.listObjectTypes.mockReset();
  mocks.listRelationTypes.mockReset();
});

describe("loadNetworkSchema", () => {
  it("lists every object and relation type from bkn-backend, without toasts", async () => {
    mocks.listObjectTypes.mockResolvedValue([{ id: "goals", name: "进球", color: "#fff" }]);
    mocks.listRelationTypes.mockResolvedValue([
      {
        id: "rel",
        name: "所属",
        sourceObjectTypeId: "goals",
        targetObjectTypeId: "teams",
      },
    ]);

    await expect(loadNetworkSchema("kn-1")).resolves.toEqual({
      objectTypes: [{ id: "goals", name: "进球", color: "#fff" }],
      relationTypes: [{ id: "rel", name: "所属", sourceId: "goals", targetId: "teams" }],
    });
    expect(mocks.listObjectTypes).toHaveBeenCalledWith("kn-1", { skipErrorToast: true });
    expect(mocks.listRelationTypes).toHaveBeenCalledWith("kn-1", { skipErrorToast: true });
  });
});

describe("getObjectTypeDefinitions", () => {
  it("reads the definitions in batches and joins them in order", async () => {
    const ids = Array.from({ length: OBJECT_TYPE_DEFINITION_BATCH + 1 }, (_, i) => `ot${i}`);
    mocks.get.mockImplementation((path: string) => {
      const named = path.slice(path.lastIndexOf("/") + 1).split(",");
      return Promise.resolve({ data: { entries: named.map((id) => ({ id, name: id })) } });
    });

    const definitions = await getObjectTypeDefinitions("kn 1", ids);

    expect(mocks.get).toHaveBeenCalledTimes(2);
    expect(mocks.get.mock.calls[0][0]).toBe(
      `/bkn-backend/v1/knowledge-networks/kn%201/object-types/${ids.slice(0, OBJECT_TYPE_DEFINITION_BATCH).join(",")}`,
    );
    expect(mocks.get.mock.calls[1][0]).toBe(
      `/bkn-backend/v1/knowledge-networks/kn%201/object-types/ot${OBJECT_TYPE_DEFINITION_BATCH}`,
    );
    expect(definitions.map((item) => item.id)).toEqual(ids);
  });

  it("asks nothing for no ids", async () => {
    await expect(getObjectTypeDefinitions("kn-1", [])).resolves.toEqual([]);
    expect(mocks.get).not.toHaveBeenCalled();
  });
});
