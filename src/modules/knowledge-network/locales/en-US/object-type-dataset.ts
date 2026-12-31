/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */
export const objectTypeDatasetPart = {
  objectTypeDataset: {
    catalog: "Save in catalog",
    catalogEmpty:
      "No catalog can take it. It needs an enabled logical catalog where you may manage resources and write data.",
    catalogEmptyAction: "Create one in the data catalog",
    catalogFailed: "The data catalogs could not be read.",
    catalogPlaceholder: "Select a catalog",
    catalogRequired: "Select the catalog to save in.",
    created:
      'Saved. The platform made the dataset "{{name}}" with {{fields}} fields in "{{catalog}}"; actions can write its data.',
    fieldNameInvalid:
      "Not usable as dataset field names: {{names}}. A field name starts with a letter and has only letters, digits and underscores.",
    fieldNameTip: "Starts with a letter; only letters, digits and underscores",
    fieldTypeInvalid: "A dataset does not support the type of these properties: {{names}}.",
    hintDataset:
      "Enter the properties only; no mapping is needed. Saving makes a dataset with a field of the same name for each property.",
    hintNone: 'Define the properties first. To bind data, change "Data source" in the basic info.',
    name: "Dataset name",
    nameMaxLength: "At most {{max}} characters.",
    nameRequired: "Enter the dataset name.",
    origin: "Data source",
    originDataset: "New dataset",
    originDatasetHint: "Made from the properties; actions can write its data",
    originExisting: "Existing data",
    originExistingHint: "Select a table, an API or an existing dataset",
    originNone: "Not bound yet",
    originNoneHint: "Define the properties first and bind data later",
    readOnly: "Read-only",
    readOnlyReason: {
      no_data: "Not bound to data",
      no_primary_key: "No primary key is set",
      platform_data: "The platform maintains the data",
      read_only_data: "Bound to read-only data such as a table",
      resource_missing: "The bound data resource no longer exists",
    },
    required: "Required",
    writable: "Writable",
    writableHint: "Actions can write its data",
    writeColumn: "Write",
  },
};
