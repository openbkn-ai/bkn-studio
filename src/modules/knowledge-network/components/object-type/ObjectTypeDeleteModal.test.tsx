/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ObjectTypeDeletionImpact } from "@/modules/knowledge-network/services/knowledge-network.service";
import { renderWithoutAntdStyles } from "@/test/render-without-antd-styles";

const mocks = vi.hoisted(() => ({
  deleteObjectType: vi.fn(),
  error: vi.fn(),
  getImpact: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
}));

const translate = vi.hoisted(
  () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key} ${Object.values(values).join("|")}` : key,
);

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: translate }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: { error: mocks.error, success: mocks.success, warning: mocks.warning },
    modal: { error: vi.fn() },
  }),
}));

vi.mock("@/modules/knowledge-network/services/knowledge-network.service", () => ({
  deleteKnowledgeNetworkObjectType: mocks.deleteObjectType,
  getObjectTypeDeletionImpact: mocks.getImpact,
}));

import { ObjectTypeDeleteModal } from "./ObjectTypeDeleteModal";

const PREFIX = "knowledgeNetwork.objectTypeDeletion";
const DELETE = "common.delete";
const DELETE_WITH_DATA = `${PREFIX}.okWithDataset`;

const dataset: NonNullable<ObjectTypeDeletionImpact["dataset"]> = {
  catalogName: "Purchasing",
  deletable: true,
  id: "dataset-1",
  name: "Orders",
  rowCount: 1284,
  usages: { entries: [], hasHidden: false },
};

const onDeleted = vi.fn();

const renderModal = (impact: Error | Partial<ObjectTypeDeletionImpact>) => {
  if (impact instanceof Error) {
    mocks.getImpact.mockRejectedValue(impact);
  } else {
    mocks.getImpact.mockResolvedValue({ actionTypes: [], relationTypes: [], ...impact });
  }
  renderWithoutAntdStyles(
    <ObjectTypeDeleteModal
      networkId="network-1"
      objectType={{ id: "order", name: "Order" }}
      onClose={vi.fn()}
      onDeleted={onDeleted}
    />,
  );
};

const button = (name: string) => screen.getByRole("button", { name });

describe("ObjectTypeDeleteModal", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.deleteObjectType.mockResolvedValue(undefined);
  });

  it("keeps the Dataset unless its deletion is chosen, and says so", async () => {
    renderModal({ dataset });
    expect(button(DELETE)).toBeDisabled();

    expect(await screen.findByText(/dataset Orders · .*Purchasing · .*1,284/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    fireEvent.click(button(DELETE));

    await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce());
    expect(mocks.deleteObjectType).toHaveBeenCalledWith("network-1", "order", {
      deleteDataset: false,
    });
    expect(mocks.success).toHaveBeenCalledWith(`${PREFIX}.deletedDatasetKept Orders|Order`);
  });

  it("deletes a Dataset with data only once the object type name is typed", async () => {
    mocks.deleteObjectType.mockResolvedValue({ deleted: true });
    renderModal({ dataset });
    fireEvent.click(await screen.findByRole("checkbox"));

    expect(button(DELETE_WITH_DATA)).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Orde" } });
    expect(button(DELETE_WITH_DATA)).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Order" } });
    fireEvent.click(button(DELETE_WITH_DATA));

    await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce());
    expect(mocks.deleteObjectType).toHaveBeenCalledWith("network-1", "order", {
      deleteDataset: true,
    });
    expect(mocks.success).toHaveBeenCalledWith(`${PREFIX}.deletedWithDataset Orders|Order`);
  });

  it("treats an unknown row count as data", async () => {
    renderModal({ dataset: { ...dataset, rowCount: undefined } });
    fireEvent.click(await screen.findByRole("checkbox"));
    expect(screen.getByRole("textbox")).toBeInTheDocument();
  });

  it("asks for no name when the Dataset is empty", async () => {
    renderModal({ dataset: { ...dataset, rowCount: 0 } });
    fireEvent.click(await screen.findByRole("checkbox"));

    expect(screen.queryByRole("textbox")).toBeNull();
    expect(button(DELETE_WITH_DATA)).toBeEnabled();
  });

  it("says when the Dataset was not deleted after all", async () => {
    mocks.deleteObjectType.mockResolvedValue({ deleted: false, keptReason: "failed" });
    renderModal({ dataset: { ...dataset, rowCount: 0 } });
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.click(button(DELETE_WITH_DATA));

    await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce());
    expect(mocks.warning).toHaveBeenCalledWith(`${PREFIX}.deletedDatasetFailed Orders|Order`);
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it("names who else uses the Dataset and does not offer to delete it", async () => {
    renderModal({
      dataset: {
        ...dataset,
        deletable: false,
        keptReason: "in_use",
        usages: {
          entries: [
            {
              branch: "v3",
              id: "order",
              kind: "object_type",
              name: "Order",
              networkId: "network-1",
              networkName: "Sales",
            },
          ],
          hasHidden: true,
        },
      },
    });

    expect(await screen.findByRole("checkbox")).toBeDisabled();
    expect(screen.getByText(/objectType Order · .*network Sales · v3/)).toBeInTheDocument();
    expect(screen.getByText(`${PREFIX}.hiddenUsages`)).toBeInTheDocument();
    expect(button(DELETE)).toBeEnabled();
  });

  it("does not delete while a definition is bound to it, but does when one only affects it", async () => {
    renderModal({
      actionTypes: [{ blocksDeletion: false, id: "ship", name: "Ship" }],
      dataset,
      relationTypes: [{ blocksDeletion: true, id: "has_line", name: "Has line" }],
    });

    expect(await screen.findByText(`${PREFIX}.relationType Has line`)).toBeInTheDocument();
    expect(screen.getByText(`${PREFIX}.actionType Ship`)).toBeInTheDocument();
    expect(button(DELETE)).toBeDisabled();
    expect(screen.getByRole("checkbox")).toBeDisabled();
  });

  it("still deletes the object type when the effects cannot be read", async () => {
    renderModal(new Error("offline"));

    expect(await screen.findByText(`${PREFIX}.failed`)).toBeInTheDocument();
    fireEvent.click(button(DELETE));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce());
  });

  it("stays open and shows the current state when the deletion is refused", async () => {
    renderModal({ dataset });
    await screen.findByRole("checkbox");
    mocks.deleteObjectType.mockRejectedValue(new Error("bound"));
    mocks.getImpact.mockResolvedValue({
      actionTypes: [],
      relationTypes: [{ blocksDeletion: true, id: "has_line", name: "Has line" }],
    });
    fireEvent.click(button(DELETE));

    expect(await screen.findByText(`${PREFIX}.relationType Has line`)).toBeInTheDocument();
    expect(mocks.error).toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
  });
});
