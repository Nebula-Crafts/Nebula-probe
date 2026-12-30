<div align="center">
  <img src="frontend/public/logo.svg" alt="Nebula-probe" width="76" height="76" />
  <h1>Nebula-probe</h1>
  <p><strong>独立自托管 · 高精度 1s 实时主机监控 · 亚毫秒网站探测 · 开放端口审计 · 3D Web 攻击态势平台</strong></p>
  <p>
    <img src="https://img.shields.io/badge/Node.js-22%2B%20%2F%2026-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js" />
    <img src="https://img.shields.io/badge/Go-1.24%20Agent-00ADD8?style=flat-square&logo=go&logoColor=white" alt="Go 1.24" />
    <img src="https://img.shields.io/badge/React-18%20%2B%20Tailwind%20v4-38BDF8?style=flat-square&logo=react&logoColor=white" alt="React 18" />
    <img src="https://img.shields.io/badge/SQLite-WAL%20Zero--Dep-0F172A?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite WAL" />
    <img src="https://img.shields.io/badge/License-MIT-10B981?style=flat-square" alt="MIT License" />
  </p>
</div>

---

## 界面预览

### 全局概览（暗色 / 浅色双主题 · 平滑矢量实线国界 3D 地球）

| 暗色主题（1440×900） | 浅色主题（紧凑吸顶布局） |
| :---: | :---: |
| ![全局概览 暗色](docs/screenshots/dashboard-dark.png) | ![全局概览 浅色](docs/screenshots/dashboard-light.png) |

### 3D Web 攻击态势大屏 & 动态检测策略中心

| 3/4 3D 攻击飞线大屏 + 1/4 实时日志与分布 | CC 频控阈值、IP 白名单与自定义正则规则 |
| :---: | :---: |
| ![3D Web 攻击态势大屏](docs/screenshots/security-3d-map.png) | ![Web 攻击检测策略中心](docs/screenshots/security-policy.png) |

### 主机探针卡片（SVG 国旗 + 硬件配置 + 流量健康）& 开放端口审计

| 主机探针管理（分组 / 排序 / 流量健康预警） | 主机详情（1s 实时 & 24h 历史 / 多盘多网卡 / 外网端口探测） |
| :---: | :---: |
| ![主机探针管理](docs/screenshots/agents-dark.png) | ![主机详情与端口审计](docs/screenshots/agent-detail.png) |

### 告警通知中心 · 隐私脱敏公开状态页 · 移动端抽屉导航

| 告警通知中心（全局规则 / 覆写 / 模板 / 历史） | 公开状态页（零 IP 脱敏 / 三环形仪 / 硬盘与流量） | 移动端侧边抽屉导航 |
| :---: | :---: | :---: |
| ![告警通知中心](docs/screenshots/settings-alerts.png) | ![公开状态页](docs/screenshots/public-status.png) | ![移动端抽屉导航](docs/screenshots/mobile-drawer.png) |

---

## 核心功能说明

### 1. 1 秒级实时主机监控与流量健康
- **极速推流**：Go 1.24 轻量探针 `nebula-agent` 默认 1 秒采样，通过持久 WebSocket（断线自动降级 HTTP 重试）实时推流至服务端环形缓冲，前端延迟 `< 100ms`。
- **结构化配置卡片**：离线内联 47 国矢量 SVG 国旗（零外部 CDN、规避 Windows Emoji 退化），独立展示系统环境、硬件配置、运行时长、1s CPU 实时波形及 CPU/内存/磁盘占用。
- **流量健康与生命周期**：自动计算月度累计入站/出站流量与配额健康等级（`<70%` 健康 / `70–89%` 预警 / `≥90%` 告急），支持主机分组、排序、公网 IP 防回环覆盖、自动 GeoIP 解析、续费账单与一键顺延。
- **24 小时历史与硬件明细**：支持 `1s 实时 / 24h 历史` 一键切换，完整展示 CPU 型号、多磁盘分区与多网卡累计吞吐。

### 2. 亚毫秒高并发网站与 API 监控
- **高并发调度引擎**：支持最低 **1 秒**探测间隔、50 并发池、`performance.now()` 亚毫秒级耗时记录与非阻塞二次重试防误报。
- **完整请求定制**：支持自定义 HTTP Method、动态请求头（Headers）、请求体（Body）、预期状态码（精确状态码或 `2`/`3` 状态段）、暂停/启用、自定义排序与 30 天每日可用率统计。

### 3. 3D Web 攻击态势监测与动态规则引擎
- **实时访问日志分析**：探针自动发现或按配置追踪 Nginx / Caddy / Apache（Combined & JSON）访问日志，自动识别 **CC/HTTP 洪泛、SQL 注入、XSS 跨站、路径穿越、敏感路径扫描、恶意扫描器** 6 大类攻击及攻击源 IP。
- **3D 矢量网络态势大屏**：基于 `world-atlas` + `d3-geo` 渲染平滑矢量海岸线、3D 挤压浮雕大陆与国家实线国界线，动态绘制霓虹渐变攻击飞线与受护主机脉冲信标，支持拖拽旋转与触控操作。
- **后台动态策略热同步**：管理员可在后台直接调整 CC 统计窗口/阈值、维护 IP 白名单、启停内置规则或新增自定义正则规则，Go 探针每 60 秒自动拉取热生效（内建 `4096` IP 桶硬上限防洪水内存泄漏）。

### 4. 内外结合主机开放端口检测
- **双维度验证**：探针每 30 秒采集本机 TCP/UDP 监听套接字与关联进程；服务端管理员可一键基于 `node:net` 发起并发外网 TCP 连通性探测（支持附加端口列表）。
- **精准暴露定级**：自动区分 **公网真实暴露**、**防火墙已拦截**、**仅本地监听** 与 **待外网验证**，并对 Redis（6379）、MongoDB（27017）、Docker API（2375）、MySQL（3306）、SSH（22）等高危服务自动标注风险等级。

### 5. 全功能告警通知中心
- **四渠道推送**：原生支持 **Telegram 机器人、飞书群机器人（含签名密钥）、企业微信、Resend 邮件（独立发件人与多收件人）**，支持编辑保留原脱敏密钥、启停切换与一键连通性测试。
- **分级规则与防风暴**：支持网站/主机全局规则，以及单站/单机 `继承全局 / 静默关闭 / 自定义规则` 独立覆写；主机 CPU/内存/磁盘采用分指标独立冷却期 + `5%` 迟滞恢复通知。
- **自定义模板与发送历史**：内置 4 套中文告警模板并支持在线编辑/变量插值与新增自定义模板，完整留存最近 60 条送达/失败记录。

### 6. 公开状态页、加密备份与全终端适配
- **隐私脱敏公开状态页**：支持自定义标题、描述、Logo 与 CSS，展示网站 30 天可用率与节点配置/硬盘/流量健康，后端严格剥离主机名、公网/内网 IP、磁盘设备路径与网卡名。
- **端到端加密备份**：浏览器本地使用 `PBKDF2-SHA256`（60 万次迭代）+ `AES-GCM-256`（`NebulaProbe:1` AAD）加解密 `.nbak` 备份，密码与明文永不经非授权路径泄露。
- **全终端响应**：支持桌面端、平板端与移动端零横向溢出展示，移动端/平板端采用默认关闭的侧边抽屉导航，并全面支持中/英双语与暗/浅色主题切换。

---

## 一键安装与部署指南

> 所有一键脚本均采用**开箱即用设计**，可选高级参数均可跳过，默认自动生成强随机密钥并完成配置。

### 方式一：服务端一键安装（推荐 · Docker Compose）

```bash
curl -fsSL https://raw.githubusercontent.com/Nebula-Crafts/Nebula-probe/main/scripts/install-server.sh | bash -s -- --yes
```

常用参数与运维子命令（全部可选）：

```bash
# 指定安装目录、端口与数据目录
curl -fsSL https://raw.githubusercontent.com/Nebula-Crafts/Nebula-probe/main/scripts/install-server.sh | bash -s -- --dir /opt/nebula-probe --port 3000 --data-dir ./data --yes

# 更新镜像 / 查看实时日志 / 卸载容器（保留 SQLite 数据）
bash /opt/nebula-probe/install-server.sh update
bash /opt/nebula-probe/install-server.sh logs
bash /opt/nebula-probe/install-server.sh uninstall
```

部署完成后访问 `http://<服务器IP>:3000`：
- **默认管理员账号**：`admin`
- **默认初始密码**：`admin123`（请首次登录后在「系统设置 → 用户与安全」立即修改）

### 方式二：Docker Compose 手动启动

```bash
git clone https://github.com/Nebula-Crafts/Nebula-probe.git
cd Nebula-probe
cp .env.example .env   # 可选：自定义 PORT / JWT_SECRET / AGENT_SECRET
docker compose up -d --build
```

### 方式三：主机探针 `nebula-agent` 一键接入

在管理后台进入 **「主机探针 → 接入主机」** 复制带签名令牌的安装命令（仅 `--server` 与 `--token` 必填，其余高级项可全部跳过）：

```bash
curl -fsSL https://raw.githubusercontent.com/Nebula-Crafts/Nebula-probe/main/install-agent.sh | sudo bash -s -- \
  --server "https://probe.example.com" \
  --token "nebula_YOUR_GENERATED_TOKEN"
```

可选参数与常用运维命令：

```bash
# 可选参数：自定义采样秒数、指定 Web 日志路径、配置代理或 GitHub 加速前缀
curl -fsSL https://raw.githubusercontent.com/Nebula-Crafts/Nebula-probe/main/install-agent.sh | sudo bash -s -- \
  --server "https://probe.example.com" \
  --token "nebula_YOUR_GENERATED_TOKEN" \
  --interval 1 \
  --web-logs "/var/log/nginx/access.log,/var/log/caddy/access.log" \
  --proxy "http://127.0.0.1:7890" \
  --github-proxy "https://ghproxy.net/"

# 查看运行状态 / 更新二进制 / 卸载服务
curl -fsSL https://raw.githubusercontent.com/Nebula-Crafts/Nebula-probe/main/install-agent.sh | sudo bash -s -- status
curl -fsSL https://raw.githubusercontent.com/Nebula-Crafts/Nebula-probe/main/install-agent.sh | sudo bash -s -- update
curl -fsSL https://raw.githubusercontent.com/Nebula-Crafts/Nebula-probe/main/install-agent.sh | sudo bash -s -- uninstall
```

> **提示**：如未指定 `--web-logs`，探针将自动扫描 `/var/log/nginx/access.log`、`/var/log/caddy/access.log`、`/var/log/apache2/access.log` 与 `/var/log/httpd/access_log`。

---

## 本地开发与自动化质量门禁

环境要求：**Node.js 22+（推荐 26+，原生内置 `node:sqlite`）**、`pnpm 10+`；编译探针需 **Go 1.24+**。

```bash
# 1. 安装依赖
pnpm install

# 2. 启动全栈构建与生产服务
pnpm run build
pnpm start

# 3. 运行全套自动化质量门禁（TypeScript 严格校验 + ESLint 零警告 + 34 项 Vitest 功能/安全/压测/REG-001..024 回归测试 + 生产构建）
pnpm run qa

# 4. 可选：启动本地模拟探针（无需 Linux 环境即可体验 1s 实时推流、端口检测与攻击飞线）
NEBULA_SERVER="http://127.0.0.1:3000" NEBULA_TOKEN="<从面板生成的Token>" NEBULA_NODE_NAME="shanghai-edge-01" pnpm exec tsx scripts/sim-agent.ts
```

---

## 架构概览

```text
Nebula-probe/
├── frontend/          # React 18 + TypeScript 5.8 + Vite 6 + TailwindCSS v4 + d3-geo 3D 矢量地球
├── backend/           # Node.js + Hono + WebSocket + node:sqlite (WAL) + Zod 强类型路由与调度器
├── shared/            # 前后端共享领域契约、格式化、流量健康计算、国家地理与攻击规则
├── agent/             # Go 1.24 + Cobra + gopsutil 1s 探针（实时推流 / 端口采集 / Web 日志分析）
├── scripts/           # 服务端一键安装脚本、自动化 QA 门禁与本地模拟探针
├── docs/              # 项目复盘文档与 README 插图
└── install-agent.sh   # 探针一键安装与 systemd 托管脚本
```

---

## 许可证与致谢

本项目基于 [MarSeventh/LunaProbe](https://github.com/MarSeventh/LunaProbe) 进行底层重构与二次开发，沿用 [MIT 许可证](./LICENSE) 并保留原始版权声明。
