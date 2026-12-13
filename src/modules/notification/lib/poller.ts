/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/** What one poll reports: carry on, or never poll again in this page session. */
export type PollOutcome = "continue" | "stop";

export type PollerOptions = {
  /** Resolves with the outcome; a rejection counts as a failure and backs off. */
  run: () => Promise<PollOutcome>;
  intervalMs?: number;
  jitterMs?: number;
  firstDelayMaxMs?: number;
  maxBackoffMs?: number;
  /** A return to the tab polls at most once in this window. */
  visibleRefreshMinMs?: number;
  random?: () => number;
  now?: () => number;
};

export type Poller = {
  /** Polls now, as after a change the page made itself. */
  refresh: () => void;
  stop: () => void;
};

/**
 * Polls while the tab is in front, spread out so many pages do not poll in step: the first poll
 * waits a random 0 to 10 seconds, later ones 60 seconds give or take 10, failures back off
 * exponentially up to 5 minutes, and a return to the tab polls at most once in 30 seconds.
 */
export function startPoller({
  run,
  intervalMs = 60_000,
  jitterMs = 10_000,
  firstDelayMaxMs = 10_000,
  maxBackoffMs = 300_000,
  visibleRefreshMinMs = 30_000,
  random = Math.random,
  now = Date.now,
}: PollerOptions): Poller {
  let timer: number | undefined;
  let stopped = false;
  let running = false;
  let failures = 0;
  let lastRun = Number.NEGATIVE_INFINITY;
  let dueWhileHidden = false;

  const hidden = () => document.visibilityState !== "visible";

  const schedule = (delay: number) => {
    window.clearTimeout(timer);
    if (!stopped) timer = window.setTimeout(fire, Math.max(0, delay));
  };

  const nextDelay = () => {
    const base = failures === 0 ? intervalMs : Math.min(intervalMs * 2 ** failures, maxBackoffMs);
    const spread = (random() * 2 - 1) * jitterMs;
    return failures === 0 ? base + spread : Math.min(base + spread, maxBackoffMs);
  };

  const poll = () => {
    if (stopped || running) return;
    running = true;
    lastRun = now();
    void run()
      .then((outcome) => {
        failures = 0;
        if (outcome === "stop") stop();
      })
      .catch(() => {
        failures += 1;
      })
      .finally(() => {
        running = false;
        schedule(nextDelay());
      });
  };

  function fire() {
    if (hidden()) {
      dueWhileHidden = true;
      return;
    }
    poll();
  }

  const onVisibility = () => {
    if (hidden() || stopped) return;
    if (dueWhileHidden || now() - lastRun >= visibleRefreshMinMs) {
      dueWhileHidden = false;
      poll();
    }
  };

  function stop() {
    stopped = true;
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisibility);
  }

  document.addEventListener("visibilitychange", onVisibility);
  schedule(random() * firstDelayMaxMs);

  return {
    refresh: () => {
      dueWhileHidden = false;
      poll();
    },
    stop,
  };
}
