/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import i18n from "@/app/locales/i18n";
import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";
import { resourceTypeLabel } from "@/modules/system-admin/utils/resource-catalog";

type MockSelectOption = { label: string; options?: MockSelectOption[]; value?: string };

vi.mock(
  "@/modules/system-admin/services/authorization-registry.service",
  async (importOriginal) => {
    const service =
      await importOriginal<
        typeof import("@/modules/system-admin/services/authorization-registry.service")
      >();
    return {
      ...service,
      usesMockAuthorizationRegistry: false,
      getAuthorizationRegistry: vi.fn(() => {
        const registry = service.mockAuthorizationRegistry();
        // bkn-safe's registry lists the Workshop app on every edition.
        return Promise.resolve({
          ...registry,
          resourceTypes: [
            ...registry.resourceTypes,
            {
              id: "workshop_app",
              name: "Workshop 应用",
              operations: [{ id: "create", name: "新建", grantable: true, requires: [] }],
            },
          ],
        });
      }),
    };
  },
);

vi.mock("antd", async (importOriginal) => ({
  ...(await importOriginal<typeof import("antd")>()),
  Select: ({ options }: { options?: MockSelectOption[] }) => (
    <div role="listbox">
      {options?.map((option) =>
        option.options ? (
          <div aria-label={option.label} key={option.label} role="group">
            {option.options.map((child) => (
              <div key={child.value} role="option">
                {child.label}
              </div>
            ))}
          </div>
        ) : (
          <div key={option.value} role="option">
            {option.label}
          </div>
        ),
      )}
    </div>
  ),
}));

const capabilities = vi.hoisted((): Record<string, string> => ({}));

vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useCapability: (name: string) => capabilities[name] ?? "not-installed",
}));

import { ResourceGrantEditor } from "./ResourceGrantEditor";

beforeAll(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      matches: false,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    })),
  );
});

afterEach(() => {
  resetExtensionsForTesting();
  for (const name of Object.keys(capabilities)) delete capabilities[name];
});

describe("ResourceGrantEditor resource choices", () => {
  it("offers Function as its own role grant resource when an extension adds the execution types", async () => {
    registerExtension({
      id: "test-authz-resources",
      slots: {
        agentCypherAuthzResources: {
          resourceTypes: ["action_type", "function", "mcp", "metric", "skill", "tool_box"],
          typeGroups: [{ key: "execution", types: ["function", "tool_box", "mcp", "skill"] }],
          vocabulary: {
            objectTypes: ["function", "tool_box", "mcp", "skill"],
            resourceTypes: [{ type: "function", operations: ["view", "modify", "execute"] }],
            fallbackLabels: { function: "函数集", tool_box: "工具集", mcp: "MCP", skill: "Skill" },
            operationRequirements: { "function:modify": ["view"] },
            descriptionTypes: [],
            requestOperations: {},
          },
        },
      },
    } as unknown as Parameters<typeof registerExtension>[0]);
    render(<ResourceGrantEditor onChange={vi.fn()} value={[]} />);

    const executionGroup = await screen.findByRole("group", {
      name: i18n.t("systemAdmin.objectGrants.objectTypeGroups.execution"),
    });
    expect(
      within(executionGroup).getByRole("option", { name: resourceTypeLabel("function") }),
    ).toBeTruthy();
  });

  it("offers no execution group without such an extension", async () => {
    render(<ResourceGrantEditor onChange={vi.fn()} value={[]} />);

    await screen.findByRole("group", {
      name: i18n.t("systemAdmin.objectGrants.objectTypeGroups.data"),
    });
    expect(
      screen.queryByRole("group", {
        name: i18n.t("systemAdmin.objectGrants.objectTypeGroups.execution"),
      }),
    ).toBeNull();
  });

  it("offers the Workshop app to roles where Workshop is licensed", async () => {
    capabilities.workshop = "available";
    render(<ResourceGrantEditor onChange={vi.fn()} value={[]} />);

    const workshopGroup = await screen.findByRole("group", {
      name: i18n.t("systemAdmin.objectGrants.objectTypeGroups.workshop"),
    });
    expect(within(workshopGroup).getAllByRole("option")).toHaveLength(1);
  });

  it("offers no Workshop app where Workshop is not licensed", async () => {
    render(<ResourceGrantEditor onChange={vi.fn()} value={[]} />);

    await screen.findByRole("group", {
      name: i18n.t("systemAdmin.objectGrants.objectTypeGroups.data"),
    });
    expect(
      screen.queryByRole("group", {
        name: i18n.t("systemAdmin.objectGrants.objectTypeGroups.workshop"),
      }),
    ).toBeNull();
  });
});
