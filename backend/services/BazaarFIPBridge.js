/**
 * BazaarFIPBridge ⭐ 核心接入模块
 *
 * Bazaar 与现有 FIP 管道的唯一接入点。
 * 通过 FIPUserAgentService（管道B）注入信号到 fip_user_signals 表，
 * FIPVoteProvider 自动消费，PaperTradeService:6683 自动应用。
 *
 * 数据流：
 *   x402 维度结果 → BazaarFIPBridge.injectDimension()
 *     → FIPUserAgentService.receiveIntel(pushApiKey, payload)
 *       → FIPSignalValidator（11种异常检测）
 *       → fip_user_signals 表入库
 *       → FIPVoteProvider.getVote() 自动消费
 *       → PaperTradeService 调整杠杆
 */

const FIPUserAgentService = require('../fip/FIPUserAgentService');
const HCSReputationLedger = require('./HCSReputationLedger');
const ENSAgentRegistry = require('./ENSAgentRegistry');

// Bazaar userId: 用于 FIP 注册，所有 Bazaar agent 归属此用户
const BAZAAR_USER_ID = process.env.BAZAAR_FIP_USER_ID || 'bazaar-system';

// 注册过的 Agent 缓存: agentName → { agentId, pushApiKey }
const _registeredAgents = new Map();

class BazaarFIPBridge {

  /**
   * 注册一个 Bazaar Agent 到 FIP UserAgent 系统（PROBATION 起步）
   * 只在首次调用时注册，后续复用 pushApiKey
   *
   * @param {string} agentName - 如 'bazaar-oi-tracker'
   * @param {string} capability - 如 'OI_ANALYSIS'
   * @returns {{ agentId, pushApiKey }}
   */
  async ensureRegistered(agentName, capability) {
    if (_registeredAgents.has(agentName)) {
      return _registeredAgents.get(agentName);
    }

    try {
      const result = await FIPUserAgentService.registerPush(BAZAAR_USER_ID, {
        name: agentName,
        description: `Bazaar x402 intelligence provider: ${capability}`,
        capabilities: [capability],
        targetStrategies: ['stable', 'aggressive'],
        signalValidityMin: 10,
      });

      const record = { agentId: result.agentId, pushApiKey: result.pushApiKey };
      _registeredAgents.set(agentName, record);
      console.log(`[BazaarBridge] Registered ${agentName} → FIP agent ${result.agentId} (PROBATION)`);
      return record;
    } catch (err) {
      // Agent limit reached — 查 DB 找已有的同名 agent 复用
      if (err.message?.includes('Agent limit') || err.message?.includes('limit reached')) {
        console.warn(`[BazaarBridge] Agent limit for ${BAZAAR_USER_ID}, looking up existing...`);
        try {
          const db = require('../../config/database');
          const rows = await new Promise((resolve, reject) => {
            db.query(
              `SELECT agent_id, push_api_key, name FROM fip_user_agents
               WHERE user_id = ? AND name = ? AND trust_state NOT IN ('REVOKED') LIMIT 1`,
              [BAZAAR_USER_ID, agentName],
              (e, r) => e ? reject(e) : resolve(r)
            );
          });
          if (rows && rows.length && rows[0].push_api_key) {
            const record = { agentId: rows[0].agent_id, pushApiKey: rows[0].push_api_key };
            _registeredAgents.set(agentName, record);
            console.log(`[BazaarBridge] Reusing existing ${agentName} → ${record.agentId}`);
            return record;
          }
        } catch (dbErr) {
          console.error(`[BazaarBridge] DB lookup failed:`, dbErr.message);
        }
        return null;
      }
      throw err;
    }
  }

  /**
   * 把 x402 购买到的维度数据注入 FIP 管道
   *
   * @param {string} agentName - 如 'bazaar-oi-tracker'
   * @param {string} symbol - 如 'BTC'
   * @param {object} dimensionResult - { dimension, signal, confidence, reasoning, data }
   * @returns {{ accepted, agentId, trustState? }}
   */
  async injectDimension(agentName, symbol, dimensionResult) {
    const reg = _registeredAgents.get(agentName);
    if (!reg) {
      console.warn(`[BazaarBridge] Agent ${agentName} not registered, skipping injection`);
      return { accepted: false, reason: 'Agent not registered' };
    }

    // 映射 Bazaar signal → FIP direction
    const directionMap = {
      'BULLISH': 'BULLISH', 'LONG': 'BULLISH',
      'BEARISH': 'BEARISH', 'SHORT': 'BEARISH',
      'NEUTRAL': 'NEUTRAL',
    };

    const payload = {
      symbol: symbol.replace(/USDT$/, '').toUpperCase(),
      direction: directionMap[(dimensionResult.signal || '').toUpperCase()] || 'NEUTRAL',
      confidence: Math.min(1, Math.max(0, dimensionResult.confidence || 0)),
      reasoning: (dimensionResult.reasoning || '').slice(0, 500),
      capability: dimensionResult.dimension || 'GENERAL',
      timestamp: new Date().toISOString(),
    };

    const result = await FIPUserAgentService.receiveIntel(reg.pushApiKey, payload);

    if (result.accepted) {
      console.log(`[BazaarBridge] Injected ${agentName}/${symbol}: ${payload.direction} conf=${payload.confidence}`);
    } else {
      console.warn(`[BazaarBridge] Rejected ${agentName}/${symbol}: ${result.reason}`);
    }

    return result;
  }

  /**
   * 交易结果反馈：写 HCS + 更新 ENS accuracy
   */
  async reportOutcome(agentName, symbol, tradeId, directionCorrect, pnlPct) {
    // 1. HCS 链上记录
    const hcsResult = await HCSReputationLedger.recordOutcome({
      agentName,
      skill: agentName.replace('bazaar-', ''),
      tradeId,
      symbol,
      directionCorrect,
      pnlPct,
    }).catch(err => {
      console.warn(`[BazaarBridge] HCS outcome write failed: ${err.message}`);
      return null;
    });

    // 2. 读取最新准确率
    const accuracy = await HCSReputationLedger.getAgentAccuracy(agentName);

    // 3. 更新 ENS text record
    if (accuracy.accuracy !== null) {
      const subname = agentName.replace('bazaar-', '');
      await ENSAgentRegistry.updateAccuracy(subname, accuracy.accuracy).catch(() => {});
    }

    return { hcsResult, accuracy };
  }

  /**
   * 获取所有已注册的 Bazaar Agent 状态
   */
  getRegisteredAgents() {
    return Array.from(_registeredAgents.entries()).map(([name, { agentId }]) => ({
      name,
      agentId,
    }));
  }
}

module.exports = new BazaarFIPBridge();
