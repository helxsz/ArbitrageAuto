# 需要实现的模块清单（对齐 v3.4 + 事件总线 v1.1 + 已确认技术栈）

> 按实现优先级与依赖关系整理。每个模块标明：**职责**、**边界**、**关键条件/约束**。

---

## 一、核心领域层（最先定稿）

| 模块 | 职责 | 边界 | 关键条件 |
|------|------|------|----------|
| **domain / entities** | 定义 `ArbitrageIntent`、`RiskVerdict`、`Order`、`Fill`、`PositionGroup`、`Venue`、`Leg` 等 | 纯类型 + 值对象，无副作用 | 两腿严格 `EQUAL_QTY`；价格/数量用字符串或 decimal |
| **domain / state-machines** | 订单状态机、组合状态机、场所状态机 | 只提供合法迁移表 + 迁移函数 | 非法迁移直接抛错；与 outbox 同事务 |
| **domain / formulas** | §13.2 净收益、盈亏平衡 In、回本小时、悲观模式计算 | 纯函数 | 必须区分 `roundtrip_cost_now` 与 `expected_exit_spread`；Out ≤ −In 性质测试 |

---

## 二、数据与基础设施

| 模块 | 职责 | 边界 | 关键条件 |
|------|------|------|----------|
| **db (Drizzle)** | 表结构、迁移、查询、outbox | 只负责持久化 | 订单必须先写库再提交；事件表只追加 |
| **redis** | Streams 发布/消费、分布式锁、热缓存 | 不做业务决策 | key 只管顺序；去重用 `msg_id` + 业务唯一键；按 key 哈希分区 |
| **collector** | 行情、费率、公告、录制 | 只生产 `md.*` 事件 | 带 `venue_ts` + `local_ts`；静默断流/序列断裂 → 场所 DEGRADED |
| **recorder / replay** | 原始报文落盘 + 确定性回放 | 回放走与实盘相同代码路径 | 支持注入延迟、部分成交、丢回包 |

---

## 三、适配器层（L4）

| 模块 | 职责 | 边界 | 关键条件 |
|------|------|------|----------|
| **adapters / hyperliquid** | 官方 SDK 封装：规格、盘口、费率、持仓、下单、撤单、按 client_order_id 查单 | 不持有私钥；签名请求转给 Signer | 错误码归一（可重试 / 不可重试 / **结果未知** / 需人工） |
| **adapters / binance** | 同上（USDT-M） | 同上 | 子账户、禁提币、IP 白名单；限频共享 |
| **VenueAdapter 接口** | 统一方法：`getSpecs`、`getBook`、`getFunding`、`place`、`cancel`、`queryByClientId`、`getPositions` | 所有适配器必须实现 | 超时返回「未知」而非「失败」 |

---

## 四、选品与策略（L3）

| 模块 | 职责 | 边界 | 关键条件 |
|------|------|------|----------|
| **scanner** | 扫描 BTC/ETH 费率差，输出 Opportunity（含 cause、expected_exit_spread、回本小时） | 只读，不发 Intent | 硬过滤：深度、持仓上限、场所 ACTIVE、资产同一性 |
| **strategy / funding-rate** | 根据 Opportunity 计算并产出 `ArbitrageIntent` | 纯计算，不碰网络/密钥 | 净小时费率 ≤ 0 或计划持仓 < 回本时间 → 不产出 |
| **strategy-runtime** | 加载策略、订阅事件、提交 Intent | 只注入「事件订阅 + 意图提交」 | 生命周期 LOADED → RUNNING → PAUSED → STOPPED |

---

## 五、风控（L2 核心）

| 模块 | 职责 | 边界 | 关键条件 |
|------|------|------|----------|
| **risk / rules** | 可插拔规则：限额、集中度、保证金、冷却、费率尖峰、场所状态、§13.3 清单 | 每条规则返回 PASS / REJECT(code, until, detail) | 开仓规则不得阻止减仓 |
| **risk / engine** | 执行全部规则 → 原子敞口预占 → 生成带签名的 `RiskVerdict` | 在 Intent → Order 之间强闸门 | 预占失败或任一规则拒绝 → 不产出 verdict |
| **risk / killswitch & venue** | 维护全局 Kill Switch 与场所状态机，发布 `risk.killswitch.state`、`risk.venue.state` | 熔断持久化，重启不自动解除 | 读不到状态按 `ONLY_CLOSE` 启动 |

---

## 六、OMS 与执行

| 模块 | 职责 | 边界 | 关键条件 |
|------|------|------|----------|
| **oms / orchestrator** | 接收已批准 Intent，为每个组合创建 Executor，重启时按库重建 | 不直接下单 | 影子模式下只写 `strategy.shadow.record`，不创建真实订单 |
| **oms / executor** | 持有单个组合状态机：`start / onFill / onTimeout / unwind / recover` | 一组合一实例 | 单腿超时按 `leg_timeout_action` 处理；部分成交按实际量配平 |
| **order-tracker** | 跟踪在途 / 缓存 / 丢失订单 | 「查不到」→ `UNKNOWN`，禁止自动补单 | client_order_id 由 intent_id + 腿序号 + 尝试序号派生 |
| **execution-gateway** | 路由、限频、指数退避、状态对齐 | 不做决策；结果未知不自动重试 | 下单命令走进程内，不经总线 |

---

## 七、签名与安全（L5）

| 模块 | 职责 | 边界 | 关键条件 |
|------|------|------|----------|
| **signer** | 独立进程；解析 payload + 校验 verdict + reduce-only + 限额后签名 | 业务进程永不碰私钥明文 | 开仓需有效 verdict；撤单/reduce-only 按主机身份自动解封；全部写审计 |
| **signer / audit** | 只追加签名与拒绝记录 | 先写自己的持久存储再发 `signer.audit.record` | 每日与订单核对 |

---

## 八、账户、对账、支撑

| 模块 | 职责 | 边界 | 关键条件 |
|------|------|------|----------|
| **account** | 聚合余额/持仓/保证金，维护 Inventory，订阅强平与 ADL | 以交易所返回为准 | 发布 `acct.*.event`；外部减仓直接触发组合 UNWINDING |
| **reconciler** | 周期比对本地 / 交易所 / 事件重放 | 不一致即告警并冻结相关策略 | 修正以追加事件记录 |
| **pnl** | 按 intent_id 归因：价格盈亏、资金费、手续费、滑点 | 与交易所账单核对 | 首期可简化 |
| **notifier** | 分级告警、去重、远程指令 | 紧急级不丢、不冷却 | 指令需确认令牌 |
| **treasury** | 生成划转建议 | 首期由人执行 | 在途资金不计入可用保证金 |
| **watchdog** | 异机心跳监控 + 应急减仓预案 | **必须物理/容器隔离** | 主系统心跳丢失时告警并按预案减仓 |

---

## 九、前端与入口

| 模块 | 职责 | 边界 | 关键条件 |
|------|------|------|----------|
| **apps/api (Hono)** | 查询 API、人工确认入口、影子/实盘开关、SSE | 不直接持有密钥 | 默认影子模式；实盘切换需显式令牌 |
| **apps/web (Next.js)** | 机会列表、持仓与净 Delta、风控指标、人工确认开仓 | 只读 + 确认动作 | 第一阶段只做 Web |

---

## 十、实现顺序建议（严格依赖）

1. **domain**（实体 + 状态机 + 公式）  
2. **db** schema + outbox  
3. **adapters**（只读：规格/费率/盘口/持仓）  
4. **collector + scanner**  
5. **risk**（规则 + 预占 + verdict）  
6. **oms**（orchestrator + executor + order-tracker）+ 模拟场所跑通 §14.1 验收用例  
7. **signer** 骨架（独立进程）  
8. **影子端到端**（Intent → Risk → shadow.record）  
9. **account + reconciler + notifier**  
10. **apps/api + apps/web 第一阶段看板**

---

## 全局硬约束（所有模块必须遵守）

- 默认 **shadow** 模式，真实盘口不发单  
- 任何 `UNKNOWN` 状态只允许查询与减仓  
- 下单与签名**不经总线**  
- 关键事实先落库再经 outbox 发布  
- Signer 与 Watchdog 必须独立部署  

---

*文档版本：2027-01-02，与架构 v3.4、事件总线 Topic v1.1 保持一致。*
