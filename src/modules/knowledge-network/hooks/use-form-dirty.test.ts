/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useFormDirty } from "./use-form-dirty";

describe("useFormDirty", () => {
  it("is dirty only once the user's values differ from what the form loaded", () => {
    let name = "";
    const { result, rerender } = renderHook(() => useFormDirty(() => ({ name })));

    name = "loaded";
    rerender();
    expect(result.current.dirty).toBe(false);

    act(() => result.current.touch());
    expect(result.current.dirty).toBe(false);
    name = "typed";
    rerender();
    expect(result.current.dirty).toBe(true);
    name = "loaded";
    rerender();
    expect(result.current.dirty).toBe(false);

    name = "typed";
    act(() => result.current.saved());
    expect(result.current.dirty).toBe(false);
  });
});
