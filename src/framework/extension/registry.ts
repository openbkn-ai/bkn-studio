/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import i18n from "i18next";
import { createElement, type ComponentType, type ReactNode } from "react";
import type { RouteObject } from "react-router-dom";

import { capabilityState } from "@/framework/entitlement/capability-state";
import { RequireCapability } from "@/framework/entitlement/RequireCapability";
import { RequireEdition } from "@/framework/entitlement/RequireEdition";
import type { EntitlementView } from "@/framework/entitlement/types";
import { capabilitySatisfied } from "@/framework/entitlement/upgrade-reason";
import type { StudioSlots } from "@/framework/extension/slots";
import type { RuntimeUser, SupportedLocale } from "@/framework/runtime/types";
import {
  capabilityMinEdition,
  capabilityReportedByEndpoint,
} from "@/modules/subscription/capability-catalog";
import type { AssistantRouteMeta } from "@/shared/assistant";

/**
 * What another build adds to Studio without this repository knowing about it: routes, the
 * buttons that lead to them, and the copy they render. The community build installs none.
 *
 * Registration happens in exactly one module, `@/app/extensions/installed`, which the entry
 * imports before the app mounts. A build that ships extensions (the enterprise image) swaps
 * that module out through a bundler alias instead of editing it, so the dependency runs one
 * way: the extending build imports Studio, Studio never imports it.
 */
export type StudioExtension = {
  /** Unique within a build. */
  id: string;
  /**
   * Capability key that switches the routes on. The shell reads it from the server's
   * capability list and does not judge it: every route is wrapped in a capability guard, so
   * a build that carries the code still renders nothing the licence does not cover, and a
   * licence that falls short gets the upgrade page instead.
   */
  capability: string;
  /** Optional account work-order scene. The community permission panel remains the fallback. */
  accountWorkOrders?: ComponentType;
  /** Optional aggregate count; the shell checks this extension's entitlement before calling. */
  accountPendingCount?: () => Promise<number | null>;
  /**
   * Optional action execution gate. When the executor rejects an action with a
   * governance-required conflict, the execution entry hands the assembled input to this
   * component; it renders the decision (allow, deny, self confirmation or external approval)
   * and reports credentials that authorize exactly one retry.
   */
  actionExecutionGate?: ComponentType<ActionExecutionGateProps>;
  actionControlSummary?: ComponentType<{ networkId: string; actionTypeId: string }>;
  /** Components and functions this extension plugs into Studio's own screens, by slot name. */
  slots?: Partial<StudioSlots>;
  /**
   * Permission points this extension's pages check. Studio derives the signed-in user's
   * permissions from the grants only within the points modules declare, so a page the extension
   * guards by a point has to declare it here.
   */
  permissions?: readonly string[];
  /**
   * Translates one of this extension's permission points into bkn-safe grants. `granted(type,
   * operation)` asks whether the user holds a grant; return undefined for a point that is not
   * this extension's, so the next extension can answer. A point nobody answers is denied.
   */
  permissionRule?: (
    permission: string,
    granted: (type: string, operation: string) => boolean,
  ) => boolean | undefined;
  /** Points the read-only mock persona holds for this extension's pages. */
  mockViewerPermissions?: readonly string[];
  /**
   * Where an account's permission request for a resource of a type this build does not carry
   * lives in the API, or undefined when the extension does not know the type.
   */
  permissionRequestResourcePath?: (resourceType: string, resourceId: string) => string | undefined;
  /** Routes inside the app shell, beside the module routes. */
  routes?: RouteObject[];
  /** Routes without the shell, like the knowledge-network workspace pages. */
  standaloneRoutes?: RouteObject[];
  /** Buttons on the knowledge-network workspace overview, beside Authorize and Edit. */
  workspaceActions?: WorkspaceAction[];
  /**
   * Entries in the knowledge-network workspace sidebar, under ability verification after the
   * built-in Q&A and MCP entries, or in the analysis group (see WorkspaceNavEntry.section).
   * Separate from workspaceActions, so the extension decides where each of its pages is offered.
   */
  workspaceNavItems?: WorkspaceNavEntry[];
  /**
   * Pages that take a set of instances from the graph overview, offered there as a button for
   * the instances selected on screen.
   */
  instanceHandOvers?: InstanceHandOver[];
  /**
   * Where the app root sends the signed-in user, or undefined to leave it to Studio (the home
   * page). Asked only while the licence covers the extension's capability; the first extension
   * that answers wins. The page it names receives `{ fromLanding: true }` as location state (see
   * cameFromLanding), so it can tell a landing from a link someone followed.
   */
  landingPath?: (user: RuntimeUser) => string | undefined;
  /**
   * Buttons in the shell's top bar, before the bell. Shown only while the licence covers the
   * extension's capability; a page that renders the top bar with its own actions replaces them.
   */
  topBarActions?: ComponentType[];
  /** Sections of the personal centre, listed in its sidebar after the built-in ones. */
  accountSections?: AccountSectionEntry[];
  /** Copy merged into the translation resources, by locale. */
  locales?: Partial<Record<SupportedLocale, Record<string, unknown>>>;
  /**
   * How a version's notes read on the versions page, when the extension that published the
   * version wrote part of them for itself (such as what was accepted to publish it). Returns
   * the notes as people should read them; notes it does not recognise come back as they are.
   */
  versionNotes?: (notes: string) => string;
};

export type ActionGovernanceExecutionInput = {
  dynamic_params?: Record<string, unknown>;
  _instance_identities?: Record<string, unknown>[];
  relation_target?: {
    source_identity: Record<string, unknown>;
    target_identity: Record<string, unknown>;
  };
  object_input?: Record<string, unknown>;
};

export type ActionGovernanceExecutionCredentials = {
  requestId: string;
  planDigest: string;
};

export type ActionExecutionGateProps = {
  networkId: string;
  actionTypeId: string;
  actionTypeName: string;
  input: ActionGovernanceExecutionInput;
  onClose: () => void;
  onAuthorized: (credentials: ActionGovernanceExecutionCredentials) => void;
};

/**
 * A button that opens one of the extension's pages for the network on screen, in a new tab.
 * It is shown whatever the licence says: the page it opens is behind the extension's
 * capability guard, which is where a licence that falls short gets the upgrade page.
 */
export type WorkspaceAction = {
  /** Unique within the extension. */
  id: string;
  icon?: ReactNode;
  /** Translation key of the button label. */
  labelKey: string;
  /** Path inside the app, without the basename, for the given network. */
  path: (networkId: string) => string;
};

/**
 * A sidebar entry that opens one of the extension's pages for the network on screen, in place.
 * With `page`, the page is shown inside the workspace, the sidebar kept and the entry
 * highlighted. Without it, the page is a standalone route of the extension's, without the
 * workspace sidebar, so the entry hands it the workspace page in location state (`returnTo`, see
 * back-navigation.ts) for its back button. Like a workspace action, it is shown whatever the
 * licence says and the page carries the guard. Entries may explicitly request a new tab
 * or in-workspace navigation through openIn.
 */
export type WorkspaceNavEntry = {
  /** Override the default standalone-page navigation behavior. */
  openIn?: "new-tab" | "workspace";
  /** Unique within the extension. */
  id: string;
  icon?: ReactNode;
  /** Translation key of the entry label. */
  labelKey: string;
  /** Path inside the app, without the basename, for the given network. */
  path: (networkId: string) => string;
  /**
   * The sidebar group it is listed in: ability verification (the default), or analysis, a group
   * after ability verification that the sidebar shows only while some entry is listed there.
   */
  section?: WorkspaceNavSection;
  /** The product stage shown beside the label (a Beta page says so). */
  stage?: "beta";
  /** A page shown inside the workspace; see WorkspaceNavPage. */
  page?: WorkspaceNavPage;
};

export type WorkspaceNavSection =
  "verification" | "analysis" | "business-knowledge" | "risk-control";

/**
 * A sidebar entry's page, shown inside the knowledge-network workspace. Studio registers its
 * route, behind the extension's capability like the extension's own routes; the extension does
 * not list it again in `standaloneRoutes`.
 */
export type WorkspaceNavPage = {
  /**
   * The route of `path`, with the network as `:networkId`, for example
   * `/knowledge-network/workspace/:networkId/analyses`. The page reads the network from it.
   */
  route: string;
  component: ComponentType;
  /** Translation key of the route's description; the entry label stands in when absent. */
  descriptionKey?: string;
  /** How the assistant names the page. */
  assistant?: AssistantRouteMeta;
};

/**
 * A button on the graph overview that opens one of the extension's pages, in a new tab, with the
 * instances selected there. The overview has room for one: it shows the first one registered. Like a workspace action it is shown whatever the licence says: the
 * page it opens carries the capability guard.
 */
export type InstanceHandOver = {
  /** Unique within the extension. */
  id: string;
  icon?: ReactNode;
  /** Translation key of the button label; it receives `count`, the instances handed over. */
  labelKey: string;
  /**
   * Instances the page takes at most; a larger selection disables the button. A function is read
   * whenever the selection changes, for a limit people set themselves on that page.
   */
  maxInstances: number | (() => number);
  /**
   * Translation key of a sentence added to the "too many" tip, saying how to take more (where the
   * limit is set); it receives `limit`.
   */
  limitHintKey?: string;
  /** Path inside the app, without the basename, for the given network. */
  path: (networkId: string) => string;
  /**
   * The URL to open, from the page's absolute URL and the instance ids (`<object type>-<key>`,
   * see lib/instance-label.ts). `objectTypeIds` lists the network's object types, for a page
   * that packs ids by type.
   */
  url: (pageUrl: string, instanceIds: string[], objectTypeIds: string[]) => string;
};

/**
 * A section of the personal centre at `/account/<id>`. Studio routes it inside the shell behind
 * the extension's capability and frames the component with the section's title and description,
 * like the built-in sections.
 */
export type AccountSectionEntry = {
  /** Unique within the build; also the last segment of the path. */
  id: string;
  icon?: ReactNode;
  /** Translation key of the sidebar entry and the section title. */
  labelKey: string;
  /** Translation key of the line under the title. */
  descriptionKey: string;
  component: ComponentType;
  /**
   * Whether the signed-in user has the section; absent means everyone. A user without it is
   * not offered the entry, and opening its path goes to the profile instead.
   */
  visible?: (user: RuntimeUser) => boolean;
};

/** Location state of the page the app root lands on through an extension's landingPath. */
export const LANDING_STATE = { fromLanding: true } as const;

/** Whether the page was opened by the app root's landing rather than a link. */
export function cameFromLanding(state: unknown): boolean {
  return (
    typeof state === "object" &&
    state !== null &&
    (state as { fromLanding?: unknown }).fromLanding === true
  );
}

/**
 * Whether the licence covers an extension's capability, by the rule its routes are guarded by
 * (see gated): the edition catalog's for a capability it knows, else the capability list's.
 */
export function extensionCapabilityReady(
  capability: string,
  snapshot: EntitlementView | null,
): boolean {
  const minEdition = capabilityMinEdition(capability);
  return minEdition
    ? capabilitySatisfied(
        capability,
        snapshot,
        minEdition,
        capabilityReportedByEndpoint(capability),
      )
    : capabilityState(capability, snapshot) === "available";
}

/** The most instances a hand-over takes right now. */
export function handOverLimit(handOver: InstanceHandOver): number {
  return typeof handOver.maxInstances === "function"
    ? handOver.maxInstances()
    : handOver.maxInstances;
}

/**
 * A version's notes as the versions page shows them: worded by the extension that reads them,
 * else as they were written.
 */
export function versionNotesText(notes: string): string {
  const read = installed.find((extension) => extension.versionNotes)?.versionNotes;
  return read ? read(notes) : notes;
}

/** The permission points the installed extensions declare, without duplicates. */
export function extensionPermissions(): string[] {
  return [...new Set(installed.flatMap((extension) => extension.permissions ?? []))];
}

export function extensionPermissionGranted(
  permission: string,
  granted: (type: string, operation: string) => boolean,
): boolean {
  for (const extension of installed) {
    const answer = extension.permissionRule?.(permission, granted);
    if (answer !== undefined) {
      return answer;
    }
  }
  return false;
}

export function extensionMockViewerPermissions(): string[] {
  return installed.flatMap((extension) => [...(extension.mockViewerPermissions ?? [])]);
}

export function extensionPermissionRequestResourcePath(
  resourceType: string,
  resourceId: string,
): string | undefined {
  for (const extension of installed) {
    const path = extension.permissionRequestResourcePath?.(resourceType, resourceId);
    if (path !== undefined) {
      return path;
    }
  }
  return undefined;
}

/**
 * The implementation of a slot, from the first installed extension that provides it, or
 * undefined when this build has none (Community). Call it while rendering, not at module load,
 * which may run before the extensions register; the answer never changes once the app mounted.
 */
export function extensionSlot<K extends keyof StudioSlots>(key: K): StudioSlots[K] | undefined {
  for (const extension of installed) {
    const value = extension.slots?.[key];
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
}

export function extensionAccountPendingCount() {
  const extension = installed.find((item) => item.accountPendingCount);
  return extension?.accountPendingCount
    ? { capability: extension.capability, load: extension.accountPendingCount }
    : undefined;
}

export function extensionAccountWorkOrders() {
  return installed.find((extension) => extension.accountWorkOrders)?.accountWorkOrders;
}

export function extensionActionExecutionGate() {
  return installed.find((extension) => extension.actionExecutionGate)?.actionExecutionGate;
}

export function extensionActionControlSummary() {
  return installed.find((extension) => extension.actionControlSummary)?.actionControlSummary;
}

/** The extensions that choose where the app root lands, in registration order. */
export function extensionLandings(): {
  capability: string;
  landingPath: (user: RuntimeUser) => string | undefined;
}[] {
  return installed.flatMap((extension) =>
    extension.landingPath
      ? [{ capability: extension.capability, landingPath: extension.landingPath }]
      : [],
  );
}

export function extensionTopBarActions(): {
  capability: string;
  component: ComponentType;
  key: string;
}[] {
  return installed.flatMap((extension) =>
    (extension.topBarActions ?? []).map((component, index) => ({
      capability: extension.capability,
      component,
      key: `${extension.id}:${index}`,
    })),
  );
}

export function extensionAccountSections(): (AccountSectionEntry & {
  capability: string;
  key: string;
})[] {
  return installed.flatMap((extension) =>
    (extension.accountSections ?? []).map((section) => ({
      ...section,
      capability: extension.capability,
      key: `${extension.id}:${section.id}`,
    })),
  );
}

/**
 * The routes of the personal-centre sections extensions registered. `toRoute` makes the route
 * from a section; each is gated by its extension's capability.
 */
export function extensionAccountSectionRoutes(
  toRoute: (section: AccountSectionEntry) => RouteObject,
): RouteObject[] {
  return installed.flatMap((extension) =>
    gated(extension, (extension.accountSections ?? []).map(toRoute)),
  );
}

const installed: StudioExtension[] = [];
let frozen = false;

export function registerExtension(extension: StudioExtension) {
  if (frozen) {
    throw new Error(
      `Extension "${extension.id}" was registered after the app mounted; register it from @/app/extensions/installed.`,
    );
  }
  if (installed.some((item) => item.id === extension.id)) {
    throw new Error(`Extension "${extension.id}" is registered twice.`);
  }
  for (const route of [...(extension.routes ?? []), ...(extension.standaloneRoutes ?? [])]) {
    // The gate wraps route.element; a route rendered through lazy or Component would slip past it.
    if (route.element === undefined) {
      throw new Error(
        `Extension "${extension.id}" has a route without an element (${route.path ?? "index"}).`,
      );
    }
  }
  for (const item of extension.workspaceNavItems ?? []) {
    if (item.page && !item.page.route.includes(":networkId")) {
      throw new Error(
        `Extension "${extension.id}" has a workspace page without :networkId in its route (${item.page.route}).`,
      );
    }
  }
  installed.push(extension);
  addExtensionLocales(extension.locales);
}

/**
 * Called by the bootstrap as the app mounts. The router is built once from what is installed
 * by then, so a later registration throws instead of leaving a route silently missing.
 */
export function freezeExtensions() {
  frozen = true;
}

/** Whether an installed extension implements this capability, i.e. this build has its pages. */
export function isExtensionInstalled(capability: string): boolean {
  return installed.some((extension) => extension.capability === capability);
}

export function extensionRoutes(): RouteObject[] {
  return installed.flatMap((extension) => gated(extension, extension.routes));
}

export function extensionStandaloneRoutes(): RouteObject[] {
  return installed.flatMap((extension) => gated(extension, extension.standaloneRoutes));
}

export function extensionWorkspaceActions(): (WorkspaceAction & { key: string })[] {
  return installed.flatMap((extension) =>
    (extension.workspaceActions ?? []).map((action) => ({
      ...action,
      key: `${extension.id}:${action.id}`,
    })),
  );
}

/** The workspace sidebar entries extensions registered, or those of one group when named. */
export function extensionWorkspaceNavItems(
  section?: WorkspaceNavSection,
): (WorkspaceNavEntry & { capability: string; key: string })[] {
  return installed.flatMap((extension) =>
    (extension.workspaceNavItems ?? [])
      .filter((item) => !section || (item.section ?? "verification") === section)
      .map((item) => ({
        ...item,
        capability: extension.capability,
        key: `${extension.id}:${item.id}`,
      })),
  );
}

/**
 * The routes of the sidebar entries that open inside the workspace. `toRoute` makes the route
 * from an entry (the workspace around its page); each is gated by its extension's capability.
 */
export function extensionWorkspacePageRoutes(
  toRoute: (entry: WorkspaceNavEntry & { key: string; page: WorkspaceNavPage }) => RouteObject,
): RouteObject[] {
  return installed.flatMap((extension) =>
    gated(
      extension,
      (extension.workspaceNavItems ?? []).flatMap((item) =>
        item.page ? [toRoute({ ...item, key: `${extension.id}:${item.id}`, page: item.page })] : [],
      ),
    ),
  );
}

/** The sidebar entry, by key (`<extension id>:<entry id>`), whose page is shown in the workspace. */
export function extensionWorkspacePage(
  key: string,
): (WorkspaceNavEntry & { key: string; page: WorkspaceNavPage }) | undefined {
  const item = extensionWorkspaceNavItems().find((entry) => entry.key === key);
  return item?.page ? { ...item, page: item.page } : undefined;
}

export function extensionInstanceHandOvers(): (InstanceHandOver & { key: string })[] {
  return installed.flatMap((extension) =>
    (extension.instanceHandOvers ?? []).map((handOver) => ({
      ...handOver,
      key: `${extension.id}:${handOver.id}`,
    })),
  );
}

/**
 * A capability the edition catalog knows gets the full upgrade page when the licence does not
 * cover it: what the capability is, the edition it needs, and the way to the licence portal and
 * the edition comparison. The page itself stays unmounted, so it sends nothing while locked. A
 * capability the catalog does not know has no copy for that page and falls back to the plain
 * guard.
 */
function gated(extension: StudioExtension, routes: RouteObject[] = []): RouteObject[] {
  const { capability } = extension;
  const minEdition = capabilityMinEdition(capability);

  return routes.map((route) => ({
    ...route,
    element: minEdition
      ? createElement(RequireEdition, {
          capability,
          children: route.element,
          minEdition,
          mountLockedContent: false,
        })
      : createElement(RequireCapability, { capability, children: route.element }),
  }));
}

/**
 * Merges copy into the running translation resources without overriding existing keys. Also
 * used by pages an extending build serves outside this shell, which share the resources.
 */
export function addExtensionLocales(locales: StudioExtension["locales"]) {
  for (const [locale, resources] of Object.entries(locales ?? {})) {
    i18n.addResourceBundle(locale, "translation", resources, true, false);
  }
}

/** Tests only: forget every registration and reopen the registry. */
export function resetExtensionsForTesting() {
  installed.length = 0;
  frozen = false;
}
