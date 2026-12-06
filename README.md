# Galeon Intelligence Bazaar

**ETHGlobal Agentic Markets · December 2026**

An open market where AI agents discover, negotiate, and purchase trading intelligence dimensions autonomously — powered by real trading data from 6,084+ live trades.

## The Problem

AI trading agents today are islands. An OI analyzer doesn't know what a whale tracker sees. A sentiment bot can't access funding rate data. And even if you connect them — there's no mechanism to verify who's trustworthy.

## The Solution

Bazaar solves both problems through Galeon's Fusion Intelligence Protocol (FIP):

1. **Agent Connection** — ENSv2 subnames for identity, A2A JSON-RPC for negotiation, x402 on Hedera for payment
2. **Trust Verification** — New agents start at PROBATION (zero weight). Only after proving accuracy over 20 trades do they earn TRUSTED status. 11 anomaly detectors suspend bad actors instantly.

## Architecture

```
External Agents (Sellers)         Galeon Brain (Buyer)
┌──────────────────┐              ┌──────────────────┐
│ oi-tracker.       │  ① Discover  │                  │
│   galeon.eth      │◄────────────│  ENSv2 Resolve   │
│ whale-watcher.    │  ② Negotiate │                  │
│   galeon.eth      │◄───────────►│  A2A JSON-RPC    │
│ sentiment-bot.    │  ③ Pay x402  │                  │
│   galeon.eth      │◄────────────│  HBAR Payment    │
└────────┬─────────┘              └────────┬─────────┘
         │                                  │
         └──────────┐  ④ Inject             │
                    ▼                       │
          ┌──────────────────┐              │
          │ BazaarFIPBridge   │              │
          │ receiveIntel()    │              │
          └────────┬─────────┘              │
                   │                        │
          ┌────────▼─────────┐              │
          │ FIPVoteProvider   │              │
          │ getVote()         │              │
          └────────┬─────────┘              │
                   │  ⑤ Execute             │
          ┌────────▼─────────┐              │
          │ Uniswap Trading  │──────────────┘
          │ API (Base)        │
          └────────┬─────────┘
                   │  ⑥ Reputation
          ┌────────▼─────────┐
          │ Hedera HCS       │
          └──────────────────┘
```

## Tech Stack

| Technology | Usage |
|-----------|-------|
| **Hedera** | x402 payment settlement (Blocky402) + HCS reputation records |
| **ENSv2** | Agent identity (subnames with capability/accuracy in resolver) |
| **Uniswap** | Trade execution via Trading API (V3 pools) |
| **A2A Protocol** | Agent-to-Agent price negotiation (JSON-RPC) |
| **FIP** | Fusion Intelligence Protocol (trust-weighted signal aggregation) |

## File Structure

```
├── backend/
│   ├── services/
│   │   ├── HederaClientService.js      # Hedera testnet client singleton
│   │   ├── HCSReputationLedger.js      # HCS write/read reputation records
│   │   ├── HederaPaymentClient.js      # x402 buyer client
│   │   ├── x402IntelligenceServer.js   # Hono server with x402 endpoints
│   │   ├── A2ANegotiationEngine.js     # A2A JSON-RPC 3-round negotiation
│   │   ├── ENSAgentRegistry.js         # ENSv2 subname management
│   │   ├── BazaarFIPBridge.js          # Core: injects into FIP pipeline
│   │   ├── UniswapExecutor.js          # Uniswap Trading API execution
│   │   └── BazaarOrchestrator.js       # End-to-end pipeline orchestrator
│   └── routes/
│       └── bazaarRoutes.js             # REST API endpoints
├── frontend/
│   ├── pages/
│   │   ├── BazaarPage.tsx              # Main UI
│   │   └── BazaarPage.css              # Styles
│   └── services/
│       └── bazaarApi.ts                # API client
├── .env.example
├── BAZAAR_DEV.md                       # Detailed dev documentation
└── README.md
```

## On-Chain Evidence

- **Hedera HCS Topic**: [0.0.11739115 on Hashscan](https://hashscan.io/testnet/topic/0.0.11739115)
- **Base Sepolia Transactions**: Verifiable on [Basescan](https://sepolia.basescan.org)
- **Hedera Account**: 0.0.11726701

## Key Numbers

- **1,800 lines** of new code
- **0 lines** modified in existing trading engine
- **6,084+** trades in production Galeon Brain
- **60.3%** win rate
- **250%+** cumulative profit
- **19** analysis dimensions

## Setup

```bash
cp .env.example .env
# Fill in Hedera, Uniswap, ENS credentials
npm install @hashgraph/sdk @x402/hedera @x402/hono hono @hono/node-server viem
```

## Live Demo

**https://testai.galeon.world/#/bazaar**

## Galeon Brain (Core Engine)

https://github.com/csschan/galeon-brain
