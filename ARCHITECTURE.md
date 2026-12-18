# BKN Studio 架构说明

## 目标

本文档描述当前 `bkn-studio` 的前端架构，以及后续业务模块如何接入现有结构。

它关注的是当前真实项目，而不是抽象母版。

## 项目定位

- `bkn-studio` 是 `bkn` 平台的统一前端
- 前端允许按业务模块对接平台内多个后端服务
- 当前默认以独立应用模式运行
- 如未来接入宿主，宿主差异统一收口到 `runtime`

## 默认技术栈

- React + TypeScript
- Vite
- React Router
- Ant Design
- axios
- react-i18next
- CSS Modules + 全局主题样式
- Vitest
- pnpm

## 总体分层

### `app`

职责：

- 应用入口
- 全局 Provider 装配
- 路由注册与聚合
- 应用壳层
- 顶部栏、左侧导航、工作区布局
- 全局文案装配

规则：

- 这里只做启动、装配和壳层
- 不放具体业务实现
- 不承载模块私有规则

### `framework`

职责：

- `runtime`
- `request`
- `context`
- `permission`
- `hooks`
- `ui`
- `scaffold`

规则：

- 这里只放跨模块复用能力
- 不写具体业务语义

### `modules`

职责：

- 具体业务模块
- 模块页面
- 模块场景
- 模块服务
- 模块文案
- 模块菜单
- 模块路由
- 模块权限与能力清单

规则：

- 模块可以依赖 `framework/*`
- 模块之间不能直接依赖彼此内部实现

## 当前关键组织方式

### 1. 文案按全局与模块拆分

全局文案：

```text
src/app/locales/resources/
  common/
  app/
  shell/
```

模块文案：

```text
src/modules/<module>/locales/
```

规则：

- 全局公共文案放 `common`
- 平台级品牌或应用信息放 `app`
- 壳层文案放 `shell`
- 模块文案必须跟模块走
- `app/locales/resources/en-US.ts` 和 `zh-CN.ts` 只负责合并，不负责长期堆积业务文案

### 2. 左侧导航按“壳层分组 + 模块贡献”组织

壳层基础导航：

```text
src/app/shell/navigation/
  base-navigation.tsx
  types.ts
```

模块菜单片段：

```text
src/modules/<module>/navigation.tsx
```

规则：

- 壳层只定义平台级分组和导航类型
- 模块自己提供菜单项
- 新模块默认通过 `navigation.tsx` 挂入现有分组
- 只有新增平台级一级分组时，才修改 `base-navigation.tsx`

### 3. 路由按模块贡献聚合

模块路由：

```text
src/modules/<module>/routes.tsx
```

应用聚合：

```text
src/app/router/
  types.ts
  module-routes.ts
  create-router.tsx
```

规则：

- 模块自己声明路由
- 模块自己声明路由贡献对象
- `app` 层统一聚合，不再手工在总路由文件里长期堆模块 import
- 默认首页入口由模块路由贡献决定

### 4. 运行时默认权限按模块 manifest 聚合

模块能力清单：

```text
src/modules/<module>/module.manifest.ts
```

运行时聚合：

```text
src/framework/runtime/
  module-manifests.ts
  dev-profile.ts
  config.ts
```

规则：

- 模块权限由模块自己声明
- 开发态默认用户由运行时聚合所有模块权限种子
- `config.ts` 只保留 runtime 合并逻辑
- 不再在 `config.ts` 中长期手写所有模块权限数组

### 5. 构建期扩展（企业版前端）

企业版独有的前端扩展代码放在 `openbkn-ee/studio/`。企业版把本仓当 submodule 引入，构建出 `bkn-studio-ee` 镜像；社区镜像里物理上没有这些扩展代码。付费能力也可以把页面放在社区 Studio，例如知识网络的 Eval：社区构建包含页面，但路由按版本门控，正式业务 API 由企业服务提供并在服务端校验许可和权限。

```text
src/framework/extension/registry.ts   注册表：路由、入口按钮、文案、能力门控
src/app/extensions/installed.ts       唯一的注册点；社区构建为空
```

规则：

- 依赖只能单向：企业版 import 本仓，本仓**绝不** import 企业版（lint 禁止 `@ee/*`）。企业版构建用打包别名把 `@/app/extensions/installed` 换成自己的注册模块，本仓不改一行
- 注册在应用挂载前完成（`main.tsx` 在建路由前 import `installed`），挂载时冻结；之后再注册直接抛错，不会悄悄少一条路由
- 每条扩展路由都由壳层包上能力守卫，显隐只看服务端 `capabilities[]`：证书档位不够时显示升级页（能力名、所需档位、授权门户与版本对比），镜像没装时说明要换镜像。能力要先登记进 `modules/subscription/capability-catalog.ts`，升级页的文案和档位从那里取
- 入口按钮走插槽，不在页面里写死：知识网络工作区概览页的按钮（`workspaceActions`，与「授权」「编辑」并排，新标签页打开扩展页）、工作区侧栏「能力验证」下的入口（`workspaceNavItems`，原地打开）、全览工具栏上把选中实例带去扩展页的按钮（`instanceHandOvers`，新标签页打开；上限可以是函数，按目标页当前设置取值）。社区构建没有注册，按钮就不存在；按钮本身不看授权，门控留给它打开的路由
- `accountWorkOrders` 为个人中心现有工单页面提供可选场景；未注册时继续使用权限工单。扩展场景自行按实时授权门控其付费请求，不能让行动治理授权影响已有权限工单的可用性。
- `actionExecutionGate` 为行动执行入口提供可选管控协商组件。执行器以 `GovernanceRequired` 冲突拒绝执行时，入口把已组装的执行输入交给该组件展示管控结论（允许、禁止、待本人确认、待外部审批），组件回调一次性执行凭证后入口原样重试；未注册时执行入口保持原有直接执行与报错行为。
- `actionControlSummary` 为行动详情提供可选摘要。扩展组件须在读取管控数据前检查实时企业版授权，未授权时隐藏摘要。
- 工作区扩展可声明 `section: "risk-control"`；行动管控复用风险管控组内既有入口，由注册表为其页面挂载能力守卫，不在能力验证组重复展示。
- `landingPath` 决定根地址落到哪里：授权覆盖该扩展的能力时按它返回的地址跳转，并在跳转状态里带上 `fromLanding`（用 `cameFromLanding` 判断），目标页据此区分「默认落地」和「打开链接」；没有扩展回答时照旧进默认模块页。根地址是壳层外的顶层 index 路由，落到扩展的整页时不会先闪出壳层。
- `topBarActions` 是壳层顶栏铃铛前的按钮，只在授权覆盖该扩展的能力时显示。扩展自己的整页可以复用 `TopBar`，用参数改 logo 去处、路径、右侧按钮（替换 `topBarActions`）、铃铛「待处理」的动作和 logo 前的控件；壳层本身不传参数。
- `accountSections` 在个人中心左栏内置项之后加分区，路由为 `/account/<id>`，由注册表挂上能力守卫，页面套用与内置分区相同的标题和说明；`visible` 按用户决定是否显示，不显示的用户打开该地址时转到个人资料。
- 扩展文案按 locale 合进 i18n 资源，不覆盖已有 key
- 数据资源知识网络的知识库入口在社区版保留，显示专业版标签并打开许可说明；有效专业版、企业版许可下不显示标签。未安装知识库扩展时由社区提示路由承接，已安装时不遮蔽实际扩展路由；服务端能力守卫继续控制实际功能，未授权时不挂载知识库实现。
- BKN 项目资源页的知识库区域通过 `projectKnowledgeBaseResources` 注册嵌入组件，传入项目编号、可编辑状态和可清理保留登记状态。区域继续由现有 `BknProjectKbSlot` 门控；未授权时不挂载组件。具体来源操作由专业版实现，社区仓不引入专业版代码。
- 工作区侧栏入口使用 `workspaceNavItems`；默认新标签页打开，`openIn: "workspace"` 使用当前页路由并高亮选中项。扩展路由可复用 `KnowledgeNetworkWorkspaceScene` 的 `section="extension"` 与 `children` 插槽，在保留知识网络导航的同时呈现扩展内容；路由仍由注册表统一挂载能力守卫。
- 扩展用到的本仓内部接口（服务、框架件）改动时，要想到企业版构建会跟着断；企业版 CI 每天拿本仓 main 构建一次来发现漂移

## 标准模块结构

推荐业务模块采用如下结构：

```text
src/modules/<module-name>/
  components/
  contracts/
  locales/
  pages/
  scenes/
  services/
  types/
  index.ts
  module.manifest.ts
  navigation.tsx
  routes.tsx
```

其中：

- `pages/`
  路由页包装器，只负责接路由和壳层
- `scenes/`
  面向复用的完整业务场景，是未来给其他智能体整合引用的主入口
- `components/`
  业务块组件，供场景拼装
- `contracts/`
  对外稳定输入输出契约
- `locales/`
  模块中英文文案
- `navigation.tsx`
  模块菜单贡献
- `routes.tsx`
  模块路由和路由贡献
- `module.manifest.ts`
  模块能力清单、权限和服务依赖
- `index.ts`
  模块统一公开出口

## 可组合架构约束

### 1. `pages` 不是复用入口

- `pages/*` 只能作为路由页
- 不允许把外部智能体的整合建立在深层页面 import 上
- 路由页应该尽量薄，只负责接入场景

### 2. `scenes` 才是可整合入口

- 外部智能体如果要整合某个业务能力，应优先引用 `scenes/*`
- `scene` 应该表达“一段完整业务场景”

### 3. 模块必须有稳定出口

- 每个模块通过 `index.ts` 对外暴露稳定入口
- 其他智能体不得直接依赖深层私有文件

### 4. 模块需要能力清单

`module.manifest.ts` 至少描述：

- 模块 id
- 模块名称
- 提供的场景
- 场景输入
- 依赖权限
- 依赖服务
- 是否要求壳层
- 是否支持嵌入模式

## framework 关键职责

### `framework/runtime`

- 统一收口运行模式差异
- 提供当前用户、权限、语言、主题等运行时配置
- 聚合模块 manifest 和开发态默认 profile

### `framework/request`

- 统一 HTTP 客户端
- 注入鉴权和语言头
- 统一处理 401 刷新和请求失败

### `framework/context`

- 提供全局 `message`、`modal`、`runtimeConfig`

### `framework/permission`

- 统一权限判断
- 统一权限显隐

### `framework/ui`

- 通用 UI 包装组件
- UI Provider
- 后续如通用组件数量继续增长，可再按 `layout / feedback / form / data-display` 分组

### `framework/scaffold`

- 页面结构骨架
- 仅提供通用结构，不承载具体业务语义

### `framework/code-preview`

- 为聊天调用与 Trace 输入详情提供共享的只读代码预览，复用 Monaco、主题和剪贴板能力。
- 只识别参数容器中的代码与语言并展示原文，不组装执行请求，不格式化或修复代码。
- 是否为 `run_code` 由各业务模块判断；组件交互与回退规则见 [代码预览说明](docs/run-code-preview.md)。

### `framework/code-editor` 与 `framework/json`

- 执行工厂与 Eval 共享代码/JSON 编辑器、只读 JSON 高亮和 Schema 字段表格；Eval 的参数值输入复用同层标量控件，不跨模块引用私有组件。
- 每个编辑器使用独立模型 URI；JSON Schema 注册合并保留外部配置，更新与卸载只处理本实例的注册。编辑器继续按需加载。
- 公共编辑器处理文本，不编译业务请求或决定保存准入；公共高亮直接显示调用方提供的文本，不重新解析数值。各模块保留自己的精度策略、参数含义、校验、授权和调用流程。
- Eval 的合同查看和试运行并排布局复用这些基础能力，不增加执行接口、改变判定标准或替代领域表单。执行工厂侧只调整公共组件提炼所需的引用及实现，保留其业务流程、校验和默认交互。
- Eval 按尚未发布的首版开发，只保留最终组件和合同；替换后直接更新调用方并删除旧入口，不保留历史路径转发、旧字段转换或新旧双轨实现。运行快照、测试集版本和历史对比属于业务模型。

## 新功能接入原则

- 页面落到 `src/modules/<module>/pages`
- 复用场景落到 `src/modules/<module>/scenes`
- 模块文案落到 `src/modules/<module>/locales`
- 模块菜单落到 `src/modules/<module>/navigation.tsx`
- 模块路由落到 `src/modules/<module>/routes.tsx`
- 接口逻辑落到 `src/modules/<module>/services`
- 类型和契约落到 `src/modules/<module>/types` 与 `contracts`
- 权限和能力清单落到 `src/modules/<module>/module.manifest.ts`
- 跨模块公共能力优先沉淀到 `framework/*`

## 宿主接入原则

- 宿主耦合统一收口到 `framework/runtime`
- 模块与页面不直接感知宿主实现细节
- 不为未来可能的宿主场景，把复杂兼容逻辑提前散落进业务页面

## API Resource 管理

数据目录模块通过 `ApiResourceScene` 提供只读 API Resource 图形化管理，场景契约从模块 `index.ts` 导出。创建入口位于兼容 API Catalog 的资源列表，详情入口为 `/data-catalog/api-resource/:resourceId`。请求、响应及 Schema 控件复用 `shared/api-definition`；Resource 专属构造与 Schema 扩展按需启用，Catalog 登录编辑保持既有流程。候选定义由 Resource 保存接口验证，已保存定义通过 ResourceData 查询验证，不在浏览器执行上游业务请求。正式契约见 [API Catalog/Resource 实现设计](https://github.com/openbkn-ai/bkn-docs/blob/main/docs/foundry/vega/design/issue-2776-generic-api-catalog-resource-implementation-design.md)。
