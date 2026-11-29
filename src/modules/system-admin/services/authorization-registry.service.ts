/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { http } from "@/framework/request/http";
import {
  operationsForType as mockOperationsForType,
  resourceTypeDefs,
} from "@/modules/system-admin/utils/resource-catalog";

export type AuthorizationRegistryOperation = {
  description?: string;
  id: string;
  name: string;
  grantable: boolean;
  parentOperation?: string;
  requires: string[];
};

export type AuthorizationRegistryResourceType = {
  id: string;
  name: string;
  parentType?: string;
  operations: AuthorizationRegistryOperation[];
};

export type AuthorizationRegistry = {
  resourceTypes: AuthorizationRegistryResourceType[];
};

const useMock = import.meta.env.VITE_USE_MOCK !== "false";
const AUTHZ_CATALOG = "/safe/v1/me/authorization-registry";

export const usesMockAuthorizationRegistry = useMock;

let catalogPromise: Promise<AuthorizationRegistry> | undefined;

/**
 * Reads the catalog persisted by bkn-safe, rather than a Studio-maintained
 * operation list. The mock conversion is intentionally confined to demo mode.
 * The browser route is token-gated; the tokenless /authz route is ClusterIP-only.
 */
export function getAuthorizationRegistry(): Promise<AuthorizationRegistry> {
  if (useMock) {
    return Promise.resolve(mockAuthorizationRegistry());
  }
  if (!catalogPromise) {
    const request = http
      .get<BackendAuthorizationRegistry>(AUTHZ_CATALOG)
      .then((response) => normalizeAuthorizationRegistry(response.data));
    catalogPromise = request;
    // Do not retain a rejected promise for the lifetime of the SPA. A transient
    // gateway or token-refresh failure must be retryable from the authoring UI.
    void request.catch(() => {
      if (catalogPromise === request) {
        catalogPromise = undefined;
      }
    });
  }
  return catalogPromise;
}

export function resetAuthorizationRegistryCache() {
  catalogPromise = undefined;
}

export type BackendAuthorizationRegistry = {
  resource_types?: Array<{
    id?: string;
    name?: string;
    parent_type?: string;
    operations?: Array<{
      description?: string;
      id?: string;
      name?: string;
      grantable?: boolean;
      parent_operation?: string;
      requires?: string[];
    }>;
  }>;
};

export function normalizeAuthorizationRegistry(
  input: BackendAuthorizationRegistry,
): AuthorizationRegistry {
  if (!Array.isArray(input.resource_types) || input.resource_types.length === 0) {
    throw new Error("Authorization registry does not contain any resource types");
  }
  const resourceTypes = input.resource_types.map((resourceType) => {
    const id = resourceType.id?.trim();
    if (!id || !Array.isArray(resourceType.operations) || resourceType.operations.length === 0) {
      throw new Error("Authorization registry contains an incomplete resource type");
    }
    const operationIds = new Set<string>();
    const operations = resourceType.operations.map((operation) => {
      const operationId = operation.id?.trim();
      if (!operationId || operationIds.has(operationId)) {
        throw new Error(`Authorization registry contains an invalid operation for ${id}`);
      }
      operationIds.add(operationId);
      const description = operation.description?.trim();
      return {
        ...(description ? { description } : {}),
        id: operationId,
        name: operation.name || operationId,
        grantable: operation.grantable !== false,
        parentOperation: operation.parent_operation || undefined,
        requires: [...new Set(operation.requires ?? [])],
      };
    });
    if (
      operations.some((operation) =>
        operation.requires.some((requirement) => !operationIds.has(requirement)),
      )
    ) {
      throw new Error(`Authorization registry contains an unknown requirement for ${id}`);
    }
    return {
      id,
      name: resourceType.name || id,
      parentType: resourceType.parent_type || undefined,
      operations,
    };
  });
  if (new Set(resourceTypes.map((resourceType) => resourceType.id)).size !== resourceTypes.length) {
    throw new Error("Authorization registry contains duplicate resource types");
  }
  return { resourceTypes };
}

export function mockAuthorizationRegistry(): AuthorizationRegistry {
  return {
    resourceTypes: resourceTypeDefs().map((resourceType) => ({
      id: resourceType.type,
      name: resourceType.label,
      operations: mockOperationsForType(resourceType.type).map((operation) => ({
        id: operation.key,
        name: operation.label,
        grantable: operation.grantable !== false,
        requires: operation.requires,
      })),
    })),
  };
}

export function grantableOperationsForType(
  catalog: AuthorizationRegistry | undefined,
  type: string,
): AuthorizationRegistryOperation[] {
  return (
    catalog?.resourceTypes
      .find((item) => item.id === type)
      ?.operations.filter((operation) => operation.grantable) ?? []
  );
}
