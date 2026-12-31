/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";
import {
  basePermissionOperations,
  type BasePermissionOperation,
} from "../services/data-permission.service";
import type { OperationChoice } from "../components/BaseOperationPermissionEditor";

export function useBaseOperationChoices(): OperationChoice<BasePermissionOperation>[] {
  const { t } = useTranslation();
  return basePermissionOperations.map((value) => ({
    value,
    label: t(`knowledgeNetwork.dataPermissionBaseOperations.${value}`),
    requires: value === "modify" || value === "delete" ? ["view_detail"] : [],
  }));
}
