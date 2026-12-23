# 《DeepSeek 的聊天页面》规格设计文档

> 版本：v1.0　|　适用阶段：T01 规格与计划　|　最后更新：2026-12-23

## 1. 项目概述与技术栈

### 1.1 项目概述

本项目是一个可用的 Web 聊天应用「DeepSeek 的聊天页面」，支持用户注册登录、SSE 流式对话、Markdown 流式渲染、深度思考（reasoning 与正文分离实时展示）、联网搜索（先展示来源再结合结果回答）、会话管理（列表 / 新建 / 删除 / 重命名）以及模型切换（DeepSeek-V4.1-Flash / DeepSeek-V4.1-Pro）。项目通过 Docker Compose 部署为前端、后端、MySQL 三个容器。

### 1.2 技术栈

| 层次 | 技术选型 | 说明 |
| --- | --- | --- |
| 前端 | React 18 + Vite 5（`@vitejs/plugin-react@4`） | WSL 内 Node 为 v18.19.1，必须使用 Vite 5 与 `@vitejs/plugin-react@4` |
| 前端依赖 | react-router-dom、react-markdown、remark-gfm、rehype-highlight、highlight.js | Markdown 流式渲染与代码高亮 |
| 后端 | FastAPI（Python 3.12）+ Uvicorn | 容器内监听 8000，宿主机映射 8010 |
| 后端依赖 | SQLAlchemy 2.x、PyMySQL、bcrypt、PyJWT、httpx | 密码哈希使用 `bcrypt` 库，**不使用 passlib** |
| 数据库 | MySQL 8.0 | 宿主机映射 3310:3306，命名卷 `mysql_data` |
| 部署 | Docker Compose | `frontend` / `backend` / `mysql` 三容器 |
| 反向代理 | Nginx（frontend 容器内） | 托管 Vite 构建产物并反代 `/api/` 到 `backend:8000`，关闭 SSE 缓冲 |

### 1.3 端口约定

本机 8000、3306、8080、8081、8001 已被其它旧容器占用，**禁止使用**。本项目统一使用：

| 服务 | 容器内端口 | 宿主机端口 |
| --- | --- | --- |
| frontend（Nginx） | 80 | 3000 |
| backend（Uvicorn） | 8000 | 8010 |
| mysql | 3306 | 3310 |

---

## 2. 功能需求清单

### 2.1 登录注册

- **输入**：用户名（3–50 位，字母/数字/下划线/中文，去首尾空格）、密码（6–64 位）。
- **行为**：
  - 注册：校验用户名唯一；使用 `bcrypt` 对密码哈希后写入 `users`；注册成功返回用户信息（不含密码哈希）。
  - 登录：校验用户名与密码（`bcrypt.checkpw`），成功后签发 JWT（HS256，有效期 24 小时，`sub` 为用户 ID），返回 `access_token` 与用户信息。
  - 前端将 token 存入 `localStorage`；请求携带 `Authorization: Bearer <token>`；退出登录时清除 token 并跳转登录页。
  - 受保护接口统一鉴权：无 token、token 无效或过期均返回 401。
- **异常**：
  - 注册重名 → 409「用户名已存在」。
  - 登录用户名或密码错误 → 401「用户名或密码错误」。
  - 参数缺失或格式不合法 → 422。
  - 未登录访问受保护接口或前端页面 → 后端 401，前端拦截 401 并跳转登录页。
- **验收标准**：
  - 新用户名注册成功，重复用户名返回 409 且不产生脏数据。
  - 数据库中 `password_hash` 为 bcrypt 哈希串，非明文。
  - 登录获得的 JWT 在 24 小时内可正常访问 `/api/auth/me` 等接口，过期后返回 401。
  - 退出登录后本地 token 被清除，刷新页面回到登录页。

### 2.2 SSE 流式对话

- **输入**：`POST /api/chat/stream`，JSON 请求体 `{conversation_id, content, model, deep_thinking, web_search}`。
- **行为**：
  - 后端返回 `Content-Type: text/event-stream`，`Cache-Control: no-cache`，`X-Accel-Buffering: no`。
  - 后端先写入用户消息（role=user），再按事件协议逐行输出 `data: {json}\n\n`，最后写入助手消息（role=assistant）。
  - 前端使用 `fetch` + `ReadableStream` + `TextDecoder` 逐帧解析 SSE，边收边渲染；支持中断（AbortController）。
- **异常**：
  - 未登录 → 401；会话不存在或不属于当前用户 → 404；请求体不合法 → 422。
  - 流开始后的上游错误（LLM 超时、限流、网络错误）以 `{"type":"error","message":...}` 事件下发，前端在消息区展示错误提示并恢复输入状态。
  - 客户端主动中断时，后端停止迭代，不写入未完成的助手消息。
- **验收标准**：
  - `curl -N` 可观察到逐帧到达的 SSE 事件。
  - 前端文字逐段出现而非整段一次性出现。
  - 一轮对话结束后刷新页面，消息仍能从历史接口加载。

### 2.3 Markdown 流式渲染

- **输入**：助手消息 `content` 的增量片段。
- **行为**：
  - 正文使用 `react-markdown` + `remark-gfm` + `rehype-highlight` 渲染，支持标题、列表、表格、引用、代码块高亮、链接等。
  - 增量内容拼接后即时渲染，Markdown 结构（加粗、列表、代码块等）边到边渲染；流式过程中未闭合的代码块也能正常显示。
- **异常**：
  - 模型输出非法 HTML 不执行（react-markdown 默认不渲染原始 HTML）。
  - 空内容或仅空白时展示占位/光标。
- **验收标准**：
  - 回答中的标题、列表、表格、行内代码、代码块、链接均正确渲染。
  - 流式过程中 Markdown 结构实时生效，无闪烁或报错。

### 2.4 深度思考

- **输入**：`deep_thinking=true/false` 开关。
- **行为**：
  - 开关打开时，模型推理过程通过 `{"type":"reasoning","delta":...}` 流式推送，正文通过 `{"type":"content","delta":...}` 流式推送，两者**分开推送、分开展示**。
  - 思考区位于正文上方，灰色背景、可折叠；思考进行中默认展开并实时滚动更新，正文开始后允许折叠。正文不包含思考内容。
  - 入库时 `messages.reasoning` 保存思考内容（可为 NULL），`messages.content` 保存正文；历史加载时同样分开渲染。
  - 开关关闭时，不请求思考内容，`reasoning` 为 NULL。
- **异常**：
  - 模型未返回 reasoning 时，思考区不展示。
  - `MOCK_LLM=true` 时按相同事件协议返回假 reasoning 与假 content。
- **验收标准**：
  - 打开开关后，思考区实时流式显示 reasoning，正文区同时/随后实时显示 content，两者互不混杂。
  - 刷新页面后，历史消息仍分开展示思考区与正文。
  - 数据库中对应助手消息的 `reasoning` 与 `content` 分别存储。

### 2.5 联网搜索

- **输入**：`web_search=true/false` 开关与用户问题 `content`。
- **行为**：
  - 开关打开时，后端先调用搜索服务（由 `SEARCH_API_KEY` 配置），将搜索状态以 `{"type":"search_start","query":...}` 推送给前端，前端显示「正在搜索」。
  - 搜索完成后推送 `{"type":"search_results","results":[{title,url,snippet}]}`，前端展示来源卡片（标题、链接、摘要）。
  - 后端将搜索结果整理后拼入模型上下文（system/上下文消息），让模型结合结果回答并携带来源引用（Markdown 链接）。
  - 搜索完成后再开始流式输出 reasoning / content。
  - `MOCK_LLM=true` 时返回固定的 Mock 搜索来源与结合来源的 Mock 回答，保证无 Key 可演示。
- **异常**：
  - 搜索服务超时或失败：推送 `{"type":"search_results","results":[]}` 并在上下文注明搜索失败，模型继续正常回答；不因搜索失败中断整轮对话。
  - `SEARCH_API_KEY` 未配置时按空结果处理（Mock 模式除外）。
- **验收标准**：
  - 打开联网搜索发送问题，界面先出现「正在搜索」，随后出现来源卡片，再出现回答正文。
  - 回答内容能体现对搜索结果的引用（含来源链接）。
  - 关闭开关时，不触发搜索事件与来源卡片。

### 2.6 会话管理

- **输入**：会话列表查询、新建、删除、重命名（新标题 1–100 字符）。
- **行为**：
  - 会话列表：仅返回当前用户的会话，按 `updated_at` 倒序。
  - 新建会话：`POST /api/conversations`，标题默认「新对话」，可选传入标题。
  - 删除会话：`DELETE /api/conversations/{id}`，数据库外键级联删除该会话全部消息；若删除的是当前会话，前端切到下一个会话或新建态。
  - 重命名会话：`PATCH /api/conversations/{id}`，更新标题。
  - 首轮对话完成后，若会话标题仍为「新对话」，后端根据用户首条问题生成简短标题并通过 `{"type":"title","title":...}` 事件推送，前端更新列表。
  - 发送/收到消息后更新所属会话的 `updated_at`，使会话列表保持最近活跃在前。
- **异常**：
  - 会话不存在或不属于当前用户 → 404（不泄露他人会话是否存在）。
  - 标题为空或超长 → 422。
  - 未登录 → 401。
- **验收标准**：
  - 会话列表仅显示当前用户会话且按最近更新排序。
  - 新建会话立即出现在列表并可发送消息。
  - 删除会话后列表移除，数据库中该会话消息被级联删除。
  - 重命名后侧栏与后续刷新均显示新标题。

### 2.7 模型切换

- **输入**：输入区模型下拉选择 `flash`（显示 DeepSeek-V4.1-Flash）或 `pro`（显示 DeepSeek-V4.1-Pro），随 `/api/chat/stream` 的 `model` 字段提交。
- **行为**：
  - 后端通过 `.env` 中的 `MODEL_FLASH` / `MODEL_PRO` 将逻辑模型名映射为真实模型 ID，**不写死在代码中**。
  - 每条助手消息的 `model` 字段记录本次实际使用的模型标识（真实模型 ID，最长 60 字符）。
  - `/api/models` 返回可选模型列表供前端渲染下拉。
- **异常**：
  - 传入未知模型标识 → 422。
  - `MODEL_FLASH` / `MODEL_PRO` 未配置时启动阶段或请求阶段给出明确错误；`MOCK_LLM=true` 时可不依赖真实模型 ID。
- **验收标准**：
  - 在 flash 与 pro 间切换后发送消息，请求体 `model` 正确变化。
  - 数据库助手消息记录的 `model` 随选择变化。
  - 修改 `.env` 中模型 ID 无需改代码即可生效。

---

## 3. 页面结构与交互

### 3.1 页面清单

| 路由 | 页面 | 说明 |
| --- | --- | --- |
| `/login` | 登录页 | 用户名、密码、登录按钮、跳转注册链接；已登录访问则跳转聊天页 |
| `/register` | 注册页 | 用户名、密码、确认密码、注册按钮、跳转登录链接 |
| `/`（或 `/chat`） | 聊天页 | 需登录；三栏布局（左侧会话栏 / 主区消息列表 / 底部输入区） |

### 3.2 视觉规范

- 主色：`#4D6BFE`。
- 整体风格参考 DeepSeek 聊天页面：浅色背景、圆角卡片、简洁留白。

### 3.3 聊天页布局

1. **左侧会话栏（宽约 260px）**
   - 顶部：「＋ 新建对话」按钮。
   - 中部：会话列表（当前用户，按更新时间倒序），当前会话高亮；每项支持重命名、删除操作。
   - 底部：静态展示「余额：CNY 11.87」与「更换 API Key」入口（仅展示，不接入真实计费/Key 管理）。
2. **主区消息列表**
   - 用户消息与助手消息分角色展示。
   - 助手消息：深度思考开启时，正文上方显示灰色可折叠思考区；联网搜索开启时，正文上方显示来源卡片。
   - 助手消息底部操作：「复制」「重新生成」。
     - 复制：复制正文 Markdown 文本到剪贴板。
     - 重新生成：取该助手消息前最近一条用户消息重新请求，替换该条助手消息。
   - 空会话状态：居中欢迎语与示例引导。
3. **底部输入区**
   - 圆角输入框，placeholder 为「给 DeepSeek 发送消息」；支持 Enter 发送、Shift+Enter 换行；生成中发送按钮变为停止按钮。
   - 底行左侧：「深度思考」「联网搜索」两个胶囊开关（打开态使用主色）。
   - 底行右侧：模型下拉（DeepSeek-V4.1-Flash / DeepSeek-V4.1-Pro）+ 圆形发送按钮。

### 3.4 交互细节

- 所有接口 401 时清除 token 并跳转 `/login`。
- 发送消息后立刻在消息列表插入用户消息，并创建助手占位消息用于流式填充。
- 流式过程中自动滚动到底部（用户手动上滚时不强制吸底）。
- 错误事件或网络错误在助手消息位置展示错误提示，不影响后续发送。

---

## 4. 数据库设计

MySQL 8.0，字符集 `utf8mb4`，排序规则 `utf8mb4_unicode_ci`，存储引擎 InnoDB（支持外键级联）。数据库名默认 `deepseek_chat`（由 `DATABASE_URL` 指定）。

### 4.1 users

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | 用户 ID |
| username | VARCHAR(50) | NOT NULL, UNIQUE | 用户名 |
| password_hash | VARCHAR(255) | NOT NULL | bcrypt 哈希 |
| created_at | DATETIME | NOT NULL, DEFAULT CURRENT_TIMESTAMP | 创建时间 |

索引：`UNIQUE KEY uk_users_username (username)`。

### 4.2 conversations

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | 会话 ID |
| user_id | BIGINT UNSIGNED | NOT NULL, FK → users(id) ON DELETE CASCADE | 所属用户 |
| title | VARCHAR(100) | NOT NULL, DEFAULT '新对话' | 会话标题 |
| created_at | DATETIME | NOT NULL, DEFAULT CURRENT_TIMESTAMP | 创建时间 |
| updated_at | DATETIME | NOT NULL, DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP | 更新时间（排序依据） |

索引：`KEY idx_conversations_user_updated (user_id, updated_at)`；外键 `fk_conversations_user_id`。

### 4.3 messages

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | 消息 ID |
| conversation_id | BIGINT UNSIGNED | NOT NULL, FK → conversations(id) ON DELETE CASCADE | 所属会话 |
| role | ENUM('user','assistant') | NOT NULL | 角色 |
| content | MEDIUMTEXT | NOT NULL | 正文（用户输入或助手回答） |
| reasoning | MEDIUMTEXT | NULL | 深度思考内容；关闭或无思考时为 NULL |
| model | VARCHAR(60) | NULL | 助手消息所用模型 ID；用户消息为 NULL |
| created_at | DATETIME | NOT NULL, DEFAULT CURRENT_TIMESTAMP | 创建时间 |

索引：`KEY idx_messages_conversation_created (conversation_id, created_at)`；外键 `fk_messages_conversation_id`。

### 4.4 参考 DDL

```sql
CREATE DATABASE IF NOT EXISTS deepseek_chat
  DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(50) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_users_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE conversations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(100) NOT NULL DEFAULT '新对话',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_conversations_user_updated (user_id, updated_at),
  CONSTRAINT fk_conversations_user_id FOREIGN KEY (user_id)
    REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  conversation_id BIGINT UNSIGNED NOT NULL,
  role ENUM('user','assistant') NOT NULL,
  content MEDIUMTEXT NOT NULL,
  reasoning MEDIUMTEXT NULL,
  model VARCHAR(60) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_messages_conversation_created (conversation_id, created_at),
  CONSTRAINT fk_messages_conversation_id FOREIGN KEY (conversation_id)
    REFERENCES conversations (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

## 5. API 契约

### 5.1 通用约定

- 基础前缀：`/api`。
- 请求/响应体均为 JSON（`/api/chat/stream` 响应为 `text/event-stream`）。
- 认证：除注册、登录、模型列表外，均需请求头 `Authorization: Bearer <JWT>`。
- 通用错误体：`{"detail": "错误说明"}`。
- 时间字段为 ISO 8601 字符串（UTC）。

### 5.2 认证接口

#### POST /api/auth/register

- 请求体：`{"username": "alice", "password": "secret123"}`
- 成功 `201`：
  ```json
  {"id": 1, "username": "alice", "created_at": "2026-12-23T10:00:00Z"}
  ```
- 错误：`409` 用户名已存在；`422` 参数不合法。

#### POST /api/auth/login

- 请求体：`{"username": "alice", "password": "secret123"}`
- 成功 `200`：
  ```json
  {
    "access_token": "<jwt>",
    "token_type": "bearer",
    "expires_in": 86400,
    "user": {"id": 1, "username": "alice"}
  }
  ```
- 错误：`401` 用户名或密码错误；`422` 参数不合法。

#### GET /api/auth/me

- 请求头：`Authorization: Bearer <jwt>`
- 成功 `200`：`{"id": 1, "username": "alice", "created_at": "2026-12-23T10:00:00Z"}`
- 错误：`401` 未登录或 token 无效/过期。

### 5.3 会话与消息接口

#### GET /api/conversations

- 成功 `200`：当前用户会话数组，按 `updated_at` 倒序：
  ```json
  [{"id": 1, "title": "新对话", "created_at": "...", "updated_at": "..."}]
  ```
- 错误：`401`。

#### POST /api/conversations

- 请求体：`{"title": "可选，默认 新对话"}`
- 成功 `201`：`{"id": 1, "title": "新对话", "created_at": "...", "updated_at": "..."}`
- 错误：`401`；`422` 标题超长。

#### PATCH /api/conversations/{id}

- 请求体：`{"title": "新标题"}`
- 成功 `200`：更新后的会话对象。
- 错误：`401`；`404` 会话不存在或不属于当前用户；`422` 标题为空/超长。

#### DELETE /api/conversations/{id}

- 成功 `204`（无响应体），级联删除消息。
- 错误：`401`；`404` 会话不存在或不属于当前用户。

#### GET /api/conversations/{id}/messages

- 成功 `200`：按 `created_at` 升序的消息数组：
  ```json
  [{"id": 1, "role": "user", "content": "你好", "reasoning": null, "model": null, "created_at": "..."},
   {"id": 2, "role": "assistant", "content": "你好！", "reasoning": "……", "model": "deepseek-chat", "created_at": "..."}]
  ```
- 错误：`401`；`404` 会话不存在或不属于当前用户。

### 5.4 模型接口

#### GET /api/models

- 成功 `200`（可匿名访问）：
  ```json
  {"models": [
    {"id": "flash", "name": "DeepSeek-V4.1-Flash"},
    {"id": "pro", "name": "DeepSeek-V4.1-Pro"}
  ]}
  ```
- 说明：`id` 为前端提交的逻辑标识，真实模型 ID 由后端从 `.env` 映射。

### 5.5 对话接口

#### POST /api/chat/stream

- 请求头：`Authorization: Bearer <jwt>`，`Content-Type: application/json`。
- 请求体：
  ```json
  {
    "conversation_id": 1,
    "content": "请介绍一下 FastAPI",
    "model": "flash",
    "deep_thinking": true,
    "web_search": false
  }
  ```
- 成功 `200`：`Content-Type: text/event-stream; charset=utf-8`，事件协议见第 6 节。
- 错误（流开始前，返回 JSON）：
  - `401` 未登录；
  - `404` 会话不存在或不属于当前用户；
  - `422` `content` 为空/超长、`model` 非法、参数缺失。
- 错误（流开始后）：以 `{"type":"error","message":...}` 事件下发并结束流。

---

## 6. SSE 事件协议

每个事件一行，格式为 `data: {json}\n\n`（UTF-8），`json` 为单行 JSON：

| type | 字段 | 触发时机 | 前端行为 |
| --- | --- | --- | --- |
| `search_start` | `query: string` | 开启联网搜索、开始搜索时 | 显示「正在搜索」状态 |
| `search_results` | `results: [{title, url, snippet}]` | 搜索完成时（失败时为空数组） | 渲染来源卡片列表 |
| `reasoning` | `delta: string` | 深度思考内容增量 | 追加到可折叠思考区 |
| `content` | `delta: string` | 正文增量 | 追加到正文并流式 Markdown 渲染 |
| `title` | `title: string` | 首轮对话生成会话标题时 | 更新侧栏会话标题 |
| `done` | `message_id: number` | 流正常结束、助手消息已入库 | 结束生成态，记录消息 ID |
| `error` | `message: string` | 流过程中发生错误 | 展示错误提示并结束生成态 |

事件顺序（开启全部开关时）：

```
search_start → search_results → reasoning* → content* → title? → done
```

关闭联网搜索时无 `search_start` / `search_results`；关闭深度思考时无 `reasoning`。示例：

```
data: {"type":"search_start","query":"FastAPI 是什么"}

data: {"type":"search_results","results":[{"title":"FastAPI 官方文档","url":"https://fastapi.tiangolo.com","snippet":"FastAPI 是一个现代、高性能的 Python Web 框架。"}]}

data: {"type":"reasoning","delta":"用户想了解 FastAPI，我需要先说明它基于 Starlette 和 Pydantic……"}

data: {"type":"content","delta":"FastAPI 是一个现代的 Python Web 框架，参考[官方文档](https://fastapi.tiangolo.com)。"}

data: {"type":"title","title":"FastAPI 是什么"}

data: {"type":"done","message_id":12}
```

---

## 7. Gitflow 规范

### 7.1 分支模型

| 分支 | 角色 | 规则 |
| --- | --- | --- |
| `main` | 发布分支 | **只读**；远程受保护，禁止删除、禁止直接推送、禁止本地 commit/merge/rebase；只接受来自 `dev` 的 PR 合并 |
| `dev` | 集成分支 | 所有 feature 分支的汇合点；功能完成后推送远程，再提 PR 合并到 `main` |
| `feature/*` | 功能分支 | 从 `dev` 切出，**每个任务单独一个**；完成后 `--no-ff` 合并回 `dev` 并删除（或保留）该 feature 分支 |

分支命名：`feature/Txx-名称`，如 `feature/T01-spec-docs`、`feature/T02-backend-auth`。

### 7.2 固定工作流

```bash
git checkout dev
git pull origin dev
git checkout -b feature/Txx-名称
# 在 feature 分支开发并提交
git add <files>
git commit -m "feat: ..."
git checkout dev
git merge --no-ff feature/Txx-名称 -m "merge: 合并 Txx ..."
git push origin dev
```

### 7.3 Conventional Commits

提交信息格式：`<type>: <简述>`。常用类型：

- `feat`：新功能
- `fix`：缺陷修复
- `docs`：文档
- `chore`：构建、依赖、配置等杂项
- `refactor`：重构
- `style`：样式/格式
- `test`：测试

合并提交统一使用：`merge: 合并 Txx <任务名>`。

### 7.4 安全约束

- `backend/.env` 不提交仓库（写入 `.gitignore`）；仓库只提供 `backend/.env.example`，值为占位。
- 不在源码、文档、提交信息中出现真实 API Key、JWT 密钥等敏感信息。

---

## 8. Docker 部署方案

### 8.1 容器拓扑

| 服务 | 镜像/构建 | 容器端口 | 宿主机端口 | 说明 |
| --- | --- | --- | --- | --- |
| `frontend` | `frontend/Dockerfile`（node:18-alpine 构建 → nginx:alpine 运行） | 80 | 3000 | 托管静态资源，反代 `/api/` |
| `backend` | `backend/Dockerfile`（python:3.12-slim） | 8000 | 8010 | `uvicorn app.main:app --host 0.0.0.0 --port 8000` |
| `mysql` | `mysql:8.0` | 3306 | 3310 | 命名卷 `mysql_data`，带 healthcheck |

### 8.2 frontend 容器

- 多阶段构建：阶段一 `node:18-alpine` 执行 `npm ci && npm run build`；阶段二 `nginx:alpine` 拷贝 `dist/` 与 `nginx.conf`。
- Nginx 配置要点：
  - `location /` 使用 `try_files $uri $uri/ /index.html;` 支持前端路由。
  - `location /api/` 反代到 `http://backend:8000`（保留 `/api/` 前缀）。
  - 关闭 SSE 缓冲：

    ```nginx
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_cache off;
    chunked_transfer_encoding on;
    proxy_read_timeout 600s;
    ```

### 8.3 backend 容器

- 基于 `python:3.12-slim`，安装 `requirements.txt`，启动命令：`uvicorn app.main:app --host 0.0.0.0 --port 8000`。
- 通过 `env_file: ./backend/.env` 注入环境变量。
- `depends_on: mysql: condition: service_healthy`。
- 启动时等待数据库就绪（重试连接），并确保表结构存在。

### 8.4 mysql 容器

- 镜像 `mysql:8.0`，环境变量 `MYSQL_ROOT_PASSWORD`、`MYSQL_DATABASE=deepseek_chat`、`MYSQL_USER`、`MYSQL_PASSWORD`（由 `.env` 提供）。
- 端口 `3310:3306`。
- 命名卷：`mysql_data:/var/lib/mysql`。
- healthcheck：`mysqladmin ping -h 127.0.0.1 -u$$MYSQL_USER -p$$MYSQL_PASSWORD`（间隔 5s、超时 5s、重试 10 次）。

### 8.5 其他约定

- `backend/.env` 不提交仓库；Compose 通过 `env_file` 读取本地 `.env`。
- 容器间通过服务名通信（`backend`、`mysql`），数据库地址使用 `mysql:3306`。
- 前端开发期通过 Vite 代理 `/api` 到 `http://localhost:8010`；生产期统一走 Nginx 反代。

---

## 9. 环境变量清单

变量统一放在 `backend/.env`（不入库），`backend/.env.example` 提供占位示例。

| 变量 | 示例值 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | `mysql+pymysql://chat:chat_pass@mysql:3306/deepseek_chat?charset=utf8mb4` | 后端数据库连接串（本地开发时将主机改为 `127.0.0.1:3310`） |
| `JWT_SECRET` | `change-me-to-a-long-random-string` | JWT 签名密钥，生产必须替换为强随机值 |
| `JWT_EXPIRE_HOURS` | `24` | JWT 有效期（小时） |
| `DEEPSEEK_API_KEY` | `sk-xxxx` | DeepSeek API Key（占位） |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | DeepSeek API 基础地址 |
| `MODEL_FLASH` | `deepseek-chat` | 「DeepSeek-V4.1-Flash」映射的真实模型 ID |
| `MODEL_PRO` | `deepseek-reasoner` | 「DeepSeek-V4.1-Pro」映射的真实模型 ID |
| `SEARCH_API_KEY` | `your-search-api-key` | 联网搜索服务 API Key（占位） |
| `MOCK_LLM` | `false` | `true` 时不调用真实 LLM/搜索，走假流式演示 |

> 说明：`MODEL_FLASH` / `MODEL_PRO` 的真实取值以账号实际可用的模型 ID 为准，仅通过 `.env` 配置，代码中不写死。
