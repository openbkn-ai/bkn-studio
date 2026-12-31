/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import i18n from "@/app/locales/i18n";
import { BknAgentExecutionError } from "@/shared/agent-stream";

const TEXT_NAMES =
  /\.(txt|md|markdown|csv|tsv|json|jsonl|ya?ml|xml|sql|cypher|bkn|log|html?|py|js|ts|go|java)$/i;
/** What the server takes for all files of a message together. */
const MAX_CHARS = 30_000;

/** Files as the server takes them: of anything but text only the name. */
export async function fileTexts(files: File[]) {
  let left = MAX_CHARS;
  const read: { name: string; text: string }[] = [];
  for (const file of files) {
    let text = "";
    if (file.type.startsWith("text/") || TEXT_NAMES.test(file.name)) {
      text = await file.text().catch(() => {
        throw new BknAgentExecutionError(
          i18n.t("globalAssistant.composer.unreadable", { name: file.name }),
          0,
        );
      });
      if (text.length > left) {
        const note = `\n${i18n.t("globalAssistant.composer.fileCut")}`;
        text = left > note.length ? text.slice(0, left - note.length) + note : "";
      }
    }
    left -= text.length;
    read.push({ name: file.name.slice(-255), text });
  }
  return read;
}
