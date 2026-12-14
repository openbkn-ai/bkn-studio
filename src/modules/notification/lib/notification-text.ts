/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { i18n as I18n } from "i18next";

import type {
  AppNotification,
  NotificationAction,
} from "@/modules/notification/types/notification";

/*
  Text comes from templates keyed by the notification's kind, in the interface language:
  notification.<kind>.title and notification.<kind>.actions.<action id>. Enterprise kinds add
  the same keys through the extension's locales. A title that cannot be filled, because it names
  a param the notification lacks, gives way to notification.<kind>.title_short when the kind has
  one: a shorter title that names only params always sent. A kind without a template, or with
  none that can be filled, shows the text the publisher sent.

  Params are filled in here rather than by i18next, so that any param name works (i18next
  reserves names such as count and lng) and values stay plain text.
*/

const placeholder = /\{\{\s*([\w.-]+)\s*\}\}/g;

/** The template for key in the first language that has it, following the fallback chain. */
function template(i18n: I18n, key: string): string | undefined {
  for (const language of i18n.languages ?? [i18n.language]) {
    const value: unknown = i18n.getResource(language, "translation", key);
    if (typeof value === "string") return value;
  }
  return undefined;
}

function fill(text: string, params: Record<string, string>): string | undefined {
  let missing = false;
  const filled = text.replace(placeholder, (_, name: string) => {
    const value = params[name];
    if (typeof value !== "string" || value.trim() === "") {
      missing = true;
      return "";
    }
    return value;
  });
  return missing ? undefined : filled;
}

/** The first of keys whose template can be filled from params, else fallback. */
function render(i18n: I18n, keys: string[], params: Record<string, string>, fallback: string) {
  for (const key of keys) {
    const text = template(i18n, key);
    const filled = text === undefined ? undefined : fill(text, params);
    if (filled !== undefined) return filled;
  }
  return fallback;
}

function kindKey(kind: string) {
  return `notification.${kind}`;
}

export function notificationTitle(i18n: I18n, notification: AppNotification) {
  const key = kindKey(notification.kind);
  return render(
    i18n,
    [`${key}.title`, `${key}.title_short`],
    notification.params ?? {},
    notification.fallback_title,
  );
}

export function notificationActionLabel(
  i18n: I18n,
  notification: AppNotification,
  action: NotificationAction,
) {
  return render(
    i18n,
    [`${kindKey(notification.kind)}.actions.${action.id}`],
    notification.params ?? {},
    action.fallback_label,
  );
}

/** The kind's name for a folded group's header; undefined when Studio does not know it. */
export function notificationKindName(i18n: I18n, kind: string) {
  return template(i18n, `${kindKey(kind)}.name`);
}

/**
 * The publishing services the panel can filter by, named in the interface language. Each is a
 * notificationSource.<chart name> key; enterprise sources add theirs through the extension's locales.
 */
export function notificationSources(i18n: I18n): { label: string; value: string }[] {
  const names = new Map<string, string>();
  for (const language of [...(i18n.languages ?? [i18n.language])].reverse()) {
    const value: unknown = i18n.getResource(language, "translation", "notificationSource");
    if (!value || typeof value !== "object") continue;
    for (const [source, name] of Object.entries(value as Record<string, unknown>)) {
      if (typeof name === "string") names.set(source, name);
    }
  }
  return [...names].map(([value, label]) => ({ label, value }));
}
