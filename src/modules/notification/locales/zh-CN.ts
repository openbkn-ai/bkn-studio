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
export const notificationZhCN = {
  notification: {
    "agent-retrieval": {
      object_type: {
        access_denied: {
          name: "智能体缺少权限",
          title: "智能体查询「{{object_type_name}}」时缺少权限",
          actions: {
            request_permission: "去申请权限",
            request_property_permission: "申请字段权限",
          },
        },
      },
    },
    "bkn-agent": {
      subagent_group: {
        finished: {
          name: "子任务组已结束",
          title: "子任务组已结束：完成 {{finished}} 个，失败 {{failed}} 个",
          actions: { view_group: "查看结果" },
        },
      },
      approval: {
        pending: {
          name: "待确认的操作",
          title: "待你确认：{{title}}",
          actions: { review: "去确认" },
        },
      },
      ontology_optimization: {
        finished: {
          name: "本体优化完成",
          title: "本体优化完成：{{network}}，{{changes}} 处修改",
          actions: { view_result: "查看结果" },
        },
      },
      schedule: {
        finished: {
          name: "定时任务运行结束",
          title: "定时任务运行结束：{{title}}",
          actions: { view_schedule: "查看任务" },
        },
        reminder: {
          name: "提醒",
          title: "提醒：{{text}}",
          actions: { view_schedule: "查看提醒" },
        },
        paused: {
          name: "定时任务已暂停",
          title: "定时任务已暂停：{{title}}",
          actions: { view_schedule: "查看任务" },
        },
      },
      message: {
        received: {
          name: "收到消息",
          title: "{{sender}} 给你发了一条消息",
          actions: { view_message: "查看消息" },
        },
      },
    },
    "bkn-safe": {
      permission_request: {
        created: {
          name: "新的权限申请",
          title: "{{requester_name}} 申请 {{resource_name}} 的权限",
          actions: { review: "去审批" },
        },
        granted: {
          name: "权限申请已通过",
          title: "权限申请已通过：{{resource_name}}",
          actions: { view_request: "查看申请" },
        },
        rejected: {
          name: "权限申请已驳回",
          title: "权限申请已驳回：{{resource_name}}",
          actions: { view_request: "查看申请" },
        },
        invalidated: {
          name: "权限申请已失效",
          title: "权限申请已失效：{{resource_name}}",
          actions: { view_request: "查看申请" },
        },
        resource_deleted: {
          name: "权限申请的资源已删除",
          title: "权限申请的资源已删除：{{resource_name}}",
          actions: { view_request: "查看申请" },
        },
      },
    },
    "vega-backend": {
      build_task: {
        completed: {
          name: "索引构建任务完成",
          title: "索引构建任务完成：{{resource_name}}",
          actions: { view_task: "查看任务" },
        },
        failed: {
          name: "索引构建任务失败",
          title: "索引构建任务失败：{{resource_name}}",
          actions: { view_failure: "查看失败原因" },
        },
      },
      discover_task: {
        completed: {
          name: "数据发现任务完成",
          title: "数据发现任务完成：{{catalog_name}}",
          actions: { view_task: "查看任务" },
        },
        failed: {
          name: "数据发现任务失败",
          title: "数据发现任务失败：{{catalog_name}}",
          actions: { view_failure: "查看失败原因" },
        },
      },
      semantic_understanding_task: {
        failed: {
          name: "语义理解任务失败",
          title: "语义理解任务失败：{{resource_name}}",
          actions: { view_failure: "查看失败原因" },
        },
      },
    },
  },
  notificationSource: {
    "bkn-agent": "智能助手",
    "vega-backend": "数据任务",
    "bkn-safe": "权限申请",
    "agent-retrieval": "智能体权限",
  },
  notificationCenter: {
    settings: {
      title: "通知设置",
      back: "返回通知",
      bell: "铃铛提示",
      bellModes: { number: "显示数字", dot: "显示红点", once: "仅首次显示" },
      bellHints: {
        number: "显示待办和未读通知的数量，标为已读后才减少。",
        dot: "有待办或未读通知时显示红点，不显示数量。",
        once: "显示待办和新通知的数量，打开通知面板后只计待办。",
      },
      external: "站外提醒",
      sent: "只发送标题和链接，不发送通知内容。",
      channels: { email: "邮件", feishu: "飞书" },
      modes: { off: "关闭", todo: "只收待办", all: "全部" },
      reasons: {
        no_address: "你的账号没有邮箱地址",
        no_mapping: "你的账号未关联飞书账号",
        lookup_failed: "暂时无法读取你的联系方式",
      },
      loadFailed: "通知设置加载失败",
      noChannels: "管理员还没有配置邮件或飞书。",
    },
    title: "通知",
    bell: "通知",
    bellWithCount_one: "通知，{{count}} 条新消息",
    bellWithCount_other: "通知，{{count}} 条新消息",
    bellWithUnread_one: "通知，{{count}} 条待办或未读",
    bellWithUnread_other: "通知，{{count}} 条待办或未读",
    todo_one: "待处理 {{count}} 项",
    todo_other: "待处理 {{count}} 项",
    filters: {
      all: "全部",
      unread: "未读",
      trash: "回收站",
    },
    markAllRead: "全部标为已读",
    emptyTrash: "清空回收站",
    emptyTrashConfirmTitle: "清空回收站？",
    emptyTrashConfirmContent: "回收站中的通知将被彻底删除，无法恢复。",
    markRead: "标为已读",
    markUnread: "标为未读",
    delete: "删除",
    restore: "恢复",
    purge: "彻底删除",
    purgeConfirmTitle: "彻底删除这条通知？",
    purgeConfirmContent: "删除后无法恢复。",
    confirm: "删除",
    cancel: "取消",
    handled: "已处理",
    deletesIn_one: "{{count}} 天后删除",
    deletesIn_other: "{{count}} 天后删除",
    repeated_one: "共 {{count}} 次",
    repeated_other: "共 {{count}} 次",
    deletesSoon: "即将删除",
    empty: {
      all: "暂无通知",
      unread: "没有未读通知",
      trash: "回收站是空的",
    },
    loadMore: "加载更多",
    loadFailed: "通知加载失败",
    retry: "重试",
    actionFailed: "操作失败，请稍后重试",
    group_one: "{{name}} · {{count}} 条",
    group_other: "{{name}} · {{count}} 条",
    expand: "展开",
    collapse: "收起",
    groupDelete: "整组删除",
    unavailable: "通知服务暂不可用",
    search: "搜索通知",
    searchPlaceholder: "搜索名称",
    source: "来源",
    allSources: "全部来源",
    noMatches: "没有找到匹配的通知",
    more: "更多操作",
  },
};
