/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: { error: vi.fn() },
    runtimeConfig: {
      currentUser: {
        permissions: [
          "admin-dept:create",
          "admin-dept:edit",
          "admin-dept:members",
          "admin-dept:delete",
        ],
      },
    },
  }),
}));

vi.mock("@/framework/ui/common/BusinessTreePanel", () => ({
  BusinessTree: ({
    treeData,
  }: {
    treeData: Array<{ children?: TreeNode[]; key: string; title: ReactNode }>;
  }) => {
    const renderNodes = (nodes: TreeNode[]) => (
      <ul>
        {nodes.map((node) => (
          <li key={node.key}>
            {node.title}
            {node.children?.length ? renderNodes(node.children) : null}
          </li>
        ))}
      </ul>
    );
    return renderNodes(treeData);
  },
  BusinessTreePanel: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import { DepartmentNavTree } from "./DepartmentNavTree";
import styles from "./DepartmentNavTree.module.css";

type TreeNode = { children?: TreeNode[]; key: string; title: ReactNode };

describe("DepartmentNavTree", () => {
  it("offers node actions only for local departments and targets the clicked node", async () => {
    const onAddChild = vi.fn();
    const onSelect = vi.fn();
    render(
      <DepartmentNavTree
        departments={[
          { id: "external", name: "External", parentId: null, type: "dept", source: "sso" },
          { id: "local", name: "Local", parentId: null, type: "dept", source: "local" },
        ]}
        onAddChild={onAddChild}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onMembers={vi.fn()}
        onReparent={vi.fn()}
        onSelect={onSelect}
        selectedDeptId="external"
      />,
    );
    fireEvent.contextMenu(screen.getByText("External"));
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "systemAdmin.users.deptNode.actions" }));
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "systemAdmin.users.actions.addChild",
      "systemAdmin.users.actions.edit",
      "systemAdmin.users.actions.members",
      "systemAdmin.users.actions.delete",
    ]);
    fireEvent.click(items[0]);
    expect(onAddChild).toHaveBeenCalledWith("local");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("displays long department names without member counts", () => {
    render(
      <DepartmentNavTree
        departments={[
          {
            id: "root",
            name: "TEST/500 大部门-B",
            parentId: null,
            subtreeMemberCount: 1,
            type: "department",
          },
          {
            id: "group",
            name: "TEST/500 B-业务组-1",
            parentId: "root",
            subtreeMemberCount: 12,
            type: "department",
          },
          {
            id: "leaf",
            name: "TEST/500 B-业务组-1-小组-1-名称很长",
            parentId: "group",
            subtreeMemberCount: 153,
            type: "department",
          },
        ]}
        onReparent={vi.fn()}
        onSelect={vi.fn()}
        selectedDeptId={null}
      />,
    );

    expect(screen.queryByText("153")).toBeNull();
    expect(screen.queryByText("12")).toBeNull();
    expect(screen.queryByText("1")).toBeNull();

    const name = screen.getByText("TEST/500 B-业务组-1-小组-1-名称很长");
    expect(name.classList.contains(styles.nodeName)).toBe(true);
    expect(name.parentElement?.classList.contains(styles.nodeLeading)).toBe(true);
  });
});
