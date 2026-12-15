/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

// Object types available for object-level grants, aligned with bkn-safe's type vocabulary in
// section 3 of frontend-object-grants-integration.md. Model access is a platform
// baseline and is intentionally absent: it cannot be configured as an object grant.
// Type labels and operation vocabulary reuse resource-catalog.
import { extensionSlot } from "@/framework/extension/registry";
import { resourceTypeLabel } from "@/modules/system-admin/utils/resource-catalog";

const KNOWLEDGE_NETWORK_OBJECT_TYPES = [
  "knowledge_network",
  "concept_group",
  "object_type",
  "relation_type",
  "action_type",
  "metric",
  "risk_type",
] as const;

export const AUTHZ_OBJECT_TYPES = [
  "catalog",
  "knowledge_base",
  ...KNOWLEDGE_NETWORK_OBJECT_TYPES,
] as const;

export function supportsKnowledgeNetworkDeny(type: string) {
  return (KNOWLEDGE_NETWORK_OBJECT_TYPES as readonly string[]).includes(type);
}

/** Types whose concrete instances can currently be listed and selected for a new object grant. */
export const AUTHZ_OBJECT_PICKER_TYPES = [
  "catalog",
  "knowledge_base",
  "knowledge_network",
] as const;

/** Community grants apply only to top-level business resources, never child resources. */
export const COMMUNITY_OBJECT_GRANT_TYPES = ["catalog", "knowledge_network"] as const;

/** Filterable grant types for the fine-grained editions. */

/**
 * Resource types owned by the execution factory and the dynamic model (Professional). bkn-safe's
 * registry lists them on every edition, but a build without the extension that carries those
 * pages offers none of them in the authorization pages.
 */
const EXTENSION_AUTHZ_RESOURCE_TYPES: ReadonlySet<string> = new Set(["action_type", "metric"]);

/** The object types an extension adds to the grant lists. */
function extensionObjectTypes(): readonly string[] {
  return extensionSlot("agentCypherAuthzResources")?.vocabulary?.objectTypes ?? [];
}

/** Filterable grant types: Community's and the extension's. */
export function authzObjectTypes(): string[] {
  return [...AUTHZ_OBJECT_TYPES, ...extensionObjectTypes()];
}

/** Types whose instances can be listed and selected for a new object grant. */
export function authzObjectPickerTypes(): string[] {
  return [...AUTHZ_OBJECT_PICKER_TYPES, ...extensionObjectTypes()];
}

/** Whether this build offers a resource type in the authorization pages. */
export function authzResourceTypeProvided(type: string): boolean {
  if (!EXTENSION_AUTHZ_RESOURCE_TYPES.has(type)) return true;
  return extensionSlot("agentCypherAuthzResources")?.resourceTypes.includes(type) ?? false;
}

/** Type-level operations hidden by the object-grant UI because they are meaningless on concrete instances. */
export const HIDDEN_INSTANCE_OPS = new Set(["create"]);

export type AuthzObjectType = string;

export function isAuthzObjectType(type: string): boolean {
  return authzObjectTypes().includes(type);
}

export type AuthzObjectPickerType = string;

export function isAuthzObjectPickerType(type: string): boolean {
  return authzObjectPickerTypes().includes(type);
}

/** Community grants apply to the top-level types of Community and of the extension. */
export function isCommunityObjectGrantType(type: string) {
  return (
    (COMMUNITY_OBJECT_GRANT_TYPES as readonly string[]).includes(type) ||
    extensionObjectTypes().includes(type)
  );
}

/** Object-type dropdown options ({value, label}) for a caller-selected edition catalogue. */
export function authzObjectTypeOptions(
  types: readonly string[] = authzObjectTypes(),
): Array<{ label: string; value: string }> {
  return types.map((type) => ({ label: resourceTypeLabel(type), value: type }));
}
