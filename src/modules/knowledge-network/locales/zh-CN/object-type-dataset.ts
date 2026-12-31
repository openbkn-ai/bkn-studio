/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */
export const objectTypeDatasetPart = {
  objectTypeDataset: {
    catalog: "保存目录",
    catalogEmpty: "没有可用的保存目录。需要一个已启用、你可以管理资源和写入数据的逻辑目录。",
    catalogEmptyAction: "去数据目录新建",
    catalogFailed: "读不到数据目录。",
    catalogPlaceholder: "选择保存目录",
    catalogRequired: "请选择保存目录。",
    created:
      "已保存。平台在“{{catalog}}”中建立了 Dataset“{{name}}”，包含 {{fields}} 个字段，数据可以由行动写入。",
    fieldNameInvalid:
      "不能用作 Dataset 的字段名：{{names}}。字段名以英文字母开头，只含英文字母、数字和下划线。",
    fieldNameTip: "以英文字母开头，只含英文字母、数字和下划线",
    fieldTypeInvalid: "Dataset 不支持这些属性的类型：{{names}}。",
    hintDataset: "只填写属性，不需要映射。保存时，平台建立 Dataset，每个属性对应一个同名字段。",
    hintNone: "先定义属性。要绑定数据，在“基本信息”中修改“数据来源”。",
    name: "Dataset 名称",
    nameMaxLength: "长度不能超过 {{max}} 个字符。",
    nameRequired: "请输入 Dataset 名称。",
    origin: "数据来源",
    originDataset: "新建 Dataset",
    originDatasetHint: "按属性自动建立，数据可以由行动写入",
    originExisting: "已有数据",
    originExistingHint: "选择数据表、API 或已有的 Dataset",
    originNone: "暂不绑定",
    originNoneHint: "先定义属性，以后再绑定数据",
    readOnly: "只读",
    readOnlyReason: {
      no_data: "没有绑定数据",
      no_primary_key: "没有设置主键",
      platform_data: "数据由平台维护",
      read_only_data: "绑定的是数据表等只读数据",
      resource_missing: "绑定的数据资源已不存在",
    },
    required: "必填",
    writable: "可写",
    writableHint: "数据可以由行动写入",
    writeColumn: "写入",
  },
};
