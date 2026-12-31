/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { appZhCN } from "@/app/locales/resources/app/zh-CN";
import { authZhCN } from "@/app/locales/resources/auth/zh-CN";
import { commonZhCN } from "@/app/locales/resources/common/zh-CN";
import { shellZhCN } from "@/app/locales/resources/shell/zh-CN";
import { accountZhCN } from "@/modules/account/locales/zh-CN";
import { notificationZhCN } from "@/modules/notification/locales/zh-CN";
import { assistantZhCN } from "@/modules/assistant/locales/zh-CN";
import { apiKeysZhCN } from "@/modules/api-keys/locales/zh-CN";
import { bknTraceZhCN } from "@/modules/bkn-trace/locales/zh-CN";
import { dataCatalogZhCN } from "@/modules/data-catalog/locales/zh-CN";
import { dataConnectZhCN } from "@/modules/data-connect/locales/zh-CN";
import { homeZhCN } from "@/modules/home/locales/zh-CN";
import { knowledgeNetworkZhCN } from "@/modules/knowledge-network/locales/zh-CN";
import { modelResourcesZhCN } from "@/modules/model-resources/locales/zh-CN";
import { subscriptionZhCN } from "@/modules/subscription/locales/zh-CN";
import { systemAdminZhCN } from "@/modules/system-admin/locales/zh-CN";

export const zhCN = {
  ...commonZhCN,
  ...appZhCN,
  ...authZhCN,
  ...shellZhCN,
  ...homeZhCN,
  ...dataConnectZhCN,
  ...dataCatalogZhCN,
  ...knowledgeNetworkZhCN,
  ...modelResourcesZhCN,
  ...subscriptionZhCN,
  ...systemAdminZhCN,
  ...apiKeysZhCN,
  ...bknTraceZhCN,
  ...accountZhCN,
  ...notificationZhCN,
  ...assistantZhCN,
} as const;
