# 永续 DEX 套利系统 · 事件总线 Topic 清单

> 版本：v1.1 ｜ 日期：2027-01-01 ｜ 上游文档：《永续DEX套利系统架构设计.md》v3.2（本文件展开其 §2.3，topic 名以本文件为准）

## 零、v1.0 评审结论

域划分、统一信封、按实体选 key、影子模式复用链路，这些都合理，予以保留。需修改的问题如下。

### 必须改

| # | v1.0 问题 | 后果 | v1.1 改法 |
| --- | --- | --- | --- |
| 1 | “去重键见 `key` 列”，而 key 又是顺序键 | 按 key 去重会丢掉同一订单的后续状态 | 分开：`key` 只管顺序，去重用 `msg_id` 与业务唯一键 |
| 2 | 命令走可持久、可重放的流，且 at-least-once | 重启或重放时旧订单、旧划转被再次执行 | 下单与签名走进程内调用或 RPC；保留的命令带 `valid_until`、`epoch`，重放通道禁止投递命令 |
| 3 | 两种总线“接口契约不变”即可保序 | Redis Streams 消费组和 JetStream 多消费者都可能打乱同 key 顺序 | 按 key 哈希分区，每分区单一活跃消费者 |
| 4 | 总线重放作为事件溯源与对账基础 | 与“Postgres 为内部真相源”冲突；写库与发布之间崩溃会丢事件 | 事务性发件箱（outbox）：先落库，再发布 |
| 5 | 订单缺 `UNKNOWN`，组合缺 `ABORTED`、`CLOSED` | 超时单被当作失败 | 按架构 §3.3 补齐 |
| 6 | 没有强平、ADL 事件 | 一腿被动减掉，系统不知道 | 新增 `acct.liquidation.event` |
| 7 | 签名请求不带 verdict | Signer 无法独立校验 | 请求带 verdict，key 改为 `client_order_id` |
| 8 | 资金计划等待 `risk.verdict`，但其 key 是 `intent_id` | 划转审批对不上 | 新增 `risk.transfer.verdict` |
| 9 | 影子开关放在策略运行时“风控判定后” | 策略运行时并不经手判定结果，开关无法落在那里 | 开关放 OMS，网关与 Signer 再各设一道拒绝 |

### 建议改

| 项 | 说明 |
| --- | --- |
| 场所状态 | 原为 3 态且由账户服务发布；改为架构 §2.5 的 6 态，由风控发布 `risk.venue.state` |
| 心跳 | 10s 无法支撑 3s 行情延迟阈值；行情陋旧按数据时间判断，心跳改 1–2s |
| `exec.fills` | v1.0 引用但未定义；成交只保留 `acct.fills.event` 一个真相 |
| 订单簿增量 | 序列号连续性在 collector 内处理；总线只发前 N 档，原始增量交给 recorder |
| 熔断广播 | 去掉确认令牌哈希，订阅者不需要它 |
| 命名 | 原动词后缀约定与多数 topic 不符，见 §1.1 |
| 缺失 topic | 资金费实收、选品机会、远程指令、死信、配置变更 |

## 一、总则

### 1.1 命名

- `<域>.<对象>[.<类型>]`，全小写，最多三级。
- 域：`md` `acct` `strategy` `risk` `exec` `signer` `treasury` `ops`。
- 类型后缀：`update`（增量）、`snapshot`（全量）、`event`（离散事实）、`state`（状态机或最新值）、`cmd`（命令）、`verdict`（裁决）、`report` / `record`（结果与记录）。

### 1.2 三类消息

| 类别 | 用途 | 传输 | 丢失与重复 | 保留 |
| --- | --- | --- | --- | --- |
| **K 关键事实** | 订单、成交、组合状态、风控裁决 | outbox + 总线 | 不可丢，消费者幂等 | Postgres 事件表长期；总线 ≥ 7 天 |
| **C 命令** | 要求对方执行动作 | 优先进程内或 RPC；经总线须带有效期 | 不重放，过期即弃并记录 | 仅审计 |
| **T 遥测** | 行情、指标、心跳 | 总线 | 可丢旧保新 | 短期；行情另由 recorder 落盘 |

积压时：T 类丢旧保新；K 类不丢，消费者暂停开仓并告警。

### 1.3 消息信封

```json
{
  "msg_id": "全局唯一",
  "topic": "exec.order.state",
  "key": "hyperliquid:cid-123",
  "seq": 7,
  "schema_ver": 1,
  "producer": "core",
  "epoch": 12,
  "trace_id": "...",
  "correlation_id": "intent_id",
  "causation_id": "引发本消息的 msg_id",
  "ts_src": "交易所时间，可空",
  "ts_local": "本地时间",
  "valid_until": "仅命令",
  "payload": {}
}
```

- `seq`：同一聚合内单调递增，消费者丢弃旧版本。
- `epoch`：生产者每次启动递增，拒收旧实例的命令。
- 价格与数量用十进制字符串，不用浮点。
- schema 只做向后兼容的新增；不兼容变更升 `schema_ver`，消费者先升级。

### 1.4 顺序与去重

- 同一 topic、同一 key 保序；**跨 topic 不保序**。例如成交可能早于订单确认到达，状态机必须能接受。
- 分区数固定，`partition = hash(key) % N`。
- 消费者在同一事务内写入处理结果与已处理标记。
- 业务唯一键：成交用 `venue + trade_id`，订单状态用 `client_order_id + seq`，资金费用 `venue + account + symbol + 结算时间`。
- 处理失败超过上限进入 `ops.deadletter.event`。K 类消息进死信时，暂停对应组合的开仓。

### 1.5 启动与恢复

1. 从 Postgres 重建订单与组合状态。
2. 向交易所做 REST 快照对账。
3. 读取熔断与场所状态的最新值；**读不到按 `ONLY_CLOSE` 处理**。
4. 对账通过后才订阅 Intent。

## 二、行情 `md.*`

生产者：collector ｜ 阶段列：P1 首期，P2 后续。

| Topic | Key | 类 | 内容 | 阶段 |
| --- | --- | --- | --- | --- |
| `md.book.update` | `venue:symbol` | T | 前 N 档与 `depth_at_size`（节流） | P1 |
| `md.book.snapshot` | `venue:symbol` | T | 重连或序列断裂后的全量 | P1 |
| `md.tick.update` | `venue:symbol` | T | bid/ask、标记价、延迟 | P1 |
| `md.funding.update` | `venue:symbol` | T | 当前与预测费率、下次结算时间 | P1 |
| `md.funding.record` | `venue:symbol` | K | 已结算费率 | P1 |
| `md.market.event` | `venue` 或 `global` | K | 解锁、下架、充提暂停、规格变更、维护 | P1 |

## 三、账户 `acct.*`

生产者：账户服务。

| Topic | Key | 类 | 内容 | 阶段 |
| --- | --- | --- | --- | --- |
| `acct.balance.update` | `venue:account` | K | free / locked | P1 |
| `acct.balance.snapshot` | `venue:account` | K | 重连后与定时全量 | P1 |
| `acct.position.update` | `venue:account` | K | 持仓、保证金率、强平距离 | P1 |
| `acct.fills.event` | `venue:account:symbol` | K | 成交（trade_id、price、qty、fee）；外部成交可能没有 client_order_id | P1 |
| `acct.liquidation.event` | `venue:account:symbol` | K | 强平、ADL、下架结算；触发组合 `UNWINDING` | P1 |
| `acct.funding.event` | `venue:account:symbol` | K | 资金费实收实付 | P1 |
| `acct.transfer.event` | `venue:account` | K | 充提与划转状态 | P1 |

## 四、策略 `strategy.*`

| Topic | Key | 类 | 内容 | 阶段 |
| --- | --- | --- | --- | --- |
| `strategy.opportunity.event` | `symbol` | T | scanner 输出，附 cause、预期出场价差 | P1 |
| `strategy.intent.event` | `intent_id` | K | 完整 ArbitrageIntent，含 `expected_exit_spread`、`leg_timeout_action`、`valid_until`；过期拒绝 | P1 |
| `strategy.lifecycle.state` | `strategy_name` | K | LOADED / RUNNING / PAUSED / STOPPED 与原因 | P1 |
| `strategy.shadow.record` | `intent_id` | K | 裁决、盘口快照、预估滑点与费率 | P1 |

## 五、风控 `risk.*`

| Topic | Key | 类 | 内容 | 阶段 |
| --- | --- | --- | --- | --- |
| `risk.intent.verdict` | `intent_id` | K | APPROVE / REJECT、逐项结果、订单参数哈希、有效期、签名、预占 ID | P1 |
| `risk.reservation.state` | `intent_id` | K | 敞口额度占用与释放 | P1 |
| `risk.action.cmd` | `intent_id` | C | 对冲、减仓、平仓；OMS 回执；reduce-only 优先 | P1 |
| `risk.action.event` | `intent_id` | K | 命令的接受、完成、失败 | P1 |
| `risk.killswitch.state` | `global` | K | `NORMAL / ONLY_CLOSE / HALTED` 与原因 | P1 |
| `risk.venue.state` | `venue` | K | ACTIVE / DEGRADED / MAINTENANCE / REDUCE_ONLY / SUSPENDED / RETIRED | P1 |
| `risk.transfer.verdict` | `plan_id` | K | 划转审批 | P2 |

`ONLY_CLOSE` 允许减仓与撤单。`HALTED` 禁止自动下单，仅人工处置；交易所侧保护单保留。恢复需人工令牌。

## 六、执行 `exec.*`

下单命令由 OMS 在 `core` 进程内直接调用执行网关，不经总线。总线只发事实。

| Topic | Key | 类 | 内容 | 阶段 |
| --- | --- | --- | --- | --- |
| `exec.order.state` | `venue:client_order_id` | K | NEW → SUBMITTED → PARTIAL → FILLED / CANCELLED / REJECTED，及 `UNKNOWN` | P1 |
| `exec.group.state` | `intent_id` | K | PENDING / PARTIAL_FILLED / HEDGED / UNWINDING / FAULTED / CLOSED / ABORTED 与各腿进度 | P1 |
| `exec.slippage.report` | `intent_id` | K | 预期与实际成交价偏差 | P1 |
| `exec.bundle.event` | `chain:intent_id` | K | 模拟、提交、上链结果 | P2 |

## 七、签名 `signer.*`

签名请求与结果走内网 RPC（如 gRPC 或 NATS request-reply，不持久化排队）。总线只有审计。

| Topic | Key | 类 | 内容 | 阶段 |
| --- | --- | --- | --- | --- |
| `signer.audit.record` | `client_order_id` | K | 签名与拒绝记录，只追加；每日与订单核对 | P1 |

## 八、资金 `treasury.*`

首期 Treasury 只出建议，由人执行。

| Topic | Key | 类 | 内容 | 阶段 |
| --- | --- | --- | --- | --- |
| `treasury.rebalance.event` | `plan_id` | K | 建议：来源、目标、资产、数量、通道 | P1 |
| `treasury.transfer.cmd` | `plan_id` | C | 过审且人工确认后执行 | P2 |
| `treasury.transfer.state` | `plan_id` | K | tx hash、回执、桥确认 | P2 |

## 九、运维 `ops.*`

| Topic | Key | 类 | 内容 | 阶段 |
| --- | --- | --- | --- | --- |
| `ops.metric.update` | `service:metric` | T | 延迟、成功率、敞口、保证金率 | P1 |
| `ops.alarm.event` | `service` | K | 硬告警，含级别与去重键 | P1 |
| `ops.health.update` | `service` | T | 心跳 1–2s，连续 3 次缺失视为异常 | P1 |
| `ops.recon.report` | `recon` | K | 对账差异 | P1 |
| `ops.pnl.report` | `date` | K | 归因结果 | P1 |
| `ops.remote.cmd` | `global` | C | 人工指令，须确认令牌与有效期 | P1 |
| `ops.config.event` | `service` | K | 阈值与限额变更：谁、何时、前后值 | P1 |
| `ops.deadletter.event` | 原 key | K | 处理失败的消息 | P1 |

**总线自身故障**：紧急告警和看门狗心跳必须另有直连通道，不能依赖总线。

## 十、全链路与影子模式

```
md.* ─► scanner ─► strategy.intent.event ─► risk.intent.verdict
                                              │ APPROVE
                                              ▼
                       OMS（落库）─► 网关 ─RPC─► Signer ─► 交易所
                                              │
             acct.fills.event / exec.order.state ─► exec.group.state
             超时或超限 ─► risk.action.cmd ─► OMS
             acct.liquidation.event ─► exec.group.state(UNWINDING)
```

**影子模式**：OMS 收到 APPROVE 后只写 `strategy.shadow.record`，不创建订单；网关与 Signer 在影子配置下拒绝一切下单签名。影子模式释放预占额度的方式须与实盘一致（按模拟持仓周期释放），否则限额行为测不出来。

## 十一、验收用例

| 场景 | 通过标准 |
| --- | --- |
| 同一消息投递两次 | 状态与额度只变一次 |
| 重放 7 天历史 | 不产生任何下单、签名、划转 |
| 成交早于订单确认 | 组合状态正确 |
| 落库后、发布前杀进程 | 重启后事件补发 |
| 消费者积压 | 暂停开仓，不丢 K 类 |
| 总线宕机 | 停止开仓，告警仍能送达，减仓仍可用 |
| 重启后读不到熔断状态 | 按 ONLY_CLOSE 启动 |

---

*免责声明：本文件仅供工程参考，不构成投资建议。*
