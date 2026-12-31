/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { ReactNode } from "react";

import styles from "./kit.module.css";

const PATHS = {
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  at: (
    <>
      <circle cx="12" cy="12" r="3.6" />
      <path d="M15.6 8.4v5a2.4 2.4 0 0 0 4.9 0V12a8.5 8.5 0 1 0-3.5 6.9" />
    </>
  ),
  back: <path d="m15 6-6 6 6 6" />,
  bulb: (
    <path d="M9.5 18h5M10.5 21h3M8.5 14.5A6 6 0 1 1 15.5 14.5c-.7.6-1 1.3-1 2.2h-5c0-.9-.3-1.6-1-2.2z" />
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  chevron: <path d="m6 9 6 6 6-6" />,
  clip: (
    <path d="m19 11-7.5 7.5a4.5 4.5 0 0 1-6.4-6.4L13 4.3a3 3 0 0 1 4.2 4.2l-7.7 7.7a1.5 1.5 0 0 1-2.1-2.1L14 7.5" />
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  close: <path d="m7 7 10 10M17 7 7 17" />,
  collapse: <path d="M20 10h-6V4M4 14h6v6M14 10l6-6M10 14l-6 6" />,
  copy: (
    <>
      <rect height="11" rx="2" width="11" x="9" y="9" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </>
  ),
  document: <path d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5" />,
  edit: <path d="M12 20h8M16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1 1-4z" />,
  expand: <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />,
  eye: (
    <>
      <path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  hide: <path d="M4 5v14M9 12h11M15 7l5 5-5 5" />,
  mail: <path d="M4 6h16v12H4zM4 7l8 6 8-6" />,
  newChat: (
    <path d="M20 11.5a7.7 7.7 0 0 1-11.2 6.9L4 19.7l1.4-4.5A7.7 7.7 0 1 1 20 11.5zM12.4 8.4v6.2M9.3 11.5h6.2" />
  ),
  right: <path d="m9 6 6 6-6 6" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </>
  ),
  send: <path d="M12 19V5M6 11l6-6 6 6" />,
  settings: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  stop: <rect fill="currentColor" height="10" rx="1.5" width="10" x="7" y="7" />,
  thumbDown: (
    <path d="M17 14V4H8.2a2 2 0 0 0-2 1.6l-1.4 6.6A1.5 1.5 0 0 0 6.3 14H11l-1 4.6A1.7 1.7 0 0 0 13 20zM17 4h3v10h-3" />
  ),
  thumbUp: (
    <path d="M7 10v10h8.8a2 2 0 0 0 2-1.6l1.4-6.6a1.5 1.5 0 0 0-1.5-1.8H13l1-4.6A1.7 1.7 0 0 0 11 4zM7 20H4V10h3" />
  ),
  trash: <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10.2 10.8v5M13.8 10.8v5" />,
  undo: <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
  warning: (
    <>
      <path d="M12 8v5M12 16.5v.01" />
      <circle cx="12" cy="12" r="9" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      className={styles.icon}
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
      width={size}
    >
      {PATHS[name]}
    </svg>
  );
}

const RIM = "M19.8 7.5L19.8 16.5L12 21L4.2 16.5L4.2 7.5L12 3Z";

/**
 * The assistant's sign: the rim of the logo with one node, which walks round while it works
 * and turns red when it calls for the user.
 */
export function Mark({
  calls,
  size = 22,
  working,
}: {
  calls?: boolean;
  size?: number;
  working?: boolean;
}) {
  const node = calls ? `${styles.node} ${styles.calls}` : styles.node;
  return (
    <svg
      aria-hidden="true"
      className={working ? `${styles.mark} ${styles.working}` : styles.mark}
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path className={styles.rim} d={RIM} />
      {working ? <path className={styles.trail} d={RIM} pathLength="6" /> : null}
      {working ? (
        <circle className={node} r={calls ? 4 : 3}>
          <animateMotion calcMode="linear" dur="1.8s" path={RIM} repeatCount="indefinite" />
        </circle>
      ) : (
        <circle className={node} cx="19.8" cy="7.5" r={calls ? 4 : 3} />
      )}
      <circle className={styles.hub} cx="12" cy="12" r="3.3" />
    </svg>
  );
}
