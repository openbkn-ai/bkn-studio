/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

export { systemAdminModuleManifest } from "@/modules/system-admin/module.manifest";
export type {
  LicenseManagementSceneProps,
  RoleManagementSceneProps,
  UserManagementSceneProps,
} from "@/modules/system-admin/contracts/scenes";
export { UserManagementScene } from "@/modules/system-admin/scenes/UserManagementScene";
export { RoleManagementScene } from "@/modules/system-admin/scenes/RoleManagementScene";
export { AuditLogPage } from "@/modules/system-admin/pages/AuditLogPage";
export { LicenseManagementScene } from "@/modules/system-admin/scenes/LicenseManagementScene";
export { OAuthAccessOriginsScene } from "@/modules/system-admin/scenes/OAuthAccessOriginsScene";
export { AgentConfigScene } from "@/modules/system-admin/scenes/AgentConfigScene";
export { AgentConfigListScene } from "@/modules/system-admin/scenes/AgentConfigListScene";
export { DirectoryUserPicker } from "@/modules/system-admin/components/DirectoryUserPicker";
export type { DirectoryUserPickerProps } from "@/modules/system-admin/components/DirectoryUserPicker";
export { GrantableUserPicker } from "@/modules/system-admin/components/GrantableUserPicker";
export type { GrantableUserPickerProps } from "@/modules/system-admin/components/GrantableUserPicker";
export { GrantableRolePicker } from "@/modules/system-admin/components/GrantableRolePicker";
export type { GrantableRolePickerProps } from "@/modules/system-admin/components/GrantableRolePicker";
export type * from "@/modules/system-admin/types/admin";
export type * from "@/modules/system-admin/types/oauth-access-origin";

export { SSOManagementScene } from "@/modules/system-admin/scenes/SSOManagementScene";

export {
  PermissionDirectoryPicker,
  PermissionPositionLimit,
  PermissionExternalIdentityFields,
  PermissionRecipientLabel,
} from "@/modules/system-admin/components/PermissionConfigurationControls";

export { BaseOperationPermissionEditor } from "@/modules/system-admin/components/BaseOperationPermissionEditor";
export { useBaseOperationChoices } from "@/modules/system-admin/hooks/use-base-operation-choices";

export { PermissionSubjectPicker } from "@/modules/system-admin/components/PermissionSubjectPicker";
export type { PermissionSubjectSelection } from "@/modules/system-admin/components/PermissionSubjectPicker";
