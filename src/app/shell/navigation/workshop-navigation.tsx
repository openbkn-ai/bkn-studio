/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { BuildOutlined } from "@ant-design/icons";

import type { ConsoleNavContribution } from "@/app/shell/navigation/types";
import { CAPABILITIES } from "@/framework/entitlement/capabilities";

/**
 * Workshop builds business apps on knowledge networks. It is Enterprise, and its pages are in the
 * enterprise image (openbkn-ee studio/ registers /workshop). The community build keeps the entry
 * with its edition label so people can see it is there to unlock; the page behind it is the
 * upgrade page (see paid-page-license-routes). The label goes once the licence and the enterprise
 * services report workshop.
 *
 * It sits right below project management, by its place in console-navigation's list.
 */
export const workshopNavigation: ConsoleNavContribution = {
  items: [
    {
      paidCapability: CAPABILITIES.WORKSHOP,
      paidEdition: "enterprise",
      key: "workshop",
      labelKey: "shell.items.workshop",
      icon: <BuildOutlined />,
      path: "/workshop",
    },
  ],
};
