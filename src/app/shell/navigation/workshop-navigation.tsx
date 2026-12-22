/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  AppstoreOutlined,
  BuildOutlined,
  ExperimentOutlined,
  FundProjectionScreenOutlined,
} from "@ant-design/icons";

import type { ConsoleNavContribution } from "@/app/shell/navigation/types";
import { CAPABILITIES } from "@/framework/entitlement/capabilities";

/** bkn-safe-ee's key for the analysis canvas, which the what-ifs are a kind of. */
const ANALYSIS_CANVAS = "analysis_canvas";

/**
 * Workshop builds business apps on knowledge networks. It is Enterprise, and its pages are in the
 * enterprise image (openbkn-ee studio/ registers /workshop). The community build keeps the entry
 * with its edition label so people can see it is there to unlock; the pages behind it are the
 * upgrade page (see paid-page-license-routes). The label goes once the licence and the enterprise
 * services report workshop.
 *
 * Its three kinds each have a page of their own: the decision apps, the analysis canvases and the
 * what-ifs. The last two are the analysis canvas's, shown where bkn-safe reports it.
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
      children: [
        {
          key: "workshop-apps",
          labelKey: "shell.items.workshopApps",
          icon: <AppstoreOutlined />,
          path: "/workshop",
        },
        {
          capability: ANALYSIS_CANVAS,
          key: "workshop-analyses",
          labelKey: "shell.items.workshopAnalyses",
          icon: <FundProjectionScreenOutlined />,
          path: "/workshop/analyses",
        },
        {
          capability: ANALYSIS_CANVAS,
          key: "workshop-whatifs",
          labelKey: "shell.items.workshopWhatifs",
          icon: <ExperimentOutlined />,
          stage: "beta",
          path: "/workshop/whatifs",
        },
      ],
    },
  ],
};
