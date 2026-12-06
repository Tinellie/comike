# 01. 系统架构、账号权限与安全机制

> 📌 本篇说明：Comike 的前后端是如何协作的、端口和静态资源如何挂接，以及用户注册、登录、权限分级和防跨站保护的完整运作流程。

---

## 1. 运行时架构与请求分层

Comike 采用**单体部署、前后端同源**架构：开发期前后端分离启动，生产期由同一个 Express 服务托管后端 API 与构建后的前端静态文件。

| 运行模式 | 前端地址 | 后端地址 | 说明 |
| :--- | :--- | :--- | :--- |
| 本地开发 (`npm run dev`) | Vite 开发服务器（默认 `http://localhost:24673`） | Express（`PORT=24674`） | Vite 代理 `/api` 到后端；`HALL_EDITOR_ORIGIN` 允许开发端口写操作 |
| 生产容器 (`compose.yaml`) | 同源挂载 `client/dist/` | Express（`PORT=3001`） | 外部网关（如 Caddy）反代至 `comike-web:3001`，开启 `TRUST_PROXY=true` |

### 后端路由与资源总览（`server/src/app.ts`）

```text
HTTP 请求
├── /api/health, /api/health/db          # 存活检查 & 数据库连通性检查（Docker healthcheck）
├── /api/auth/*                          # 注册、登录、登出、查询当前用户 /me
├── /api/activity/*                      # 操作记录上报；管理员读取日志和设置开关
├── /api/admin/*                         # 仅管理员：Twitter 账户状态、配置与用户权限
├── /api/booths/*                        # 社团列表/详情/选项/地图预加载/收藏编辑/图片静态文件
│   └── /api/booths/twitter-completion/* # 从 Pixiv 反查补全 Twitter ID
├── /api/colours/*                       # 个人收藏颜色优先级与路线权重系数
├── /api/planner-route/*                 # 个人巡摊路线读写（需匹配 X-Route-Owner 头）
├── /api/import/*                        # Circle.ms 收藏导入 & /twitter 关注导入
├── /api/social/pixiv/*                  # Pixiv 批量缓存、实时预览、本地图片读取
├── /api/social/twitter/*                # Twitter 批量缓存、实时预览、品书（/shinagaki/*）
├── /api/genres/*                        # Genre 类别译名查询与触发翻译
├── /api/booth-translations/*            # 社团 Tags / Circle Appeal 按需翻译
├── /api/genre-icons/*                   # Genre 代表头图查询、刷新与管理员手动指定
├── /api/map/*                           # OSM XML、Esri 卫星瓦片代理、final.json、hall-transforms.json
├── /api/preview/*                       # OCR 识别中间产物与重新生成触发（仅 PDF 底图公开）
├── /api/crawler/*                       # Circle.ms 远程登录、爬虫控制、建库迁移、地图整理
└── /* (非 /api 路径)                     # 生产环境下返回 client/dist/index.html（SPA 路由）
```

---

## 2. 用户角度：账号注册、登录与权限

### 2.1 用户能做什么

- **注册**（`/login` 页切换注册模式）：输入用户名（3–32 位字母、数字或下划线，大小写不敏感，存库统一转小写）和密码（8–128 位字符）。新注册账号默认等级 **0（新用户）**。
- **登录 / 退出**：登录成功后，浏览器自动保存会话 Cookie，有效期 **7 天**；顶部导航栏会显示当前用户名（管理员会附带 `（管理员）` 标识）并解锁对应菜单。
- **权限调整**：管理员可以在 Dashboard 中调整其他用户的等级，也可以由运维执行 CLI 命令授权管理员：
  ```bash
  # 本地开发
  npm run auth:admin -w server -- alice grant
  # Docker 容器内
  node deploy/entrypoint.mjs admin alice grant
  ```

### 2.2 前端路由守卫（`client/src/App.tsx` & `AdminRoute.tsx`）

| 页面路径 | 路由守卫规则 | 未满足条件时的表现 |
| :--- | :--- | :--- |
| `/`, `/map`, `/login` | 无守卫（公开访问） | 正常渲染；涉及个人数据的面板提示登录 |
| `/import` | `<AdminRoute adminOnly={false} />` | 未登录时拦截，提示先登录 |
| `/preview`, `/crawler`, `/dashboard` | `<AdminRoute />`（默认 `adminOnly={true}`） | 未登录或非管理员时禁止进入 |

> ⚠️ 前端路由守卫只是体验层隐藏；**真正的权限校验全部在后端中间件完成**，即使直接用 `curl` 调接口也会被拦截返回 `401` 或 `403`。

### 2.3 管理员操作日志

管理员可在 Dashboard 查看日志，也可在其他页面通过右下角 Log 按钮展开或收回日志窗口，开启或关闭记录，并实时查看和翻阅较早记录。日志包含时间、用户名（未登录时显示访客）与操作概括；涉及 Pixiv 或 Twitter 的动作结束后，按平台汇总上游调用的用途和次数。日志不记录密码、Cookie、API Key 或收藏备注内容。

“清空显示”只隐藏当前浏览器标签页中此前的日志，新日志仍会继续显示；切换页面或刷新后，隐藏位置在该标签页会话内保留。后端日志文件不会被删除或清空。

开关状态和文本日志分别保存在 `CRAWLER_STATE_DIR/activity/settings.json` 和 `CRAWLER_STATE_DIR/activity/activity.log`；默认根目录为 `.local/crawler`。开关状态在重启后保留，日志不会自动清理，也会输出到服务端终端。日志包含用户活动信息，应限制文件和备份的访问权限，并留意磁盘占用。Docker 部署时，这些文件位于挂载的状态目录中。

### 2.4 Twitter 账户、调用额度和注册限制

| 身份 | 近期 Twitter API 调用上限 | 恢复 |
| :--- | :--- | :--- |
| 访客（按 IP） | 5 次 | 每 30 分钟恢复 1 次 |
| 新用户（等级 0） | 5 次 | 每 10 分钟恢复 1 次 |
| 认证用户（等级 1） | 20 次 | 每 2 分钟恢复 1 次 |
| 管理员（等级 2） | 不限制用户额度 | 仍受 Twitter 账户额度约束 |

每次实际调用 Twitter 的用户资料、媒体、推文搜索或关注列表接口都会扣一次；失败的上游调用也计数。读取已有缓存和从 CDN 下载图片不计入 API 额度。共享的进行中采集任务由最先发起它的请求承担上游调用次数。超限后每恢复一次即可再次调用一次；空闲时不会积攒超出上限的额度。Pixiv 不受这项限制。

管理员 Dashboard 可启用、停用和更换最多三个 Twitter 账户，查看环形用量图及下次恢复倒计时；密钥提交后不会显示或返回。计数和冷却属于槽位，更换密钥不会清零，以免刷新同一账户的登录凭据绕过限流。每个账户近期调用达到 **30** 后锁定，每 2 分钟减少 1 次，必须降到 **19 或更少**才解锁。上游返回 429 时，该账户次数至少设为 **40** 并锁定，系统尝试切换其他可用账户；若由管理员触发，会向该管理员显示红色警告。

例如新用户连续触发 5 次上游调用后，下一次被限制；10 分钟后可再调用 1 次。账户用量 30 锁定后，20 分钟降至 20 仍锁定，再过 2 分钟降至 19 才可使用。

成功注册全站每 30 分钟最多 **5 次**，同一 IP 在 24 小时内只能成功注册一次；这与登录/注册尝试的防暴力破解限制同时生效。多位用户共享一个出口 IP 时会共享该限制。反向代理部署应正确配置 `TRUST_PROXY`，并保证服务只接收可信代理转发；否则 IP 可能全变成代理地址，或被伪造。

> ⚠️ 管理 API 在服务端校验权限，密钥不返回前端。管理页面按需加载，但浏览器下载的前端代码无法保证对非管理员完全不可见；权限安全不依赖隐藏代码。

---

## 3. 背后运作机理

### 3.1 密码存储：`scrypt` 随机盐哈希（`server/src/auth/password.ts`）

明文密码永远不会写入数据库。注册或校验时使用 Node.js 内置 `crypto.scrypt`：

1. 注册时生成 16 字节随机盐（32 位十六进制），算出 64 字节派生密钥（128 位十六进制）。
2. 数据库 `users.password_hash` 中存储的格式为：
   ```text
   scrypt$<32位hex盐>$<128位hex密钥>
   ```
3. 登录校验时，**即使用户名不存在**，代码也会用一段固定的 `dummyHash` 跑完 `verifyPassword`，避免通过“响应耗时差异”被探测哪些用户名已注册（防时序侧信道）。

### 3.2 防暴力破解限流（`credentialsLimit`）

针对 `POST /api/auth/register` 和 `POST /api/auth/login`，服务端内置内存限流器：

- **单 IP 限流**：每 15 分钟最多尝试 **20 次**，超限返回 `HTTP 429` 并带 `Retry-After: 900`。
- **全局并发哈希上限**：同时进行 `scrypt` 计算的请求不超过 **4 个**，防止高并发登录请求把 CPU 打满。
- **内存上限保护**：最多追踪 **10,000 个**活跃 IP 条目。

### 3.3 Session 会话机制（Cookie + 哈希存表）

登录成功后的完整流程（以用户 `alice` 为例）：

```mermaid
sequenceDiagram
    participant B as 浏览器
    participant S as Express (/api/auth/login)
    participant DB as MySQL (users / sessions)

    B->>S: POST { username: "Alice", password: "********" }
    S->>DB: 查询 username = "alice"
    DB-->>S: 返回 user (id="550e8400-...", password_hash="scrypt$...")
    S->>S: scrypt 校验密码通过
    S->>S: 生成 32 字节随机 token (64位hex: "a3f9...c102")
    S->>S: 计算 token_hash = SHA-256(token)
    S->>DB: INSERT INTO sessions (token_hash, user_id, expires_at=+7天)
    S-->>B: Set-Cookie: comike_session=a3f9...c102; HttpOnly; SameSite=Lax; Max-Age=604800
```

**关键安全细节**：
- 浏览器拿到的 Cookie 是**原始随机 Token**；数据库 `sessions` 表存的是它的 **SHA-256 哈希**。就算数据库只读泄露，攻击者也无法直接拿表里的哈希伪造 Cookie。
- Cookie 标记了 `HttpOnly`（前端 JS 无法读取，防 XSS 窃取）和 `SameSite=Lax`（防基础 CSRF），生产环境还会加上 `Secure`（仅 HTTPS 传输）。
- 再次登录时如果请求里已有旧 Cookie，会先删除旧 Session 再签发新 Session。

### 3.4 接口鉴权与同源检查（`sameOrigin`）

后端在 `server/src/app.ts` 中对所有路由按“读写分离 + 角色分级”装配中间件：

| 保护层 | 中间件 | 典型覆盖接口 | 校验失败返回 |
| :--- | :--- | :--- | :--- |
| 公开只读 | 放行 `GET`/`HEAD` | `/api/booths`（列表/详情/图片）、`/api/map/*`（底图）、`/api/preview/page-XXX-pdf.png` | — |
| 需登录 | `auth.requireUser` | `/api/import/*`、`/api/colours/*`、`/api/planner-route/*`、`/api/booth-translations/*`、`/api/booths/twitter-completion/*`、`PATCH /api/booths/:id/favorite` | `401 请先登录` |
| 需管理员 | `auth.requireAdmin` | `/api/crawler/*`、`/api/preview/*`（除 PDF 底图）、`PUT /api/map/hall-transforms.json`、`PUT /api/genre-icons/:boothId`、`GET /api/booths/statistics`、`PATCH /api/booths/:id/link` | `403 仅管理员可访问` |
| 同源写保护 | `sameOrigin(hallEditorOrigin)` | 几乎所有非 `GET`/`HEAD` 的变更请求 | `403 不允许跨站请求` |

**`sameOrigin` 检查规则**：
1. 如果请求头 `Sec-Fetch-Site: cross-site`，直接拒绝（`403`）。
2. 如果存在 `Origin` 请求头，且既不等于当前服务 `${protocol}://${host}`，也不等于配置项 `HALL_EDITOR_ORIGIN`，直接拒绝（`403`）。

---

## 4. 举个完整例子：一次“修改收藏颜色”的请求链路

假设用户 `alice`（`id = "550e8400-..."`，`internal_id = 7`）在首页把社团 `90001`（青空工房）的收藏颜色改成红色 `#FF3B30`：

1. **浏览器发起请求**：
   ```http
   PATCH /api/booths/90001/favorite
   Origin: https://cm.suzutsuki.com
   Cookie: comike_session=a3f9...c102
   Content-Type: application/json

   { "colour": "#FF3B30" }
   ```
2. **第一关 `auth.requireUser`**：提取 Cookie → 计算 SHA-256 → 查 `sessions` 表确认未过期 → 关联 `users` 拿到 `alice`（`internal_id = 7`）并暂存到请求的 `WeakMap` 中。
3. **第二关 `sameOrigin`**：校验 `Origin` 匹配当前站点且不是 `cross-site`，放行。
4. **第三关参数校验（`boothRouter`）**：验证 `90001` 是纯数字 ID、`colour` 符合 `/^#[\dA-F]{6}$/`。
5. **落库返回**：更新或插入 `user_favorites (user_id=7, booth_id='90001', colour='#FF3B30', memo='')`，响应头附带 `Cache-Control: private, no-store` 和 `Vary: Cookie`，防止中间代理缓存个人数据。
