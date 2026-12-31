/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

import { ObjectTypeWritableTag } from "./ObjectTypeWritableTag";

const PREFIX = "knowledgeNetwork.objectTypeDataset";

describe("ObjectTypeWritableTag", () => {
  it("says why an object type is read-only", async () => {
    render(
      <ObjectTypeWritableTag objectType={{ readOnlyReason: "no_primary_key", writable: false }} />,
    );

    fireEvent.mouseEnter(screen.getByText(`${PREFIX}.readOnly`));

    expect(await screen.findByText(`${PREFIX}.readOnlyReason.no_primary_key`)).toBeInTheDocument();
  });

  it("marks a writable object type", () => {
    render(<ObjectTypeWritableTag objectType={{ writable: true }} />);

    expect(screen.getByText(`${PREFIX}.writable`)).toBeInTheDocument();
  });

  it("shows nothing when it is not known", () => {
    const { container } = render(<ObjectTypeWritableTag objectType={{}} />);

    expect(container).toBeEmptyDOMElement();
  });
});
