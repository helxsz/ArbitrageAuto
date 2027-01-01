# 消息流转时序图（含影子模式与失败分支）

> 对齐事件总线 Topic v1.1 与架构 v3.4

## 1. 正常影子模式主路径

```mermaid
sequenceDiagram
    autonumber
    participant Coll as collector
    participant MD as md.* (Streams)
    participant Scan as scanner
    participant Strat as strategy
    participant Risk as risk engine
    participant OMS as OMS (orchestrator)
    participant DB as Postgres
    participant Out as Outbox Publisher
    participant Bus as Redis Streams

    Coll->>MD: md.funding.update / md.tick.update (T)
    Scan->>Scan: 计算 Opportunity (§13.2)
    Scan->>Bus: strategy.opportunity.event (T)
    Strat->>Strat: propose() → ArbitrageIntent
    Strat->>DB: 写 arbitrage_intents + outbox
    Out->>Bus: strategy.intent.event (K)

    Bus->>Risk: strategy.intent.event
    Risk->>Risk: 规则检查 + 敞口预占
    alt 全部 PASS
        Risk->>DB: 写 risk_verdicts + exposure_reservations + outbox
        Out->>Bus: risk.intent.verdict (APPROVE)
        Bus->>OMS: risk.intent.verdict
        Note over OMS: mode === shadow
        OMS->>DB: 写 strategy.shadow.record (经 outbox)
        Out->>Bus: strategy.shadow.record (K)
        Note over OMS: 不创建真实订单，不调网关
    else 任一规则 REJECT
        Risk->>DB: 写 verdict (REJECT) + outbox
        Out->>Bus: risk.intent.verdict (REJECT)
        Note over OMS: 忽略或记录拒绝原因
    end
```

## 2. 实盘模式成功路径（金丝雀以后）

```mermaid
sequenceDiagram
    autonumber
    participant Risk as risk engine
    participant OMS as OMS
    participant GW as execution-gateway
    participant Adp as Adapter
    participant Sig as Signer (RPC)
    participant Ex as Exchange
    participant Acct as account service
    participant DB as Postgres
    participant Out as Outbox Publisher
    participant Bus as Redis Streams

    Risk->>Bus: risk.intent.verdict (APPROVE)
    Bus->>OMS: verdict
    OMS->>DB: 创建 PositionGroup + Orders (NEW) + outbox
    Out->>Bus: exec.group.state (PENDING) / exec.order.state (NEW)

    OMS->>GW: place (in-process, 不经总线)
    GW->>Sig: sign_req {payload, verdict, reduce_only}
    Sig->>Sig: 独立校验 verdict + 限额
    Sig-->>GW: signed
    GW->>Adp: submit
    Adp->>Ex: order

    Ex-->>Adp: ack / fill
    Adp-->>GW: result
    GW-->>OMS: onFill / status

    OMS->>DB: 更新 order status + outbox
    Out->>Bus: exec.order.state (SUBMITTED/PARTIAL/FILLED)

    Acct->>Bus: acct.fills.event (K)
    Bus->>OMS: fills
    OMS->>OMS: 两腿匹配 → HEDGED
    OMS->>DB: 更新 group status + outbox
    Out->>Bus: exec.group.state (HEDGED)
```

## 3. 失败分支：超时 / UNKNOWN

```mermaid
sequenceDiagram
    participant OMS as OMS / Executor
    participant GW as gateway
    participant Adp as Adapter
    participant Ex as Exchange
    participant DB as Postgres
    participant Bus as Redis Streams

    OMS->>GW: place
    GW->>Adp: submit
    Adp->>Ex: order
    Note over Adp,Ex: 网络超时 / 回包丢失
    Adp-->>GW: result = UNKNOWN
    GW-->>OMS: UNKNOWN

    OMS->>DB: order.status = UNKNOWN + outbox
    OMS->>Bus: exec.order.state (UNKNOWN)

    Note over OMS: 禁止自动补单 / 禁止平另一腿
    OMS->>Adp: queryByClientId
    alt 查到已成交
        Adp-->>OMS: FILLED
        OMS->>DB: 更新为 FILLED
    else 查不到
        Note over OMS: 继续保持 UNKNOWN，告警，人工或定时再查
    end
```

## 4. 外部减仓（强平 / ADL）

```mermaid
sequenceDiagram
    participant Ex as Exchange
    participant Acct as account
    participant Bus as Redis Streams
    participant OMS as OMS
    participant DB as Postgres

    Ex-->>Acct: liquidation / ADL
    Acct->>DB: 写事件 + outbox
    Acct->>Bus: acct.liquidation.event (K)
    Bus->>OMS: liquidation.event
    OMS->>OMS: 触发组合 UNWINDING
    OMS->>DB: group.status = UNWINDING + outbox
    OMS->>Bus: exec.group.state (UNWINDING)
    Note over OMS: 立即处理另一腿（reduce-only）
```

## 5. Outbox 与消费者失败

```mermaid
sequenceDiagram
    participant Svc as 业务服务
    participant DB as Postgres
    participant Pub as OutboxPublisher
    participant Redis as Redis Streams
    participant Cons as PartitionedConsumer

    Svc->>DB: BEGIN
    Svc->>DB: 写业务表 + outbox行
    Svc->>DB: COMMIT

    Note over Svc,DB: 若此时进程崩溃，outbox 仍在，Publisher 会补发

    Pub->>DB: SELECT unpublished
    Pub->>Redis: XADD topic
    Pub->>DB: SET published_at

    Redis->>Cons: XREADGROUP
    Cons->>Cons: hash(key) % N ∈ owned?
    Cons->>DB: 查 processed_messages (msg_id)
    alt 已处理
        Cons->>Redis: XACK
    else 未处理
        Cons->>Cons: handler(envelope)
        Cons->>DB: INSERT processed_messages
        Cons->>Redis: XACK
    end

    alt handler 连续失败
        Cons->>Cons: onDeadLetter
        Cons->>Redis: 可发 ops.deadletter.event
        Cons->>Redis: XACK (避免死循环)
    end
```

## 6. 关键约束回顾

| 规则 | 实现位置 |
|------|----------|
| 关键事实先落库再发布 | `insertOutbox` 必须与业务写在同一事务 |
| 下单/签名不经总线 | OMS → Gateway → Signer 走进程内 / RPC |
| key 只管顺序 | `partition = hash(key) % N` |
| 去重用 msg_id | `processed_messages` 表 |
| UNKNOWN 不自动补单 | Executor 状态机强制 |
| 影子模式不创建订单 | OMS 判 mode === 'shadow' |
| 总线故障时仍可减仓 | Watchdog + 交易所侧保护单走直连通道 |
