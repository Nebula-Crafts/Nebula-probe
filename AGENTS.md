# Nebula-probe 项目开发规范

## 架构概览

Nebula-probe 是一个独立自托管的高精度网站监控、主机监控、端口开放检测与 Web 访问日志攻击态势平台：
- **Frontend**: React 18 + TypeScript 5.8 + Vite 6 + TailwindCSS v4
- **Backend**: Node.js (22+/26) + Hono + WebSocket + `node:sqlite` (WAL) + Zod
- **Shared**: 前后端共享领域 Schema、安全规则、格式化与校验契约
- **Agent**: Go 1.24 + Cobra + gopsutil（1s 高频采集、Web 日志实时攻击分析、本机端口扫描）
- **部署**: 单容器 Docker / `docker-compose` / 一键脚本

## 核心工程准则

1. **代码是写给人看的，只是机器恰好可以运行而已。**
2. **规则和边界必须写进代码结构，而不是依赖注释约束**：
   - 鉴权边界由独立挂载的子路由树与中间件组合强制执行（`/api/public/*`、`/api/auth/*`、`/api/agent/*`、受保护 `/api/*`、`requireAdmin`），禁止路径后缀白名单。
   - 领域不变量、枚举状态、输入范围全部通过 Zod Schema、TypeScript 判别联合类型与 SQLite `CHECK` / 外键约束结构化表达。
   - 所有服务依赖（`db`, `hub`, `config`）通过 Hono Context 显式注入，禁止模块级可变数据库单例。
3. **每次修改必须确保类型检查、构建、Lint 与自动化测试全部通过。**
