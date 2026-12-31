/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { http } from "@/framework/request/http";
import { getCatalogResources } from "@/modules/data-catalog/services/resource.service";
import type { CatalogResource } from "@/modules/data-catalog/types/data-catalog";
import {
  buildMockObjectTypeDetail,
  mockRelationTypes,
} from "@/modules/knowledge-network/services/mock/state";
import { listKnowledgeNetworkObjectTypes } from "@/modules/knowledge-network/services/object-type.service";
import { useMock, wait } from "@/modules/knowledge-network/services/shared/runtime";
import type { KnowledgeNetworkObjectTypeRecord } from "@/modules/knowledge-network/types/knowledge-network";

/** An object type or relation type that reads its data from a resource. */
export type DataResourceUsage = {
  /** `main`, or in a network with versions `draft` or `v` and the number. */
  branch: string;
  id: string;
  kind: "object_type" | "relation_type";
  name: string;
  networkId: string;
  networkName: string;
};

export type DataResourceUsages = {
  entries: DataResourceUsage[];
  /** There are more that the current account may not see. */
  hasHidden: boolean;
};

export type ObjectTypeUser = { blocksDeletion: boolean; id: string; name: string };

export type ObjectTypeDeletionImpact = {
  actionTypes: ObjectTypeUser[];
  /** Absent when there is no Dataset, or none the current account may know of. */
  dataset?: {
    catalogName?: string;
    deletable: boolean;
    id: string;
    keptReason?: "forbidden" | "in_use" | "platform_data";
    name: string;
    /** Absent when it is not known: the Dataset may hold data. */
    rowCount?: number;
    usages: DataResourceUsages;
  };
  relationTypes: ObjectTypeUser[];
};

type BackendUsages = {
  entries: Array<{
    branch: string;
    id: string;
    kind: DataResourceUsage["kind"];
    kn_id: string;
    kn_name: string;
    name: string;
  }>;
  has_hidden: boolean;
};

type BackendObjectTypeUser = { blocks_deletion: boolean; id: string; name: string };

type BackendDeletionImpact = {
  action_types: BackendObjectTypeUser[];
  dataset?: {
    catalog_name?: string;
    deletable: boolean;
    id: string;
    kept_reason?: "forbidden" | "in_use" | "platform_data";
    name: string;
    row_count?: number;
    usages: BackendUsages;
  };
  relation_types: BackendObjectTypeUser[];
};

const mapUsages = ({ entries, has_hidden }: BackendUsages): DataResourceUsages => ({
  entries: entries.map(({ kn_id, kn_name, ...usage }) => ({
    ...usage,
    networkId: kn_id,
    networkName: kn_name,
  })),
  hasHidden: has_hidden,
});

const mapUser = ({ blocks_deletion, id, name }: BackendObjectTypeUser): ObjectTypeUser => ({
  blocksDeletion: blocks_deletion,
  id,
  name,
});

function mockDeletionImpact(networkId: string, objectTypeId: string): ObjectTypeDeletionImpact {
  const dataSource = buildMockObjectTypeDetail(networkId, objectTypeId)?.dataSource;
  return {
    actionTypes: [],
    dataset: dataSource && {
      deletable: true,
      id: dataSource.id,
      name: dataSource.name,
      rowCount: 1284,
      usages: { entries: [], hasHidden: false },
    },
    relationTypes: (mockRelationTypes[networkId] ?? [])
      .filter((item) => [item.sourceObjectTypeId, item.targetObjectTypeId].includes(objectTypeId))
      .map(({ id, name }) => ({ blocksDeletion: true, id, name })),
  };
}

/** What deleting the object type affects: who uses it, and the Dataset it is bound to. */
export async function getObjectTypeDeletionImpact(
  networkId: string,
  objectTypeId: string,
): Promise<ObjectTypeDeletionImpact> {
  if (useMock) {
    return wait(mockDeletionImpact(networkId, objectTypeId));
  }
  const {
    data: { action_types, dataset, relation_types },
  } = await http.get<BackendDeletionImpact>(
    `/bkn-backend/v1/knowledge-networks/${networkId}/object-types/${objectTypeId}/deletion-impact`,
    { skipErrorToast: true },
  );
  return {
    actionTypes: action_types.map(mapUser),
    dataset: dataset && {
      catalogName: dataset.catalog_name,
      deletable: dataset.deletable,
      id: dataset.id,
      keptReason: dataset.kept_reason,
      name: dataset.name,
      rowCount: dataset.row_count,
      usages: mapUsages(dataset.usages),
    },
    relationTypes: relation_types.map(mapUser),
  };
}

/** The object types and relation types of every network that read their data from the resource. */
export async function getDataResourceUsages(resourceId: string): Promise<DataResourceUsages> {
  if (useMock) {
    return wait({ entries: [], hasHidden: false });
  }
  const { data } = await http.get<BackendUsages>(
    `/bkn-backend/v1/data-resources/${resourceId}/usages`,
    { skipErrorToast: true },
  );
  return mapUsages(data);
}

export type BoundDatasets = {
  /** False when some of the bound resources could not be read. */
  complete: boolean;
  datasets: CatalogResource[];
};

/** The Datasets of some object types of a network, or of all of them, with their row counts. */
export async function listBoundDatasets(
  networkId: string,
  objectTypes?: ReadonlyArray<Pick<KnowledgeNetworkObjectTypeRecord, "dataSource">>,
): Promise<BoundDatasets> {
  const bound =
    objectTypes ?? (await listKnowledgeNetworkObjectTypes(networkId, { skipErrorToast: true }));
  const ids = [
    ...new Set(bound.flatMap(({ dataSource }) => (dataSource?.id ? dataSource.id : []))),
  ];
  let resources: CatalogResource[];
  try {
    resources = await getCatalogResources(ids);
  } catch {
    // One resource that is gone or hidden refuses the whole request: read them one at a time.
    const results = await Promise.allSettled(ids.map((id) => getCatalogResources([id])));
    resources = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
  }
  return {
    complete: resources.length === ids.length,
    // The platform looks after its own data.
    datasets: resources.filter((item) => item.category === "dataset" && !item.builtIn),
  };
}
