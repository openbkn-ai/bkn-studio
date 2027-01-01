/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/** An object type may be saved before it has properties: nothing yet reads or relies on them. */
export function isObjectTypeWithoutProperties(value: {
  dataProperties?: unknown[];
  dataSource?: unknown;
  logicProperties?: unknown[];
  newDataset?: unknown;
}): boolean {
  return (
    value.dataProperties?.length === 0 &&
    !value.dataSource &&
    !value.newDataset &&
    !value.logicProperties?.length
  );
}
