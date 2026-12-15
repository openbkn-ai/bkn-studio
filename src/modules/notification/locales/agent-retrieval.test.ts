/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import i18next from "i18next";
import { beforeAll, describe, expect, it } from "vitest";

import {
  notificationActionLabel,
  notificationKindName,
  notificationTitle,
} from "@/modules/notification/lib/notification-text";
import type { AppNotification } from "@/modules/notification/types/notification";

import { notificationEnUS } from "./en-US";
import { notificationZhCN } from "./zh-CN";

/*
  Context Loader's agent-retrieval.object_type.access_denied, rendered from the shipped templates
  with the params it publishes (bkn-foundry docs/api/bkn-notify/kinds.md).
*/

const i18n = i18next.createInstance();

beforeAll(async () => {
  await i18n.init({
    fallbackLng: "en-US",
    lng: "zh-CN",
    resources: {
      "en-US": { translation: notificationEnUS },
      "zh-CN": { translation: notificationZhCN },
    },
  });
});

const link =
  "/knowledge-network/workspace/kn-1/object-types/ot-1/detail?requestPermission=1&operations=query_data&source=agent";

function denied(overrides: Partial<AppNotification> = {}): AppNotification {
  return {
    actions: [{ fallback_label: "去申请权限", id: "request_permission", link }],
    closed_at: null,
    created_at: "2026-12-14T00:00:00Z",
    deleted_at: null,
    expire_at: null,
    fallback_title: "智能体缺少「客户」的数据查询权限",
    id: "1",
    kind: "agent-retrieval.object_type.access_denied",
    link,
    params: {
      kn_id: "kn-1",
      object_type_name: "客户",
      operations: "query_data",
      ot_id: "ot-1",
      scope: "grant",
    },
    read_at: null,
    seen_at: null,
    source: "agent-retrieval",
    todo_reminder: false,
    repeat_count: 1,
    ...overrides,
  };
}

const propertyAction = {
  fallback_label: "申请字段权限",
  id: "request_property_permission",
  link: link.replace(
    "requestPermission=1&operations=query_data",
    "requestPermission=3&properties=phone",
  ),
};

describe("agent-retrieval access denied notification", () => {
  it.each([
    ["zh-CN", "智能体查询「客户」时缺少权限", "去申请权限", "申请字段权限", "智能体缺少权限"],
    [
      "en-US",
      "The agent lacks permission to query “客户”",
      "Request access",
      "Request field access",
      "Missing agent permissions",
    ],
  ])("renders in %s", async (language, title, grantLabel, propertyLabel, groupName) => {
    await i18n.changeLanguage(language);
    const grant = denied();
    const property = denied({
      actions: [propertyAction],
      params: {
        ...grant.params,
        property_count: "1",
        properties: "phone",
        scope: "property_grants",
      },
    });

    expect(notificationTitle(i18n, grant)).toBe(title);
    expect(notificationTitle(i18n, property)).toBe(title);
    expect(notificationActionLabel(i18n, grant, grant.actions[0])).toBe(grantLabel);
    expect(notificationActionLabel(i18n, property, property.actions[0])).toBe(propertyLabel);
    expect(notificationKindName(i18n, grant.kind)).toBe(groupName);
  });

  it("shows the publisher's title when the object type name was left out", async () => {
    await i18n.changeLanguage("en-US");
    const params = { ...denied().params };
    delete params.object_type_name;

    expect(notificationTitle(i18n, denied({ params }))).toBe("智能体缺少「客户」的数据查询权限");
  });
});
