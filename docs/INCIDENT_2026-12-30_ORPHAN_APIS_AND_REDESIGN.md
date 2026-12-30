# 工程事件复盘与全功能重构记录（2026-12-30）

## 1. 事件摘要（Incident Summary）

- **发生日期**：2026-12-30
- **触发经过**：用户在 `/settings` 检查告警配置时追问「当前对于警告是否有后台可配置规则的功能」，随后排查发现后端虽已编写大量规则、配置与管理 API，但前端仅接通基础增删，且未在交付时主动披露这些孤儿接口与端到端断点。
- **用户要求**：不做最小化补丁，而是对全部 14 项缺失/未闭环能力从底层契约、后端服务、Go 探针到前端界面进行**系统性重新设计与端到端验收**，并将完整事件与防复发制度永久记录。

---

## 2. 根因分析（Root Cause Analysis）

1. **后端先行、前端精简造成的「孤儿能力」**：v2 架构重写期间，为保证后端 API 与数据库模型完整，一次性实现了告警规则引擎、主机分组/续费/月流量、网站高级请求头/排序、用户编辑、状态页品牌化等接口；但前端首版交付只接通了主路径增删查，导致 5 大模块存在大量「后端有接口、前端无入口」的孤儿功能。
2. **交付验收缺少「API ↔ UI 闭环清单」与主动披露**：此前的自动化门禁覆盖了类型检查、安全防泄露、压测和视觉回归，但未强制核对“每个已暴露的后端配置端点是否已在前端闭环”，也未在交付总结中主动披露未接线项。
3. **跨端契约未闭环**：Web 攻击规则与 CC 阈值仅静态写死在 Node/Go 两端，无数据库持久化与探针同步机制；Go 探针 `Analyzer.hits` 未同步 Node 侧 `REG-005` 的 4096 上限防护；本地/反代 WebSocket 回环 IP 会覆盖主机已注册的公网 IP。

---

## 3. 全量 14 项问题与系统性重构落地清单

| 分类 | # | 原缺陷 | 重构设计与落地实现 | 永久回归锁 |
|---|---|---|---|---|
| **P0 告警中心** | 1 | 告警规则、单机/单站覆写、渠道编辑/测试、模板、历史全无 UI；Resend 收发邮箱混用；更新渠道会破坏脱敏密钥 | • 后端 [notifications.ts](../backend/src/routes/notifications.ts)：新增 `POST /channels/:id/test`、`GET /rules/:scope/:targetId`、`PUT/DELETE /templates/:id`，修复 `PUT /channels/:id` 保留脱敏原密钥。<br>• 前端新建 [NotificationCenter.tsx](../frontend/src/components/NotificationCenter.tsx)（全局规则 / 通知渠道 / 通知模板 / 发送历史 4 标签页，Resend 独立发件人与多收件人）与 [AlertOverrideModal.tsx](../frontend/src/components/AlertOverrideModal.tsx)（单站/单机 `inherit`/`off`/`custom` 覆写）。 | `REG-017`, `REG-020` |
| **P0 主机管理** | 2 | 主机改名、分组排序、备注、Geo 地理、续费账单与月流量配额无前端界面 | • 前端新建 [AgentEditModal.tsx](../frontend/src/components/AgentEditModal.tsx)（覆盖全部字段 + 47 国 SVG 国旗实时预览 + 一键顺延续费周期）；[Agents.tsx](../frontend/src/pages/Agents.tsx) 支持分组筛选条与上下排序持久化；[HostProbeCard.tsx](../frontend/src/components/HostProbeCard.tsx) 展示分组与续费倒计时徽章。 | `REG-020` |
| **P0 网站监控** | 3 | 缺失自定义 Headers、Body、备注、暂停开关、排序及 30 天可用率图 | • 重构 [Monitors.tsx](../frontend/src/pages/Monitors.tsx)：动态 Key-Value Headers 编辑器、非 GET/HEAD 自动展示 Body 框、备注、启停开关、列表上下排序、单站独立告警规则入口与右侧 30 天 `daily` 可用率热力柱。 | `REG-020` |
| **P0 公开状态页** | 4 | `logoUrl` 与 `customCss` 既不可配也未生效 | • [Settings.tsx](../frontend/src/pages/Settings.tsx) 新增 `logoUrl` 与 `customCss` 配置；[PublicStatus.tsx](../frontend/src/pages/PublicStatus.tsx) 接入自定义 Logo（安全协议校验）与样式注入。 | `REG-020` |
| **P0 用户管理** | 5 | 创建用户死锁 `user` 角色无邮箱框；列表无法编辑/改角色/重置密码 | • [Settings.tsx](../frontend/src/pages/Settings.tsx) 重构用户管理区：支持创建时选角色与邮箱，新增「编辑用户」弹窗（改名、邮箱、角色、可选重置密码）。 | `REG-020` |
| **P1 安全规则引擎** | 6 | 攻击正则与 CC 阈值硬编码且无法下发探针 | • SQLite 新增 `security_rules` 表（自动初始化 5 条内置规则并纳入加密备份）；[security.ts](../backend/src/routes/security.ts) 新增 `/policy` 与 `/rules` 完整 CRUD（含正则合法性校验与内置规则防误删）；[agentIngest.ts](../backend/src/routes/agentIngest.ts) 服务端执行白名单过滤，注册响应与 `GET /api/agent/policy` 下发动态策略；Go 探针 [logwatcher.go](../agent/pkg/security/logwatcher.go) 与 [root.go](../agent/cmd/root.go) 每 60 秒热同步生效；前端新增 [SecurityPolicyModal.tsx](../frontend/src/components/SecurityPolicyModal.tsx)。 | `REG-018` |
| **P1 攻击态势筛选** | 7 | 固定 24h，无主机筛选与批量清理 | • [Security.tsx](../frontend/src/pages/Security.tsx) 接入 `1h/24h/7d/30d` 时间窗、`全部主机` 筛选、策略中心入口及带二次确认的 `DELETE /api/security/events` 批量清空。 | `REG-018`, `REG-020` |
| **P1 公网 IP 与 GeoIP** | 8 | 回环 IP 覆盖公网 IP；新主机缺少自动 GeoIP 解析 | • [geo.ts (shared)](../shared/geo.ts) 新增 `isPrivateOrLoopbackIp()`，[telemetryHub.ts](../backend/src/services/telemetryHub.ts) 禁止内网/回环地址覆盖已有公网 IP；新增非阻塞带缓存的 [geo.ts (backend)](../backend/src/services/geo.ts) 在新主机公网注册时自动补全国家/城市/经纬度；Go 探针新增 `--public-ip`/`--country`/`--city` 可选参数。 | `REG-019` |
| **P1 主机详情页** | 9 | 无 24h 历史趋势、多磁盘分区与多网卡明细 | • 重构 [AgentDetail.tsx](../frontend/src/pages/AgentDetail.tsx)：新增 `1s 实时 / 24h 历史` 切换、CPU 型号与多磁盘分区 `MetricBar` 明细、多网卡实时与累计流量表，页头集成编辑与独立告警入口。 | `REG-020` |
| **P2 Go 探针内存防护** | 10 | Go `Analyzer.hits` map 无条目上限 | • [logwatcher.go](../agent/pkg/security/logwatcher.go) 同步引入 `maxTrackedIPs = 4096` 过期清理与容量硬上限，抵御海量伪造 IP 洪水。 | `REG-018` |
| **P2 分指标冷却与恢复** | 11 | 资源告警粗粒度 5 分钟冷却且无恢复通知 | • [telemetryHub.ts](../backend/src/services/telemetryHub.ts) 改为 `${agentId}:cpu/memory/disk` 独立状态机 + 可配置 `cooldownSec` + `5%` 迟滞恢复通知。 | `REG-017` |
| **P2 删除二次确认** | 12 | 所有删除按钮无二次确认 | • [ui.tsx](../frontend/src/components/ui.tsx) 新增统一动画 `ConfirmDialog` 与 `Switch`，全面覆盖删除主机、监控、通知渠道、用户及清空安全日志。 | `REG-020` |
| **P2 端口探测 RBAC** | 13 | 普通用户看到管理员专属按钮点出 403 | • [AgentDetail.tsx](../frontend/src/pages/AgentDetail.tsx) 按 `user?.role === "admin"` 显式区分显示，普通用户展示清晰权限提示徽章。 | `REG-020` |
| **P2 遗留清理** | 14 | 存在 2 个重构前未使用文件 | • 删除 `shared/countries.json` 与 `frontend/public/licenses/flag-icons.txt`，并在 `REG-021` 永久锁死。 | `REG-021` |

---

## 4. 制度化防复发措施（Permanent Structural Prevention）

1. **写入项目强约束规范 [AGENTS.md](../AGENTS.md)**（核心工程准则第 4 条）：
   - 任何后端接口、数据库配置字段或策略能力，严禁只写后端不接前端，交付前必须形成「后端 ↔ 前端 ↔ 探针 ↔ 回归与实机截图」完整闭环；
   - 若存在未接线项或降级回退，必须在交付说明中第一时间主动披露；
   - 所有破坏性删除必须接入 `ConfirmDialog`，管理员接口前端必须按角色显式约束。
2. **新增 5 项永久自动化回归门禁（`REG-017`–`REG-021`）**：固化于 [regression.test.ts](../backend/tests/regression.test.ts)，纳入 `pnpm run qa` 与 GitHub Actions CI 每次提交必跑。

---

## 5. 验收结论

- **自动化门禁（`pnpm run qa`）**：TypeScript 严格模式 0 错误、ESLint 0 警告、Vitest **31/31 全绿**（含 `REG-001`–`REG-021`、安全泄露与 2,500 帧压测）、前后端生产构建成功。
- **实机浏览器点击验收**：在 `http://127.0.0.1:3457`（`1440×900`）完整验证告警规则保存、通知模板、用户管理、主机公网 IP 保留（`203.0.113.10` / `198.51.100.28`）、主机全量编辑、主机 24h 历史与硬件明细、安全检测策略中心、网站监控自定义请求头，**0 控制台错误、0 失败请求**。
