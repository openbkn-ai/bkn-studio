/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { BaseOperationPermissionEditor } from "./BaseOperationPermissionEditor";
import { useBaseOperationChoices } from "../hooks/use-base-operation-choices";
import type {
  BasePermissionEffect,
  BasePermissionOperation,
} from "../services/data-permission.service";

vi.mock("../services/data-permission.service", () => ({
  basePermissionOperations: ["view_detail", "query_data", "modify", "delete"],
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

function Editor() {
  const [effect, setEffect] = useState<BasePermissionEffect>("allow");
  const [selected, setSelected] = useState<BasePermissionOperation[]>([]);
  const choices = useBaseOperationChoices();
  return (
    <BaseOperationPermissionEditor
      choices={choices}
      effect={effect}
      selected={selected}
      onEffectChange={(nextEffect, operations) => {
        setEffect(nextEffect);
        setSelected(operations);
      }}
      onChange={setSelected}
    />
  );
}

describe("BaseOperationPermissionEditor", () => {
  it("allows an independent deny and adds view prerequisites only for allow", () => {
    render(<Editor />);
    fireEvent.click(screen.getByText("systemAdmin.objectGrants.effectDeny", { exact: true }));
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "knowledgeNetwork.dataPermissionBaseOperations.modify",
      }),
    );
    const view = screen.getByRole("checkbox", {
      name: "knowledgeNetwork.dataPermissionBaseOperations.view_detail",
    });
    expect(view).not.toBeChecked();
    expect(view).not.toBeDisabled();
    fireEvent.click(screen.getByText("systemAdmin.objectGrants.effectAllow", { exact: true }));
    expect(view).toBeChecked();
    expect(view).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", { name: "systemAdmin.objectGrants.clearOperations" }),
    );
    expect(view).not.toBeChecked();
    expect(view).not.toBeDisabled();
  });
});
