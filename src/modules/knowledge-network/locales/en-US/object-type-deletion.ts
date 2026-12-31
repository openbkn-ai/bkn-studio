/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */
export const objectTypeDeletionPart = {
  objectTypeDeletion: {
    actionType: 'Action type "{{name}}"',
    affected: "Action types that change its data and may not run after the deletion: {{total}}",
    blocking: "Definitions bound to it, to delete or bind to another object type first: {{total}}",
    branchDraft: "Draft",
    catalog: 'Catalog "{{name}}"',
    confirmName: 'Enter the object type name "{{name}}" to confirm',
    data: "Its data",
    dataset: 'Dataset "{{name}}"',
    deleted: 'Object type "{{name}}" is deleted.',
    deletedDatasetFailed:
      'Object type "{{name}}" is deleted, but the deletion of dataset "{{dataset}}" is not confirmed. Check it in the data catalog.',
    deletedDatasetInUse:
      'Object type "{{name}}" is deleted. Dataset "{{dataset}}" is kept: another definition has just started to use it.',
    deletedDatasetKept:
      'Object type "{{name}}" is deleted. Dataset "{{dataset}}" and its data are kept.',
    deletedWithDataset: 'Object type "{{name}}" and dataset "{{dataset}}" are deleted.',
    failed:
      "The effects of the deletion could not be read. You can still delete the object type; the data it is bound to is kept.",
    hiddenUsages: "Definitions you may not see use it as well.",
    irreversible: "This cannot be undone.",
    keptDatasets:
      "Only the definitions are deleted. These datasets and their data are kept and can be bound again ({{total}}):",
    keptDatasetsIncomplete: "Some of the bound data could not be read; it is kept as well.",
    keptReason: {
      forbidden: "You may not delete this dataset, so it is kept.",
      in_use: "Other definitions use this dataset as well, so it is kept:",
      platform_data: "The platform maintains the data; it cannot be deleted here.",
    },
    loading: "Reading the effects of the deletion…",
    network: 'Knowledge network "{{name}}"',
    objectType: 'Object type "{{name}}"',
    okWithDataset: "Delete object type and data",
    relationType: 'Relation type "{{name}}"',
    rows: "Rows: {{rows}}",
    rowsUnknown: "Number of rows unknown",
    title: 'Delete object type "{{name}}"?',
    usages: "Definitions that use it and will have no data after the deletion:",
    withDataset: "Also delete the dataset and its data",
    withDatasetOff: "Otherwise the dataset and its data are kept and can be bound again.",
    withDatasetOn: "The dataset and its data are deleted as well. This cannot be undone.",
  },
};
