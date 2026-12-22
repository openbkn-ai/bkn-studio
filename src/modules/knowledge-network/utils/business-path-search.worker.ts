/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  enumerateBusinessPaths,
  type BusinessPath,
  type PathSearchStatus,
  type PathWorkerRequest,
  type PathWorkerResponse,
} from "./business-path-search";

let search: Generator<BusinessPath | undefined> | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let found = 0;
let stepCount = 0;
let roundStart = 0;
let roundFound = 0;
let batch: BusinessPath[] = [];
let lastReport = 0;

function report(status: PathSearchStatus) {
  const message: PathWorkerResponse = { paths: batch, status };
  self.postMessage(message);
  batch = [];
  lastReport = performance.now();
}

function stopTimer() {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
}

function pump() {
  timer = undefined;
  if (!search) return;
  const deadline = performance.now() + 20;
  try {
    while (performance.now() < deadline) {
      const next = search.next();
      if (next.done) {
        search = undefined;
        report("complete");
        return;
      }
      if (next.value) {
        if (found >= 10_000 || stepCount + next.value.steps.length > 200_000) {
          search = undefined;
          report("limited");
          return;
        }
        batch.push(next.value);
        found++;
        stepCount += next.value.steps.length;
        if (batch.length >= 50) report("running");
      }
      if (found - roundFound >= 1_000 || performance.now() - roundStart >= 5_000) {
        report("paused");
        return;
      }
    }
    if (batch.length && performance.now() - lastReport >= 100) report("running");
    timer = setTimeout(pump, 0);
  } catch {
    search = undefined;
    report("error");
  }
}

function resume() {
  if (!search || timer !== undefined) return;
  roundStart = performance.now();
  roundFound = found;
  timer = setTimeout(pump, 0);
}

self.onmessage = ({ data }: MessageEvent<PathWorkerRequest>) => {
  if (data.kind === "start") {
    stopTimer();
    search = enumerateBusinessPaths(data.graph, data.query);
    found = 0;
    stepCount = 0;
    batch = [];
    resume();
  } else if (data.kind === "pause") {
    if (search) {
      stopTimer();
      report("stopped");
    }
  } else {
    resume();
  }
};
