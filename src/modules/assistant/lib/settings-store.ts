/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  changeSettings,
  getSettings,
  type SettingsChange,
} from "@/modules/assistant/services/assistant.service";
import type { Settings } from "@/modules/assistant/types/assistant";

import { createStore } from "./store";

/** How the assistant works for this user, which they change in its settings or by saying so. */
export const settingsStore = createStore<{ settings?: Settings }>({});

/** What was shown stays when it cannot be read. */
export const loadSettings = () =>
  getSettings().then(
    (settings) => settingsStore.set({ settings }),
    () => undefined,
  );

export async function saveSettings(changes: SettingsChange) {
  settingsStore.set({ settings: await changeSettings(changes) });
}
