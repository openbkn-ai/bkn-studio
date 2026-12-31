/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const listBoundDatasets = vi.hoisted(() => vi.fn());

const translate = vi.hoisted(
  () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key} ${Object.values(values).join("|")}` : key,
);

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: translate }),
}));

vi.mock("@/modules/knowledge-network/services/knowledge-network.service", () => ({
  listBoundDatasets,
}));

import { KeptDatasets } from "./KeptDatasets";

const PREFIX = "knowledgeNetwork.objectTypeDeletion";

describe("KeptDatasets", () => {
  beforeEach(() => {
    listBoundDatasets.mockReset();
  });

  it("names the Datasets that stay, with their row counts", async () => {
    listBoundDatasets.mockResolvedValue({
      complete: true,
      datasets: [
        { id: "orders", name: "Orders", rowCount: 1284 },
        { id: "lines", name: "Lines", rowCount: null },
        { id: "stock", name: "Stock", rowCount: "1284" },
        { id: "empty", name: "Empty", rowCount: "" },
        { id: "float", name: "Float", rowCount: "1.2E+5" },
      ],
    });
    render(<KeptDatasets networkId="network-1" />);

    const items = await screen.findAllByRole("listitem");
    expect(items[0]).toHaveTextContent(`${PREFIX}.dataset Orders · ${PREFIX}.rows 1,284`);
    expect(items[1]).toHaveTextContent(`${PREFIX}.dataset Lines · ${PREFIX}.rowsUnknown`);
    expect(items[2]).toHaveTextContent(`${PREFIX}.dataset Stock · ${PREFIX}.rows 1,284`);
    // A count that cannot be read is not shown as zero rows.
    expect(items[3]).toHaveTextContent(`${PREFIX}.dataset Empty · ${PREFIX}.rowsUnknown`);
    expect(items[4]).toHaveTextContent(`${PREFIX}.dataset Float · ${PREFIX}.rowsUnknown`);
    expect(screen.queryByText(`${PREFIX}.keptDatasetsIncomplete`)).toBeNull();
  });

  it("says that data may be missing from the list when it could not be read", async () => {
    listBoundDatasets.mockRejectedValue(new Error("offline"));
    render(<KeptDatasets networkId="network-1" />);

    expect(await screen.findByText(`${PREFIX}.keptDatasetsIncomplete`)).toBeInTheDocument();
  });

  it("shows nothing when no Dataset is bound", async () => {
    listBoundDatasets.mockResolvedValue({ complete: true, datasets: [] });
    const { container } = render(<KeptDatasets networkId="network-1" />);

    await vi.waitFor(() => expect(container).toHaveTextContent(/^$/));
  });
});
