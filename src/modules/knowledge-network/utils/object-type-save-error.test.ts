/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import { objectTypeSaveErrorMessage } from "./object-type-save-error";

function refusal(errorDetails?: unknown) {
  return {
    isAxiosError: true,
    response: {
      data: {
        description: "请求参数不合法。请检查参数是否正确。",
        error_code: "BknBackend.ObjectType.InvalidParameter",
        error_details: errorDetails,
      },
      status: 400,
    },
  };
}

describe("objectTypeSaveErrorMessage", () => {
  // Saving an object type that holds a stale mapping only said the parameters were invalid;
  // the properties to remap were in the details the toast left out.
  it("follows the description with the details that name what to fix", () => {
    expect(
      objectTypeSaveErrorMessage(
        refusal(
          "对象类 工作中心 的以下属性映射的字段不在数据资源 work_centers 的字段中（字段名区分大小写）：work_center_name (Work_Center_Name)。",
        ),
      ),
    ).toBe(
      "请求参数不合法。请检查参数是否正确。 对象类 工作中心 的以下属性映射的字段不在数据资源 work_centers 的字段中（字段名区分大小写）：work_center_name (Work_Center_Name)。",
    );
  });

  it.each([
    ["no details", undefined],
    ["blank details", "  "],
    ["structured details", { field: "work_center_name" }],
  ])("shows the description alone for %s", (_, errorDetails) => {
    expect(objectTypeSaveErrorMessage(refusal(errorDetails))).toBe(
      "请求参数不合法。请检查参数是否正确。",
    );
  });

  it("keeps a plain error's message", () => {
    expect(objectTypeSaveErrorMessage(new Error("network down"))).toBe("network down");
  });
});
