/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/*
  notification.<kind> holds the templates of each notification kind: name heads a folded group,
  title and actions.<action id> render one notification. Params go in as {{param}}; the params of
  each kind are listed in bkn-foundry docs/api/bkn-notify/kinds.md. A kind whose title names a
  param the publisher may leave out also has title_short, shown when title cannot be filled.
*/
export const notificationEnUS = {
  notification: {
    "agent-retrieval": {
      object_type: {
        access_denied: {
          name: "Missing agent permissions",
          title: "The agent lacks permission to query “{{object_type_name}}”",
          actions: {
            request_permission: "Request access",
            request_property_permission: "Request field access",
          },
        },
      },
    },
    "bkn-agent": {
      subagent_group: {
        finished: {
          name: "Task group finished",
          title: "Task group finished: {{finished}} done, {{failed}} failed",
          actions: { view_group: "View results" },
        },
      },
      approval: {
        pending: {
          name: "Waiting for your approval",
          title: "Waiting for your approval: {{title}}",
          actions: { review: "Review" },
        },
      },
      ontology_optimization: {
        finished: {
          name: "Ontology optimization finished",
          title: "Ontology optimization finished: {{network}}, changes: {{changes}}",
          actions: { view_result: "View result" },
        },
      },
      schedule: {
        finished: {
          name: "Scheduled task run ended",
          title: "Scheduled task run ended: {{title}}",
          actions: { view_schedule: "View task" },
        },
        reminder: {
          name: "Reminder",
          title: "Reminder: {{text}}",
          actions: { view_schedule: "View reminder" },
        },
        paused: {
          name: "Scheduled task paused",
          title: "Scheduled task paused: {{title}}",
          actions: { view_schedule: "View task" },
        },
      },
      message: {
        received: {
          name: "New message",
          title: "{{sender}} sent you a message",
          actions: { view_message: "View message" },
        },
      },
    },
    "bkn-safe": {
      permission_request: {
        created: {
          name: "New access requests",
          title: "{{requester_name}} requests access to {{resource_name}}",
          actions: { review: "Review" },
        },
        granted: {
          name: "Access requests approved",
          title: "Access request approved: {{resource_name}}",
          actions: { view_request: "View request" },
        },
        rejected: {
          name: "Access requests rejected",
          title: "Access request rejected: {{resource_name}}",
          actions: { view_request: "View request" },
        },
        invalidated: {
          name: "Access requests no longer valid",
          title: "Access request no longer valid: {{resource_name}}",
          actions: { view_request: "View request" },
        },
        resource_deleted: {
          name: "Requested resources deleted",
          title: "Resource of the access request was deleted: {{resource_name}}",
          actions: { view_request: "View request" },
        },
      },
    },
    "vega-backend": {
      build_task: {
        completed: {
          name: "Index build tasks completed",
          title: "Index build task completed: {{resource_name}}",
          actions: { view_task: "View task" },
        },
        failed: {
          name: "Index build tasks failed",
          title: "Index build task failed: {{resource_name}}",
          actions: { view_failure: "View failure" },
        },
      },
      discover_task: {
        completed: {
          name: "Discovery tasks completed",
          title: "Discovery task completed: {{catalog_name}}",
          actions: { view_task: "View task" },
        },
        failed: {
          name: "Discovery tasks failed",
          title: "Discovery task failed: {{catalog_name}}",
          actions: { view_failure: "View failure" },
        },
      },
      semantic_understanding_task: {
        failed: {
          name: "Semantic understanding tasks failed",
          title: "Semantic understanding task failed: {{resource_name}}",
          actions: { view_failure: "View failure" },
        },
      },
    },
  },
  notificationSource: {
    "bkn-agent": "Assistant",
    "vega-backend": "Data tasks",
    "bkn-safe": "Permission requests",
    "agent-retrieval": "Agent permissions",
  },
  notificationCenter: {
    settings: {
      title: "Notification settings",
      back: "Back to notifications",
      bell: "Bell",
      bellModes: { number: "Number", dot: "Dot", once: "Until opened" },
      bellHints: {
        number: "Counts to-dos and unread notifications; goes down as you mark them read.",
        dot: "Shows a dot, without a number, while there are to-dos or unread notifications.",
        once: "Counts to-dos and new notifications; once you open the notifications, only to-dos.",
      },
      external: "External reminders",
      sent: "Only the title and a link are sent, not the content.",
      channels: { email: "Email", feishu: "Feishu" },
      modes: { off: "Off", todo: "Only to-dos", all: "All" },
      reasons: {
        no_address: "Your account has no email address",
        no_mapping: "No Feishu account is linked to your account",
        lookup_failed: "Your contact details cannot be read right now",
      },
      loadFailed: "Could not load notification settings",
      noChannels: "The administrator has set up neither email nor Feishu.",
    },
    title: "Notifications",
    bell: "Notifications",
    bellWithCount_one: "Notifications, {{count}} new item",
    bellWithCount_other: "Notifications, {{count}} new items",
    bellWithUnread_one: "Notifications, {{count}} to-do or unread item",
    bellWithUnread_other: "Notifications, {{count}} to-do or unread items",
    todo_one: "{{count}} item awaiting action",
    todo_other: "{{count}} items awaiting action",
    filters: {
      all: "All",
      unread: "Unread",
      trash: "Trash",
    },
    markAllRead: "Mark all as read",
    emptyTrash: "Empty trash",
    emptyTrashConfirmTitle: "Empty the trash?",
    emptyTrashConfirmContent:
      "Notifications in the trash will be deleted permanently. This cannot be undone.",
    markRead: "Mark as read",
    markUnread: "Mark as unread",
    delete: "Delete",
    restore: "Restore",
    purge: "Delete permanently",
    purgeConfirmTitle: "Delete this notification permanently?",
    purgeConfirmContent: "This cannot be undone.",
    confirm: "Delete",
    cancel: "Cancel",
    handled: "Handled",
    deletesIn_one: "Deleted in {{count}} day",
    deletesIn_other: "Deleted in {{count}} days",
    repeated_one: "{{count}} time in all",
    repeated_other: "{{count}} times in all",
    deletesSoon: "Deleting soon",
    empty: {
      all: "No notifications",
      unread: "No unread notifications",
      trash: "Trash is empty",
    },
    loadMore: "Load more",
    loadFailed: "Couldn't load notifications",
    retry: "Retry",
    actionFailed: "The action failed. Try again later.",
    group_one: "{{name}} · {{count}} notification",
    group_other: "{{name}} · {{count}} notifications",
    expand: "Expand",
    collapse: "Collapse",
    groupDelete: "Delete group",
    unavailable: "Notifications are unavailable",
    search: "Search notifications",
    searchPlaceholder: "Search names",
    source: "Source",
    allSources: "All sources",
    noMatches: "No matching notifications",
    more: "More actions",
  },
};
