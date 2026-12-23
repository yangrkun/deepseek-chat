# 《DeepSeek 的聊天页面》计划文档

> 版本：v1.0　|　适用阶段：T01 规格与计划　|　最后更新：2026-12-23
>
> 配套文档：[`docs/spec.md`](./spec.md)

## 1. 总体计划

项目按 T01 → T09 共 9 个任务推进，**每个任务单独一个 feature 分支**，从 `dev` 切出，完成后 `--no-ff` 合并回 `dev` 并推送远程。全部任务完成后，推送 `dev` 并提交 PR 合并到 `main`（`main` 只读，不接受任何直接推送）。

固定流程：

```bash
git checkout dev
git pull origin dev
git checkout -b feature/Txx-名称
# 开发、自测、提交
git add <files>
git commit -m "<type>: <简述>"
git checkout dev
git merge --no-ff feature/Txx-名称 -m "merge: 合并 Txx <任务名>"
git push origin dev
```

| 任务 | feature 分支 | 主题 |
| --- | --- | --- |
| T01 | `feature/T01-spec-docs` | 规格与计划文档 |
| T02 | `feature/T02-backend-auth` | 后端骨架 + 注册登录 |
| T03 | `feature/T03-backend-conversations` | 后端会话与消息 CRUD |
| T04 | `feature/T04-backend-chat-sse` | 后端 SSE 流式 + 深度思考 + 联网搜索 + 模型切换 |
| T05 | `feature/T05-frontend-auth-layout` | 前端初始化 + 登录注册 + 聊天页布局 |
| T06 | `feature/T06-frontend-stream-md` | 前端流式 Markdown + 开关联动 |
| T07 | `feature/T07-frontend-sessions` | 前端会话管理 |
| T08 | `feature/T08-docker` | Dockerfile ×2 + docker-compose |
| T09 | `feature/T09-fix-qa` | 联调验收与修 bug |

---

## 2. 任务拆分与验收清单

### T01 规格与计划文档（`feature/T01-spec-docs`）

- **产出物**：`docs/spec.md`、`docs/plan.md`。
- **验收清单**：
  - [x] `docs/spec.md` 覆盖项目概述与技术栈、功能需求（含输入/行为/异常/验收标准）、页面结构与交互、数据库设计、API 契约、SSE 事件协议、Gitflow 规范、Docker 部署方案、环境变量清单。
  - [x] `docs/plan.md` 覆盖任务拆分、分支命名、每任务验收清单、风险与应对。
  - [x] 不包含任何业务代码；未改动其它文件。
  - [x] 提交信息为 `docs: 添加规格设计文档与计划文档`，`--no-ff` 合并回 `dev` 并推送。

### T02 后端骨架 + 注册登录（`feature/T02-backend-auth`）

- **产出物**：`backend/` 项目骨架（`app/main.py`、配置、数据库连接、模型、路由分层）、`requirements.txt`、`.env.example`、`.gitignore`、`/api/auth/register`、`/api/auth/login`、`/api/auth/me`、`/api/models`。
- **验收清单**：
  - [ ] 后端可在本地 8010 端口启动，`/docs` 可访问。
  - [ ] SQLAlchemy + PyMySQL 连接 MySQL 8（3310），可自动建表（users / conversations / messages）。
  - [ ] 注册接口：用户名唯一校验，重名返回 409；密码使用 `bcrypt` 库哈希（不使用 passlib）。
  - [ ] 登录接口：校验密码，签发 24 小时有效 JWT（`JWT_EXPIRE_HOURS` 可配置）。
  - [ ] `/api/auth/me` 与受保护接口无 token/无效 token 返回 401。
  - [ ] `.env` 已在 `.gitignore`，仓库仅含 `.env.example` 占位。
  - [ ] 使用 curl / HTTP 客户端实测注册、登录、鉴权通过。

### T03 后端会话与消息 CRUD（`feature/T03-backend-conversations`）

- **产出物**：`/api/conversations`（GET/POST）、`/api/conversations/{id}`（PATCH/DELETE）、`/api/conversations/{id}/messages`（GET）。
- **验收清单**：
  - [ ] 会话列表仅返回当前用户数据，按 `updated_at` 倒序。
  - [ ] 新建会话标题默认「新对话」，支持自定义标题。
  - [ ] 重命名校验标题非空、长度 ≤ 100。
  - [ ] 删除会话返回 204，数据库级联删除对应消息（外键 `ON DELETE CASCADE`）。
  - [ ] 访问他人或不存在会话返回 404。
  - [ ] 消息列表按 `created_at` 升序返回，包含 `role/content/reasoning/model/created_at`。
  - [ ] 所有接口未登录返回 401。

### T04 后端 SSE 流式 + 深度思考 + 联网搜索 + 模型切换（`feature/T04-backend-chat-sse`）

- **产出物**：`POST /api/chat/stream`、SSE 事件协议实现、LLM 客户端（DeepSeek，`httpx`）、模型映射（`MODEL_FLASH` / `MODEL_PRO`）、搜索客户端、`MOCK_LLM=true` 假流式。
- **验收清单**：
  - [ ] 响应为 `text/event-stream`，事件严格按 `data: {json}\n\n` 输出。
  - [ ] 事件类型齐全：`search_start`、`search_results`、`reasoning`、`content`、`title`、`done`、`error`。
  - [ ] 深度思考开启时 reasoning 与 content 分事件流式推送，并分别写入 `messages.reasoning` 与 `messages.content`。
  - [ ] 联网搜索开启时先推送搜索状态与来源，再将结果拼入上下文回答；搜索失败降级不中断对话。
  - [ ] 模型在 flash / pro 间切换生效，助手消息记录实际模型 ID；未知模型返回 422。
  - [ ] 首轮对话生成标题并通过 `title` 事件推送，同时更新会话标题与 `updated_at`。
  - [ ] `MOCK_LLM=true` 下无需 API Key 可完整演示所有事件。
  - [ ] 客户端断开后停止生成，不写入半截助手消息。
  - [ ] 用 `curl -N` 实测各事件按序到达。

### T05 前端初始化 + 登录注册 + 聊天页布局（`feature/T05-frontend-auth-layout`）

- **产出物**：`frontend/`（React 18 + Vite 5 + `@vitejs/plugin-react@4`）、登录页、注册页、聊天页三栏布局、路由守卫、统一 API 请求封装（401 跳转）。
- **验收清单**：
  - [ ] Node 18 下 `npm install && npm run dev` 正常启动，端口 3000，`/api` 代理到 8010。
  - [ ] 注册、登录、退出流程可走通，token 存 `localStorage`，未登录访问聊天页跳转登录页。
  - [ ] 401 自动清 token 并跳转登录页。
  - [ ] 左侧会话栏约 260px：顶部「＋ 新建对话」、会话列表区、底部静态「余额：CNY 11.87」「更换 API Key」。
  - [ ] 主区消息列表与底部圆角输入框 placeholder「给 DeepSeek 发送消息」。
  - [ ] 底行左侧「深度思考」「联网搜索」胶囊开关，右侧模型下拉（DeepSeek-V4.1-Flash / DeepSeek-V4.1-Pro）+ 圆形发送按钮。
  - [ ] 主色 `#4D6BFE`；助手消息下预留「复制」「重新生成」操作位。

### T06 前端流式 Markdown + 开关联动（`feature/T06-frontend-stream-md`）

- **产出物**：SSE 解析模块（`fetch` + `ReadableStream` + `TextDecoder`）、`react-markdown` + `remark-gfm` + `rehype-highlight` 渲染组件、思考区折叠组件、搜索状态与来源卡片、开关/模型参数联动、复制与重新生成、停止生成。
- **验收清单**：
  - [ ] 发送消息后正文逐帧渲染，Markdown 标题/列表/表格/代码块/链接正确显示。
  - [ ] 深度思考开启：灰色可折叠思考区实时流式展示 reasoning，与正文分离。
  - [ ] 联网搜索开启：先显示「正在搜索」，再显示来源卡片，随后流式回答。
  - [ ] 模型下拉与两个开关的值正确放入 `/api/chat/stream` 请求体。
  - [ ] 「复制」可复制正文；「重新生成」能重新请求并替换回复。
  - [ ] 生成中可停止，停止后状态恢复可继续发送。
  - [ ] `done` / `error` 事件处理正确，无控制台报错。

### T07 前端会话管理（`feature/T07-frontend-sessions`）

- **产出物**：会话列表加载与切换、新建会话、删除会话（确认后）、重命名会话、历史消息加载与分开展示 reasoning/正文。
- **验收清单**：
  - [ ] 登录后自动加载当前用户会话并按更新时间倒序展示。
  - [ ] 「＋ 新建对话」创建会话并切换为当前会话。
  - [ ] 切换会话加载对应历史消息，思考区与正文分开还原。
  - [ ] 删除会话有确认，删除当前会话后正确切换或进入新会话态，列表刷新。
  - [ ] 重命名即时生效并同步后端。
  - [ ] 收到 `title` 事件后侧栏标题自动更新。
  - [ ] 发送消息后当前会话置顶（按 `updated_at` 排序）。

### T08 Dockerfile ×2 + docker-compose（`feature/T08-docker`）

- **产出物**：`frontend/Dockerfile`、`frontend/nginx.conf`、`backend/Dockerfile`、根目录 `docker-compose.yml`、`backend/.env.example` 完善、`.dockerignore`。
- **验收清单**：
  - [ ] `docker compose up -d --build` 一次拉起 frontend / backend / mysql 三容器且状态健康。
  - [ ] 端口映射正确：3000:80、8010:8000、3310:3306，未占用禁用端口。
  - [ ] mysql 使用命名卷 `mysql_data` 且配置 healthcheck；backend 等待 mysql healthy 后启动。
  - [ ] nginx `/api/` 反代到 `backend:8000`，SSE 不被缓冲（`proxy_buffering off` 等）。
  - [ ] 浏览器访问 `http://localhost:3000` 可完成登录、发消息流式输出等核心流程。
  - [ ] `.env` 未进入仓库与镜像；`.env.example` 只有占位值。
  - [ ] 重启容器后数据仍在（卷持久化）。

### T09 联调验收与修 bug（`feature/T09-fix-qa`）

- **产出物**：按功能分 50 分 + 规范分 50 分逐项验收记录与修复提交。
- **验收清单**：
  - [ ] 登录注册（10 分）：注册、重名报错、登录、401 跳转、退出清 token。
  - [ ] SSE 流式对话 + Markdown 流式渲染（5 分）。
  - [ ] 深度思考：reasoning 与正文分开、实时流式展示、入库与历史还原（10 分）。
  - [ ] 联网搜索：先搜索展示来源，再结合结果流式回答（10 分）。
  - [ ] 会话管理：列表、新建、删除、重命名（5 分）。
  - [ ] 模型切换：flash / v4 Pro 手动切换并记录到消息（5 分）。
  - [ ] 全流程无报错、无 bug（5 分），包含 Docker Compose 部署后验收。
  - [ ] 规范项复查：前后端独立初始化、`docs/spec.md` 与 `docs/plan.md`、gitflow 分支记录、Conventional Commits、`.env` 不入库、Dockerfile ×2 + 三容器 compose。
  - [ ] 合并回 `dev` 并推送；从 `dev` 向 `main` 提交 PR 合并（不直接推送 `main`）。

---

## 3. 风险与应对

| 风险 | 表现 | 应对 |
| --- | --- | --- |
| SSE 被 Nginx 缓冲 | 生产容器下回答整段一次性出现，非流式 | Nginx `/api/` 配置 `proxy_buffering off; proxy_cache off; proxy_http_version 1.1; proxy_set_header Connection ""; chunked_transfer_encoding on;`，后端响应加 `X-Accel-Buffering: no` |
| bcrypt 与 passlib 冲突 | passlib 1.7.4 读取 bcrypt 4.x 的 `__about__` 报错/告警，或哈希校验失败 | **不使用 passlib**，直接使用 `bcrypt` 库：`bcrypt.hashpw` / `bcrypt.checkpw`，锁定 `bcrypt` 版本 |
| CORS 跨域 | 开发期前端 3000 直接请求后端 8010 被浏览器拦截 | 后端启用 `CORSMiddleware`，允许 `http://localhost:3000`（及 127.0.0.1:3000），允许 Authorization 头；生产期同源走 Nginx 反代 |
| MySQL 未就绪即启动后端 | 后端启动连接失败退出，或首次建表失败 | mysql 配置 healthcheck，backend `depends_on` 使用 `condition: service_healthy`；后端启动连接加短重试 |
| MySQL 字符集/中文 | 中文乱码、emoji 写入失败 | 库表统一 `utf8mb4` / `utf8mb4_unicode_ci`，连接串带 `charset=utf8mb4` |
| Node 18 与新版 Vite 不兼容 | Vite 6/7 要求 Node 20+，安装或启动失败 | 前端固定 Vite 5 + `@vitejs/plugin-react@4`，Docker 构建使用 `node:18-alpine` |
| 端口冲突 | 8000/3306/8080/8081/8001 已被旧容器占用，启动失败 | 统一使用前端 3000、后端 8010、MySQL 3310；容器内监听 80/8000/3306 |
| 没有 API Key | 无法调用真实 DeepSeek / 搜索服务，功能无法演示 | 提供 `MOCK_LLM=true` 假流式：按同一 SSE 协议输出 Mock 搜索来源、reasoning、content、title、done |
| 模型 ID 不匹配 | `.env` 中模型 ID 在账号下不可用导致 400/404 | 模型 ID 全部走 `MODEL_FLASH` / `MODEL_PRO` 环境变量映射，不写死；T04 前确认真实可用 ID |
| 搜索服务不可用或超时 | 联网搜索开关打开后卡住或整轮失败 | 搜索设置较短超时，失败时推送空 `search_results` 并降级为普通回答，不中断对话 |
| 客户端中断/网络异常 | 流中断后后端继续生成并写入半截消息 | 后端检测断开（`request.is_disconnected()`）后停止迭代且不写库；前端 `AbortController` 与错误态处理 |
| WSL Docker 通道 | 当前 shell 为 Windows Git Bash，Docker 仅在 WSL 内可用 | T08/T09 在 WSL Ubuntu 内执行 `docker compose` 命令，Windows 侧仅用浏览器访问映射端口 |
| 密钥泄露 | `.env` 或真实 Key 被提交进仓库 | `.gitignore` 忽略 `backend/.env` 及各类 `.env`；仅提交 `.env.example` 占位；提交前 `git status` 检查 |
| 误操作 main | 在 main 上 commit / push / 直接合并 | 全程只在 feature 与 dev 操作；main 仅通过远程 PR 合并 |
| 消息列表无来源字段 | 刷新历史后联网搜索的来源卡片无法还原（schema 中无 sources 字段） | 回答正文中以 Markdown 链接引用来源，保证历史仍可见引用；来源卡片仅实时流式展示。如需持久化来源卡片，后续评审确认是否扩展表结构 |

---

## 4. 里程碑

| 里程碑 | 包含任务 | 完成标志 |
| --- | --- | --- |
| M1 文档与设计 | T01 | 规格、计划文档合入 dev |
| M2 后端完成 | T02–T04 | 注册登录、会话 CRUD、SSE（思考/搜索/模型切换/Mock）本地实测通过 |
| M3 前端完成 | T05–T07 | 浏览器端登录注册、流式渲染、开关联动、会话管理全流程可用 |
| M4 部署与验收 | T08–T09 | Docker Compose 三容器运行正常，功能与规范逐项验收通过，PR 合并到 main |
