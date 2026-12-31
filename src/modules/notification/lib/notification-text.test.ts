/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import i18next from "i18next";
import { beforeAll, describe, expect, it } from "vitest";

import type { AppNotification } from "@/modules/notification/types/notification";

import { notificationEnUS } from "../locales/en-US";
import { notificationZhCN } from "../locales/zh-CN";
import { foldNotifications } from "./fold";
import {
  notificationActionLabel,
  notificationKindName,
  notificationSources,
  notificationTitle,
} from "./notification-text";

const i18n = i18next.createInstance();

beforeAll(async () => {
  await i18n.init({
    fallbackLng: "en-US",
    lng: "zh-CN",
    resources: {
      "en-US": {
        translation: {
          notificationSource: { "demo-source": "Demo", "ee-source": "Enterprise only" },
          notification: {
            "demo-source": {
              thing: {
                done: {
                  actions: { open: "Open" },
                  name: "Things done",
                  title: "{{count}} done by {{who}}",
                },
              },
            },
          },
        },
      },
      "zh-CN": {
        translation: {
          notificationSource: { "demo-source": "演示" },
          notification: {
            "demo-source": {
              thing: {
                done: { title: "{{who}} 完成了 {{count}} 项" },
                moved: { title: "{{who}} 移动了 {{count}} 项", title_short: "移动了 {{count}} 项" },
              },
            },
          },
        },
      },
    },
  });
});

function note(overrides: Partial<AppNotification> = {}): AppNotification {
  return {
    actions: [{ fallback_label: "fallback label", id: "open", link: "/x" }],
    closed_at: null,
    created_at: "2026-12-12T00:00:00Z",
    deleted_at: null,
    expire_at: null,
    fallback_title: "fallback title",
    id: "1",
    kind: "demo-source.thing.done",
    link: null,
    params: { count: "3", who: "Ann" },
    read_at: null,
    seen_at: null,
    source: "demo-source",
    todo_reminder: false,
    repeat_count: 1,
    ...overrides,
  };
}

describe("notification text", () => {
  it("fills the template of the interface language, any param name included", () => {
    expect(notificationTitle(i18n, note())).toBe("Ann 完成了 3 项");
  });

  it("falls back along the language chain for text one language lacks", () => {
    const item = note();
    expect(notificationActionLabel(i18n, item, item.actions[0])).toBe("Open");
    expect(notificationKindName(i18n, item.kind)).toBe("Things done");
  });

  it("shows the publisher's text for an unknown kind", () => {
    const item = note({ kind: "demo-source.thing.unknown" });
    expect(notificationTitle(i18n, item)).toBe("fallback title");
    expect(notificationActionLabel(i18n, item, item.actions[0])).toBe("fallback label");
    expect(notificationKindName(i18n, item.kind)).toBeUndefined();
  });

  it("shows the publisher's text when a param the template names is missing or blank", () => {
    expect(notificationTitle(i18n, note({ params: { count: "3" } }))).toBe("fallback title");
    expect(notificationTitle(i18n, note({ params: { count: "3", who: " " } }))).toBe(
      "fallback title",
    );
  });

  it("shows the short title when the title names a param the notification lacks", () => {
    const moved = (params: Record<string, string>) =>
      notificationTitle(i18n, note({ kind: "demo-source.thing.moved", params }));
    expect(moved({ count: "3", who: "Ann" })).toBe("Ann 移动了 3 项");
    expect(moved({ count: "3" })).toBe("移动了 3 项");
    expect(moved({ count: "3", who: " " })).toBe("移动了 3 项");
    expect(moved({})).toBe("fallback title");
  });

  it("prefers the title to the short title when both can be filled", () => {
    const item = note({ kind: "demo-source.thing.moved" });
    expect(notificationTitle(i18n, item)).toBe("Ann 移动了 3 项");
  });

  it("shows the publisher's text when the short title lacks a param of its own", () => {
    const item = note({ kind: "demo-source.thing.moved", params: { who: "Ann" } });
    expect(notificationTitle(i18n, item)).toBe("fallback title");
  });

  it.each([null, 3])("takes a param that is %s as missing", (who) => {
    const params = { count: "3", who } as unknown as Record<string, string>;
    const moved = note({ kind: "demo-source.thing.moved", params });
    expect(notificationTitle(i18n, moved)).toBe("移动了 3 项");
    expect(notificationTitle(i18n, note({ params }))).toBe("fallback title");
  });

  it("lists the sources of every language in the chain, named in the nearest one", () => {
    expect(notificationSources(i18n)).toEqual([
      { label: "演示", value: "demo-source" },
      { label: "Enterprise only", value: "ee-source" },
    ]);
  });

  it("keeps params as plain text", () => {
    expect(notificationTitle(i18n, note({ params: { count: "{{who}}", who: "<b>x</b>" } }))).toBe(
      "<b>x</b> 完成了 {{who}} 项",
    );
  });
});

describe("assistant notification templates", () => {
  const params = {
    "subagent_group.finished": { finished: "2", failed: "0" },
    "approval.pending": { title: "x" },
    "ontology_optimization.finished": { network: "x", changes: "3" },
    "schedule.finished": { title: "x", outcome: "x" },
    "schedule.reminder": { text: "x" },
    "schedule.paused": { title: "x", reason: "x" },
    "message.received": { sender: "x" },
  };

  it.each(["zh-CN", "en-US"])("fills all seven kinds in %s", async (lng) => {
    const studio = i18next.createInstance();
    await studio.init({
      lng,
      resources: {
        "en-US": { translation: notificationEnUS },
        "zh-CN": { translation: notificationZhCN },
      },
    });
    for (const [kind, values] of Object.entries(params)) {
      const item = note({ kind: `bkn-agent.${kind}`, params: values });
      expect(notificationTitle(studio, item)).not.toBe("fallback title");
      expect(notificationKindName(studio, item.kind)).toBeTruthy();
    }
  });
});

describe("foldNotifications", () => {
  const of = (kind: string, id: number, read = true) =>
    note({ id: String(id), kind, read_at: read ? "2026-12-01T00:00:00Z" : null });
  const shape = (rows: ReturnType<typeof foldNotifications>) =>
    rows.map((row) =>
      row.type === "group"
        ? `group:${row.notifications.map((n) => n.id).join(",")}`
        : row.notification.id,
    );

  it("folds three or more adjacent read notifications of one kind", () => {
    const rows = foldNotifications([
      of("a", 6),
      of("a", 5),
      of("a", 4),
      of("b", 3),
      of("a", 2),
      of("a", 1),
    ]);
    expect(shape(rows)).toEqual(["group:6,5,4", "3", "2", "1"]);
  });

  it("keeps unread notifications out of groups", () => {
    const rows = foldNotifications([
      of("a", 7, false),
      of("a", 6),
      of("a", 5),
      of("a", 4),
      of("a", 3, false),
      of("a", 2),
      of("a", 1),
    ]);
    expect(shape(rows)).toEqual(["7", "group:6,5,4", "3", "2", "1"]);
  });

  it("does not fold a run of unread notifications", () => {
    const rows = foldNotifications([of("a", 3, false), of("a", 2, false), of("a", 1, false)]);
    expect(shape(rows)).toEqual(["3", "2", "1"]);
  });
});
