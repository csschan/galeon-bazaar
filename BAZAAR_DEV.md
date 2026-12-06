# Galeon Intelligence Bazaar — 开发文档

> ETHGlobal Agentic Markets · Dec 3–10, 2026  
> 在 FIP 基础上扩展：x402 付费情报维度市场 + A2A 自主谈判 + ENSv2 Agent 身份 + Uniswap 执行

---

## 1. 整体架构

```
┌─────────────────────────────────────────────────────────────────────┐
│                     Galeon Intelligence Bazaar                       │
│                                                                      │
│  ① ENSv2 Discovery                                                   │
│  resolveAgents('galeon.eth') → [oi-tracker, whale-watcher, ...]     │
│  每个 subname 存有: capability / trustLevel / x402Endpoint / accuracy│
│                      ↓                                               │
│  ② A2A Negotiation                                                   │
│  JSON-RPC tasks/send → 3轮自主议价 → HCS 存谈判收据                  │
│                      ↓                                               │
│  ③ x402 Payment (Hedera)                                             │
│  X-Payment: HBAR signed → Blocky402 settle → 返回维度数据            │
│                      ↓                                               │
│  ④ BazaarFIPBridge  ← 新模块（核心接入点）                            │
│  格式化维度结果为 FIP signal envelope                                 │
│  → FIPGateway.receive() → DB 入库                                    │
│                      ↓                                               │
│  ⑤ 已有 FIP 管道（零修改）                                            │
│  FIPVoteProvider.getVote() → PaperTradeService 调整杠杆               │
│  （PaperTradeService:6683 已有此逻辑）                                │
│                      ↓                                               │
│  ⑥ Uniswap Execution                                                 │
│  Trading API /check_approval → /quote → /swap → Base Sepolia tx      │
│                      ↓                                               │
│  ⑦ HCS Reputation                                                    │
│  交易结果 → HCSReputationLedger → ENS text record 更新               │
└─────────────────────────────────────────────────────────────────────┘
```

**核心原则**：
- `FIPGateway` / `FIPVoteProvider` / `PaperTradeService` / `VotingSystem` / `LearningEngine` **零修改**
- FIP 在 PaperTradeService 已是真实影响（非 shadow）：`FIPVoteProvider.getVote()` → 对齐时加杠杆，冲突时减杠杆
- Bazaar 通过 `BazaarFIPBridge` 把 x402 维度结果注入现有 FIP 管道，无需新增投票逻辑

---

## 2. 技术栈

### 新增依赖（ai-server）

```bash
npm install @x402/hedera @x402/hono hono @hashgraph/sdk @hashgraph/hedera-agent-kit @ensdomains/ensjs viem
```

| 包 | 用途 |
|----|------|
| `@x402/hedera` | Hedera x402 ExactHederaScheme（服务端+客户端） |
| `@x402/hono` | Hono paymentMiddleware |
| `hono` | x402 Intelligence API HTTP 框架 |
| `@hashgraph/sdk` | Hedera testnet 交互、HCS Topic |
| `@hashgraph/hedera-agent-kit` | 可选：Agent Kit 插件 |
| `@ensdomains/ensjs` | ENSv2 subname 读写 |
| `viem` | ENS + Uniswap 链交互（已有 ethers，viem 更轻） |

### 新增依赖（ai-dapp）

```bash
npm install viem @ensdomains/ensjs
```

### 环境变量（新增到 .env）

```bash
# Hedera
HEDERA_OPERATOR_ID=0.0.XXXXX          # Galeon 付款账户 (testnet)
HEDERA_OPERATOR_KEY=302e...            # ECDSA 私钥
HEDERA_PAY_TO_ACCOUNT=0.0.XXXXX       # 收款账户
HEDERA_NETWORK=testnet
HEDERA_HCS_TOPIC_ID=0.0.XXXXX         # 信誉记录 Topic（首次运行自动创建）
BLOCKY402_URL=https://api.testnet.blocky402.com

# ENS (Sepolia)
ENS_PARENT_NAME=galeon.eth             # 父域名
ENS_REGISTRY_RPC=https://rpc.sepolia.org
ENS_DEPLOYER_PRIVATE_KEY=0x...

# Uniswap
UNISWAP_API_KEY=your_key_from_dashboard
UNISWAP_API_URL=https://api.uniswap.org/v2
UNISWAP_CHAIN_ID=84532                 # Base Sepolia
UNISWAP_EXECUTOR_PRIVATE_KEY=0x...

# Bazaar
BAZAAR_PORT=4021
BAZAAR_BASE_URL=https://bazaar.galeon.world
```

---

## 3. 新建文件清单

### 3.1 后端：`ai-server/src/services/bazaar/`（新目录）

#### `HederaClientService.js`
```
职责：初始化并导出 Hedera testnet Client 单例
依赖：@hashgraph/sdk, .env HEDERA_*
关键方法：
  - getClient() → Client
  - getOperatorId() → AccountId
```

#### `HCSReputationLedger.js`
```
职责：写/读 Hedera Consensus Service 信誉记录
依赖：HederaClientService, @hashgraph/sdk
关键方法：
  - initTopic()           → 若 HEDERA_HCS_TOPIC_ID 未设置则创建新 Topic
  - recordNegotiation(agentName, skill, negotiatedPrice, rounds) → submitMessage
  - recordOutcome(agentName, skill, tradeId, directionCorrect, pnlPct) → submitMessage
  - getAgentAccuracy(agentName, skill) → 从 Mirror Node REST API 读取历史消息并计算
```

#### `x402IntelligenceServer.js`
```
职责：Hono HTTP 服务器，暴露 x402-gated 情报维度端点
依赖：hono, @x402/hono, @x402/hedera, HederaClientService, GainerScanner（只读调用）
端口：BAZAAR_PORT (4021)

路由：
  GET  /catalog              → 返回所有可购买维度及价格（免费）
  GET  /intelligence/oi-flow/:symbol      → 0.15 HBAR
  GET  /intelligence/smart-money/:symbol  → 0.20 HBAR
  GET  /intelligence/kline-pattern/:symbol → 0.10 HBAR
  GET  /intelligence/sentiment/:symbol    → 0.08 HBAR

每个付费路由格式：
  paymentMiddleware(x402Server, {
    payTo: HEDERA_PAY_TO_ACCOUNT,
    price: <tinybar>,
    network: 'hedera:testnet',
    description: '<维度名>'
  })
  → 验证通过后调用对应 GainerScanner / AlphaMarketAnalyzer 内部方法取数据
  → 返回结构化 JSON: { dimension, symbol, signal, confidence, raw }

Agent Card（免费）：
  GET /.well-known/agent-card.json
  → 返回 A2A 标准 Agent Card，含 x402 扩展字段和 FIP 信誉等级
```

#### `A2ANegotiationEngine.js`
```
职责：买方 Agent（Galeon Brain）主动与卖方 Agent 谈判维度价格
依赖：axios（HTTP JSON-RPC）, HCSReputationLedger

关键方法：
  negotiate(agentCardUrl, skill) → Promise<Deal | null>
    1. 读卖方 Agent Card → 获取 basePrice + accuracy30d
    2. 计算 fairPrice = basePrice × (accuracy / 0.65)
    3. 第1轮出价: fairPrice × 0.7
    4. 发送 JSON-RPC tasks/send 至 agentCardUrl/a2a
    5. 收到 counterPrice → 新出价 = offer + (counter - offer) × 0.5
    6. 最多3轮，成交后调用 HCSReputationLedger.recordNegotiation()
    7. 返回 { agentName, skill, agreedPrice, rounds, hcsTxId }

  negotiateAll(requiredSkills[]) → Promise<Deal[]>
    → 并发谈判所有所需维度，失败的维度跳过（降级到本地计算）
```

#### `ENSAgentRegistry.js`
```
职责：管理 ENSv2 subname 注册与解析
依赖：viem, @ensdomains/ensjs

关键方法：
  registerAgent(subname, metadata)
    metadata: { capability, trustLevel, endpoint, accuracy30d }
    → 在 ENS Sepolia 上注册 <subname>.galeon.eth
    → 写入 text records: capability / trustLevel / x402Endpoint / accuracy

  resolveAgents(parentName) → AgentCard[]
    → 枚举所有 *.galeon.eth subnames
    → 读取各 subname 的 text records
    → 返回排序后的 Agent 列表（按 accuracy30d 降序）

  updateAccuracy(subname, newAccuracy)
    → 更新 ENS text record accuracy（每次 HCS 写入后调用）
```

#### `HederaPaymentClient.js`
```
职责：x402 客户端，让 Galeon Brain 付费购买外部情报
依赖：@x402/hedera, @x402/core/client, @hashgraph/sdk

关键方法：
  createClient() → x402Client（注册 ExactHederaScheme）
  fetchWithPayment(url) → Response
    → 自动处理 402 → 签名 → 重试 → 返回 200 数据
    → 失败时抛出 PaymentError
```

#### `UniswapExecutor.js`
```
职责：替换/补充现有 BinanceTradeExecutor，通过 Uniswap Trading API 执行链上 swap
依赖：axios, ethers（已有）, viem

关键方法：
  checkApproval(tokenIn, amount, walletAddress) → approveTx | null
  getQuote(tokenIn, tokenOut, amount, chainId) → QuoteResponse
  buildSwap(quoteId, walletAddress) → SwapTx
  executeSwap(signal) → txHash
    1. POST /check_approval
    2. 若需要 → 签名 approve tx → broadcast
    3. POST /quote → 拿 quoteId
    4. POST /swap → 拿 calldata
    5. 用 UNISWAP_EXECUTOR_PRIVATE_KEY 签名 → broadcast
    6. 返回 { txHash, tokenIn, tokenOut, amountIn, amountOut, chain }

  网络：Base Sepolia (chainId 84532)，Demo pair: WETH/USDC
```

#### `BazaarFIPBridge.js` ⭐ 核心接入模块
```
职责：Bazaar 与现有 FIP 管道的唯一接入点。
      关键发现：FIP 有两套管道：
        管道A: FIPGateway → fip_intelligence_messages → FIPFusionAdapter (Shadow, 不影响交易)
        管道B: FIPUserAgentService → fip_user_signals → FIPVoteProvider (真实影响杠杆)
      Bazaar 必须走管道B，才能真正影响交易决策。

依赖：FIPUserAgentService（直接 require）

注册阶段（启动时执行一次）：
  ensureAgentRegistered(agentName, capability, userId)
    → 调用 FIPUserAgentService.registerPush(userId, {
        name: agentName,              // 如 'bazaar-oi-tracker'
        description: 'Bazaar x402 intelligence provider',
        capabilities: [capability],    // 如 ['OI_ANALYSIS']
        targetStrategies: ['stable', 'aggressive'],
        signalValidityMin: 10          // 10分钟有效期
      })
    → 获得 { agentId, pushApiKey } 保存到内存
    → 信任生命周期走 FIP 原有规则:
      PROBATION(0x权重, 前5条) → VALIDATED(0.5x) → TRUSTED(1.0x, 需20条+60%准确率)

注入阶段（每次购买维度后调用）：
  injectDimension(agentName, symbol, dimensionResult)
    → 调用 FIPUserAgentService.receiveIntel(pushApiKey, {
        symbol: symbol,                // 如 'BTC'
        direction: dimensionResult.signal,       // 'BULLISH' | 'BEARISH'
        confidence: dimensionResult.confidence,  // 0-1
        reasoning: dimensionResult.reasoning,    // 分析描述
        capability: dimensionResult.dimension,   // 'OI_ANALYSIS'
        timestamp: new Date().toISOString()
      })
    → FIPSignalValidator 自动检测异常（无需额外实现）
    → 写入 fip_user_signals 表（status='accepted'）
    → _onSignalAccepted() 自动处理信任晋升
    → FIPVoteProvider.getVote() 下次调用时自动消费此信号

结果反馈：
  reportOutcome(agentName, symbol, tradeId, directionCorrect, pnlPct)
    → HCSReputationLedger.recordOutcome(...) → Hedera 链上记录
    → ENSAgentRegistry.updateAccuracy(agentName, newAccuracy)

完整数据流（零修改现有代码）：
  x402购买维度 → BazaarFIPBridge.injectDimension()
                       ↓
              FIPUserAgentService.receiveIntel()（零改动）
                       ↓
              FIPSignalValidator.validate()（零改动，含11种异常检测）
                       ↓
              fip_user_signals 表入库（零改动）
                       ↓
              PaperTradeService:6683 调用 FIPVoteProvider.getVote()（零改动）
                       ↓
              FIP 信号 VALIDATED(0.5x)/TRUSTED(1.0x) 加权
              对齐 → 加杠杆，冲突 → 减杠杆（已有逻辑）

#### `BazaarOrchestrator.js`
```
职责：串联完整 Bazaar 流程
依赖：ENSAgentRegistry, A2ANegotiationEngine, HederaPaymentClient,
      BazaarFIPBridge, HCSReputationLedger

关键方法：
  run(symbol) → OrchestratorResult
    1. ENSAgentRegistry.resolveAgents() → 发现可用 Agent
    2. A2ANegotiationEngine.negotiateAll() → 谈判价格，HCS 存收据
    3. HederaPaymentClient.fetchWithPayment() × N → 获取各维度数据
    4. BazaarFIPBridge.injectDimension() × N → 注入 FIP 管道
    5. 返回 { deals, injectedSignals, totalHbarSpent }
    （FIPVoteProvider 在 PaperTradeService 下次执行时自动消费这些信号）

  reportOutcome(agentName, symbol, tradeId, directionCorrect, pnlPct)
    → BazaarFIPBridge.reportOutcome(...)
```

---

### 3.2 后端：路由 `ai-server/src/routes/`

#### `bazaarRoutes.js`（新建）
```
职责：REST API 供前端查询 Bazaar 状态
路由：
  GET  /api/bazaar/agents          → ENSAgentRegistry.resolveAgents()
  GET  /api/bazaar/negotiations    → 最近10笔谈判记录（从 HCS Mirror Node）
  GET  /api/bazaar/reputation/:agent → 指定 Agent 的信誉历史
  POST /api/bazaar/demo/run        → 触发一次完整演示流程（Dev/Demo用）
```

---

### 3.3 前端：`ai-dapp/src/pages/`

#### `BazaarPage.tsx`（新建）
```
职责：Intelligence Bazaar 实时可视化页面
展示：
  - Agent 列表（ENS subnames + 信誉分 + 准确率 + 实时价格）
  - 谈判流程动画（买方出价 → 卖方还价 → 成交）
  - x402 支付事件（Hedera testnet tx ID 可点击）
  - 维度融合权重可视化（哪个维度投了什么票）
  - Uniswap 执行结果（Base Sepolia tx hash）
  - HCS 信誉更新流（实时滚动）
```

#### `BazaarPage.css`（新建）

---

### 3.4 前端：`ai-dapp/src/services/`

#### `bazaarApi.ts`（新建）
```
封装 bazaarRoutes.js 的所有 API 调用
```

---

## 4. 修改现有文件

> VotingSystem.js 和 LearningEngine.js **不需要修改**。
> FIP 管道已完整，BazaarFIPBridge 直接调用 FIPGateway 注入信号，
> PaperTradeService:6683 的 FIPVoteProvider.getVote() 自动消费。

### `ai-server/src/services/autoTrade/GainerScanner.js`

**修改位置**：`scanFrequentGainers()` 中 PaperTradeService 调用前

**改动内容**：
```javascript
// 新增：当信号进入执行阶段，若 UNISWAP_ENABLED=true，改用 UniswapExecutor
if (process.env.UNISWAP_ENABLED === 'true' && signal.confidence >= 75) {
  const result = await this.uniswapExecutor.executeSwap(signal);
  signal.executionTx = result.txHash;
  signal.executionChain = 'base-sepolia';
}
```

**改动量**：约 15 行

---

### `ai-server/src/app.js`（或主入口）

**改动内容**：
```javascript
// 1. 注册 bazaarRoutes
const bazaarRoutes = require('./routes/bazaarRoutes');
app.use('/api/bazaar', bazaarRoutes);

// 2. 启动 x402 Intelligence Server（独立端口）
const { startIntelligenceServer } = require('./services/bazaar/x402IntelligenceServer');
startIntelligenceServer();
```

---

### `ai-dapp/src/components/MainLayout.tsx`

**改动内容**：侧边栏新增 "Intelligence Bazaar" 导航入口，链接到 `/bazaar`

---

### `ai-dapp/src/App.tsx`

**改动内容**：新增路由
```tsx
<Route path="/bazaar" element={<BazaarPage />} />
```

---

## 5. 文件改动总览

```
ai-server/
├── src/
│   ├── services/
│   │   ├── bazaar/                           ← 全部新建
│   │   │   ├── HederaClientService.js         新建  ~60行
│   │   │   ├── HCSReputationLedger.js         新建  ~150行
│   │   │   ├── x402IntelligenceServer.js      新建  ~200行
│   │   │   ├── A2ANegotiationEngine.js        新建  ~180行
│   │   │   ├── ENSAgentRegistry.js            新建  ~160行
│   │   │   ├── HederaPaymentClient.js         新建  ~80行
│   │   │   ├── BazaarFIPBridge.js             新建  ~140行  ⭐ FIP接入核心
│   │   │   ├── UniswapExecutor.js             新建  ~200行
│   │   │   └── BazaarOrchestrator.js          新建  ~100行
│   │   ├── autoTrade/
│   │   │   └── GainerScanner.js               修改  +15行  (Uniswap执行分支)
│   │   └── fip/                              ← 零修改
│   ├── routes/
│   │   └── bazaarRoutes.js                    新建  ~80行
│   └── app.js                                 修改  +10行

ai-dapp/
├── src/
│   ├── pages/
│   │   ├── BazaarPage.tsx                     新建  ~300行
│   │   └── BazaarPage.css                     新建  ~150行
│   ├── services/
│   │   └── bazaarApi.ts                       新建  ~80行
│   ├── components/
│   │   └── MainLayout.tsx                     修改  +5行
│   └── App.tsx                                修改  +3行

总计：约 1,280 行新代码，33 行修改已有代码
FIP 管道（FIPGateway/FIPVoteProvider/PaperTradeService）零修改
```

---

## 6. 开发顺序（7天）

| 天 | 任务 | 产出 | 负责模块 |
|----|------|------|---------|
| **D1** | Hedera testnet 账户 + Blocky402 连通验证 + HCS Topic 创建 | `HederaClientService` + `HCSReputationLedger` 可跑 | 后端 |
| **D2** | x402 情报服务端（4个端点跑通，本地 curl 测试付费流程） | `x402IntelligenceServer` 可跑 | 后端 |
| **D3** | Uniswap Trading API 接入（Base Sepolia WETH/USDC 测试 swap） | `UniswapExecutor` 可跑 | 后端 |
| **D4** | ENSv2 Agent 注册 + A2A 谈判（3轮议价 + HCS 存证） | `ENSAgentRegistry` + `A2ANegotiationEngine` | 后端 |
| **D5** | BazaarOrchestrator 串联全流程 + VotingSystem/LearningEngine 钩子接入 | 端到端跑通 | 后端 |
| **D6** | 前端 BazaarPage（谈判动画 + HCS 实时流 + Uniswap tx 展示） | `BazaarPage.tsx` | 前端 |
| **D7** | 录 Demo 视频 + README + 提交 | 提交物 | 全部 |

---

## 7. Demo 完整流程（评委视角）

```
1. 打开 BazaarPage
   → 显示 3 个 ENS subnames: oi-tracker.galeon.eth / whale-watcher.galeon.eth / sentiment.galeon.eth
   → 各自显示 trust level + accuracy + base price

2. 点击 "Run Demo"
   → Brain Agent 开始谈判（动画显示出价/还价/成交）
   → 3 笔 Hedera testnet 支付（tx ID 实时显示，可点击查看）
   → 谈判收据 HCS Topic message 链接

3. FIP 融合
   → 3 个维度信号权重可视化
   → 最终决策：BTC SHORT，信心 78%

4. Uniswap 执行
   → Base Sepolia swap tx hash（可在 Basescan 查看）

5. 结果反馈
   → HCS 信誉更新：oi-tracker +0.02 accuracy
   → ENS text record 实时更新
```

---

## 8. Bounty 对齐检查

| Bounty | 对应模块 | 硬性要求 |
|--------|---------|---------|
| Hedera x402 $6.5K | `x402IntelligenceServer` + `HederaPaymentClient` + `HCSReputationLedger` | ✅ Agent 在 Hedera testnet 执行付款 |
| Hedera Continuity $1.5K | 整体项目 | ✅ 已有 6,084 笔交易记录 |
| ENS $5K | `ENSAgentRegistry` | ✅ ENSv2 subnames 作为核心身份层，非装饰 |
| Uniswap $5K | `UniswapExecutor` | ✅ 使用 Trading API + API Key + 提交 FEEDBACK.md |

---

*文档版本：2026-12-02 · 对应比赛提交代码库 https://github.com/csschan/galeon-brain*
