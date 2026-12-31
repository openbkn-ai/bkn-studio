/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */
export const objectTypeDeletionPart = {
  objectTypeDeletion: {
    actionType: "行动类“{{name}}”",
    affected: "{{total}} 个行动类会改动它的数据，删除后可能不能执行",
    blocking: "{{total}} 个定义绑定了它，须先删除，或改为绑定其他对象类",
    branchDraft: "草稿",
    catalog: "目录“{{name}}”",
    confirmName: "输入对象类名称“{{name}}”确认",
    data: "它的数据",
    dataset: "Dataset“{{name}}”",
    deleted: "已删除对象类“{{name}}”。",
    deletedDatasetFailed:
      "已删除对象类“{{name}}”，但没有确认 Dataset“{{dataset}}”已删除。请在数据目录中检查。",
    deletedDatasetInUse: "已删除对象类“{{name}}”。Dataset“{{dataset}}”刚被其他定义使用，已保留。",
    deletedDatasetKept: "已删除对象类“{{name}}”。Dataset“{{dataset}}”和其中的数据已保留。",
    deletedWithDataset: "已删除对象类“{{name}}”和 Dataset“{{dataset}}”。",
    failed: "没有读到删除的影响。仍可以删除对象类，它绑定的数据会保留。",
    hiddenUsages: "还有你无权查看的定义在使用它。",
    irreversible: "删除后不能恢复。",
    keptDatasets: "只删除定义。{{total}} 个 Dataset 和其中的数据会保留，以后可以重新绑定：",
    keptDatasetsIncomplete: "有些绑定的数据没有读到，同样会保留。",
    keptReason: {
      forbidden: "你没有删除这个 Dataset 的权限，它会保留。",
      in_use: "其他定义也在使用这个 Dataset，它会保留：",
      platform_data: "数据由平台维护，不能在这里删除。",
    },
    loading: "正在读取删除的影响…",
    network: "知识网络“{{name}}”",
    objectType: "对象类“{{name}}”",
    okWithDataset: "删除对象类和数据",
    relationType: "关系类“{{name}}”",
    rows: "{{rows}} 条数据",
    rowsUnknown: "数据条数未知",
    title: "删除对象类“{{name}}”？",
    usages: "正在使用它的定义，删除后将读不到数据：",
    withDataset: "同时删除 Dataset 和其中的数据",
    withDatasetOff: "不选时，Dataset 和数据会保留，以后可以重新绑定。",
    withDatasetOn: "Dataset 和其中的数据会一起删除，不能恢复。",
  },
};
