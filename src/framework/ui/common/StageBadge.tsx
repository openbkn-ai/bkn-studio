/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";

/** A product stage (such as Beta) beside a name, drawn as the console navigation draws it. */
export function StageBadge({ stage }: { stage: "beta" }) {
  const { t } = useTranslation();
  return (
    <span className={`console-edition-badge console-stage-badge-${stage}`}>
      {t(`shell.stage.${stage}`)}
    </span>
  );
}
