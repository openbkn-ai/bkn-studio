/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useState } from "react";

import { extensionSlot } from "@/framework/extension/registry";
import { diffKnVersions } from "@/modules/knowledge-network/services/kn-version.service";
import type { KnDiffDefinition, KnDiffResult } from "@/modules/knowledge-network/types/kn-version";

/** The definitions a version change updates or deletes; a created definition has no users yet. */
function changedDefinitions(result: KnDiffResult | null | undefined): KnDiffDefinition[] {
  return (result?.entries ?? []).filter(
    (entry) => entry.action === "update" || entry.action === "delete",
  );
}

/** What uses the definitions a publish changes, from the diff the dialog already read. */
export function KnVersionImpact({
  networkId,
  result,
}: {
  networkId: string;
  result: KnDiffResult | null | undefined;
}) {
  const Impact = extensionSlot("KnVersionImpact");
  const changes = changedDefinitions(result);
  if (!Impact || changes.length === 0) {
    return null;
  }
  return <Impact changes={changes} networkId={networkId} />;
}

/**
 * What uses the definitions a switch to `version` changes. The diff is read only when an
 * extension lists users; a diff that fails shows nothing, since this is a hint only.
 */
export function KnVersionSwitchImpact({
  networkId,
  version,
}: {
  networkId: string;
  version: number;
}) {
  const Impact = extensionSlot("KnVersionImpact");
  const [result, setResult] = useState<KnDiffResult | null>(null);

  useEffect(() => {
    if (!Impact) {
      return;
    }
    let cancelled = false;
    diffKnVersions(networkId, "running", version)
      .then((next) => {
        if (!cancelled) {
          setResult(next);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [Impact, networkId, version]);

  return <KnVersionImpact networkId={networkId} result={result} />;
}
