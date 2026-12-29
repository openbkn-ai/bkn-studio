/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { formatList } from "@/framework/i18n/format";
import { isPlatformPath } from "@/modules/assistant/lib/platform-path";
import { useLoaded } from "@/modules/assistant/lib/use-loaded";
import { fullTime } from "@/modules/assistant/lib/when";
import { getMessage } from "@/modules/assistant/services/assistant.service";
import { Icon } from "@/shared/assistant/kit";

import styles from "../panel.module.css";
import { ReadError } from "../ReadError";

/** The whole message; reading a received one marks it read. */
function Detail({ messageId }: { messageId: string }) {
  const { t } = useTranslation();
  const { data, error, reload } = useLoaded(() => getMessage(messageId), messageId);
  if (!data) return error ? <ReadError error={error} onRetry={reload} /> : null;
  return (
    <>
      <p className={styles.quiet}>
        {t("globalAssistant.messages.line", {
          from: data.sender.name,
          to: formatList(data.recipients.map((person) => person.name)),
          time: fullTime(data.created_at),
        })}
      </p>
      <p className={styles.written}>{data.body}</p>
      {data.links.map((link) => (
        <p key={link}>{isPlatformPath(link) ? <Link to={link}>{link}</Link> : link}</p>
      ))}
    </>
  );
}

/** A message to or from a colleague, read on a click. */
export function MessageRow({
  aside,
  focused = false,
  messageId,
  title,
}: {
  aside?: string;
  focused?: boolean;
  messageId: string;
  title: string;
}) {
  const [open, setOpen] = useState(focused);
  const row = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focused) row.current?.scrollIntoView?.({ block: "nearest" });
  }, [focused]);
  return (
    <>
      <button
        aria-expanded={open}
        className={focused ? `${styles.row} ${styles.focused}` : styles.row}
        onClick={() => setOpen(!open)}
        ref={row}
        type="button"
      >
        <Icon name="mail" size={16} />
        <b>{title}</b>
        <span className={styles.aside}>{aside}</span>
      </button>
      {open ? (
        <div className={styles.unfolded}>
          <Detail messageId={messageId} />
        </div>
      ) : null}
    </>
  );
}
