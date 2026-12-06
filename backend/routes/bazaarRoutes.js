/**
 * bazaarRoutes
 * REST API 供前端查询 Bazaar 状态 + 触发 Demo
 */

const express = require('express');
const router = express.Router();

const BazaarOrchestrator = require('../services/bazaar/BazaarOrchestrator');
const ENSAgentRegistry = require('../services/bazaar/ENSAgentRegistry');
const HCSReputationLedger = require('../services/bazaar/HCSReputationLedger');
const BazaarFIPBridge = require('../services/bazaar/BazaarFIPBridge');
const UniswapExecutor = require('../services/bazaar/UniswapExecutor');

// GET /api/bazaar/agents — 已注册的 Agent 列表
router.get('/agents', async (req, res) => {
  try {
    const agents = await ENSAgentRegistry.resolveAgents();
    const fipAgents = BazaarFIPBridge.getRegisteredAgents();
    res.json({
      agents,
      fipAgents,
      total: agents.length,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/bazaar/negotiations — 最近谈判记录（从 HCS）
router.get('/negotiations', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit || '10');
    const records = await HCSReputationLedger.getRecentNegotiations(limit);
    res.json({ records, total: records.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/bazaar/reputation/:agent — Agent 信誉历史
router.get('/reputation/:agent', async (req, res) => {
  try {
    const accuracy = await HCSReputationLedger.getAgentAccuracy(req.params.agent);
    res.json(accuracy);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/bazaar/wallet — Uniswap 钱包信息
router.get('/wallet', async (req, res) => {
  try {
    const info = await UniswapExecutor.getWalletInfo();
    res.json(info);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/bazaar/demo/run — 触发完整 Demo 流程
router.post('/demo/run', async (req, res) => {
  try {
    const symbol = (req.body.symbol || 'BTC').toUpperCase();
    const result = await BazaarOrchestrator.runDemo(symbol);
    res.json(result);
  } catch (err) {
    console.error('[Bazaar] Demo error:', err);
    res.status(500).json({ error: err.message, stack: err.stack });
  }
});

// GET /api/bazaar/positions — 当前持仓 + 最近平仓
router.get('/positions', async (req, res) => {
  try {
    const db = require('../config/database');
    const env = req.query.env || 'mainnet';

    // 当前持仓
    const open = await new Promise((resolve, reject) => {
      db.query(
        `SELECT symbol, direction, entry_price, mark_price, stop_loss, sl_current,
                tp1, tp2, tp3, tp1_hit, tp2_hit, leverage, remaining_pct, confidence,
                health, entry_source, entry_pattern, entered_at
         FROM paper_trade_positions
         WHERE env = ? AND strategy = 'stable' AND remaining_pct > 0
         ORDER BY entered_at DESC LIMIT 10`,
        [env], (err, rows) => err ? reject(err) : resolve(rows || [])
      );
    });

    // 最近平仓（从 history 表）
    const closed = await new Promise((resolve, reject) => {
      db.query(
        `SELECT symbol, direction, entry_price, exit_price, total_pnl_pct, leverage,
                confidence, entry_source, duration_min, exit_reason, closed_at
         FROM paper_trade_history
         WHERE env = ? AND strategy = 'stable'
         ORDER BY closed_at DESC LIMIT 10`,
        [env], (err, rows) => err ? reject(err) : resolve(rows || [])
      );
    });

    // 统计
    const stats = await new Promise((resolve, reject) => {
      db.query(
        `SELECT COUNT(*) as total,
                SUM(total_pnl_pct > 0) as wins,
                AVG(total_pnl_pct) as avg_pnl,
                SUM(total_pnl_pct) as total_pnl
         FROM paper_trade_history
         WHERE env = ? AND strategy = 'stable'`,
        [env], (err, rows) => err ? reject(err) : resolve(rows?.[0] || {})
      );
    });

    res.json({
      open: open.map(p => ({
        symbol: p.symbol,
        direction: p.direction,
        entryPrice: parseFloat(p.entry_price),
        markPrice: parseFloat(p.mark_price),
        pnlPct: p.mark_price && p.entry_price ? parseFloat(((p.direction === 'LONG' ? (p.mark_price - p.entry_price) / p.entry_price : (p.entry_price - p.mark_price) / p.entry_price) * p.leverage * 100).toFixed(2)) : 0,
        stopLoss: parseFloat(p.stop_loss),
        slCurrent: parseFloat(p.sl_current),
        tp1: parseFloat(p.tp1),
        tp2: parseFloat(p.tp2),
        tp3: parseFloat(p.tp3),
        tp1Hit: !!p.tp1_hit,
        tp2Hit: !!p.tp2_hit,
        leverage: p.leverage,
        remainingPct: parseFloat(p.remaining_pct),
        confidence: parseFloat(p.confidence),
        health: p.health,
        source: p.entry_source,
        pattern: p.entry_pattern,
        enteredAt: p.entered_at,
      })),
      closed: closed.map(p => ({
        symbol: p.symbol,
        direction: p.direction,
        entryPrice: parseFloat(p.entry_price),
        exitPrice: parseFloat(p.exit_price),
        pnlPct: parseFloat(p.total_pnl_pct),
        leverage: p.leverage,
        confidence: parseFloat(p.confidence),
        source: p.entry_source,
        durationMin: p.duration_min,
        exitReason: p.exit_reason,
        closedAt: p.closed_at,
      })),
      stats: {
        total: parseInt(stats.total || 0),
        wins: parseInt(stats.wins || 0),
        winRate: stats.total > 0 ? ((stats.wins / stats.total) * 100).toFixed(1) : '0',
        avgPnl: parseFloat(stats.avg_pnl || 0).toFixed(2),
        totalPnl: parseFloat(stats.total_pnl || 0).toFixed(2),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/bazaar/trades — Bazaar 链上交易历史
router.get('/trades', async (req, res) => {
  try {
    const trades = BazaarOrchestrator.getTradeHistory();
    res.json({ trades, total: trades.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/bazaar/outcome — 交易结果反馈
router.post('/outcome', async (req, res) => {
  try {
    const { symbol, tradeId, directionCorrect, pnlPct } = req.body;
    const result = await BazaarOrchestrator.reportOutcome(symbol, tradeId, directionCorrect, pnlPct);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
