/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Select } from "antd";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useDebouncedValue } from "@/framework/hooks/use-debounced-value";
import { useLoaded } from "@/modules/assistant/lib/use-loaded";
import { findRecipients } from "@/modules/assistant/services/assistant.service";
import type { Recipient } from "@/modules/assistant/types/assistant";

/** Picks colleagues by name or account. The name the Agent heard only starts the search. */
export function RecipientPicker({
  hint,
  value,
  onChange,
}: {
  hint?: string;
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState(hint ?? "");
  const settled = useDebouncedValue(query, 300);
  const known = useRef(new Map<string, Recipient>());
  const { data = [], loading } = useLoaded(() => findRecipients(settled), settled);
  data.forEach((person) => known.current.set(person.id, person));
  const label = (person: Recipient) =>
    [person.name, person.account, person.departments.join(" / ")].filter(Boolean).join(" · ");
  const options = [...new Set([...value, ...data.map((person) => person.id)])].map((key) => {
    const person = known.current.get(key);
    return { value: key, label: person ? label(person) : key };
  });

  return (
    <Select
      aria-label={t("globalAssistant.approval.recipients")}
      filterOption={false}
      loading={loading}
      maxCount={10}
      mode="multiple"
      onChange={onChange}
      onSearch={setQuery}
      options={options}
      placeholder={
        hint
          ? t("globalAssistant.approval.recipientsHint", { name: hint })
          : t("globalAssistant.approval.recipients")
      }
      style={{ width: "100%" }}
      value={value}
    />
  );
}
