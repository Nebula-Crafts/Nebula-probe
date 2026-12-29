# Nebula-probe

自托管、高精度、轻量化全栈监控与安全态势平台（Node/Hono + SQLite WAL + Docker + Go 1.24 Agent）。

## 核心特性

- **1 秒级实时主机监控**：`nebula-agent` 默认 1 秒采样并通过持久 WebSocket 推流至服务端环形缓冲与前端实时曲线（延迟 <100ms）。
- **高并发秒级网站/API 探测**：支持最低 1 秒检测间隔、50 并发探测池、亚毫秒级（`performance.now()`）耗时记录与非阻塞重试状态机。
- **Web 访问日志攻击态势**：实时解析 Nginx / Caddy / Apache 访问日志，自动识别 **CC 洪泛、SQL 注入、XSS、路径穿越、敏感路径扫描、恶意扫描器** 与攻击源 IP。
- **内外结合主机端口开放检测**：Agent 采集本机 TCP/UDP 监听端口与进程，服务端基于 `node:net` 主动验证公网可达性，精准区分公网真实暴露、防火墙拦截与仅本地监听。
- **4 渠道告警通知 + 公开状态页 + 浏览器端 AES-GCM-256 加密备份**。

## 一键部署（所有配置项均可跳过）

### 服务端一键部署（Docker）

```bash
curl -fsSL https://raw.githubusercontent.com/Nebula-Crafts/Nebula-probe/main/scripts/install-server.sh | bash -s -- --yes
```

或本地开发运行：

```bash
pnpm install
pnpm run build
pnpm start
```

首次访问打开 `http://127.0.0.1:3000`，默认管理员账号 `admin`，密码 `admin123`。

### 主机探针一键接入

在面板「主机探针 → 接入主机」复制含令牌的命令即可（高级配置全部自动跳过）：

```bash
curl -fsSL https://raw.githubusercontent.com/Nebula-Crafts/Nebula-probe/main/install-agent.sh | sudo bash -s -- --server "http://YOUR_SERVER:3000" --token "YOUR_TOKEN"
```

## 许可证与致谢

本项目基于 [MarSeventh/LunaProbe](https://github.com/MarSeventh/LunaProbe) 进行深度重构开发，沿用 [MIT 许可证](./LICENSE) 并保留原始版权声明。
