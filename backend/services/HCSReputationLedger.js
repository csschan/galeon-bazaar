/**
 * HCSReputationLedger
 * Hedera Consensus Service 信誉记录：
 *   - 谈判收据（agentName, skill, agreedPrice, rounds）
 *   - 交易结果（agentName, skill, directionCorrect, pnlPct）
 *   - 从 Mirror Node 读历史 → 计算 Agent 准确率
 */

const { TopicCreateTransaction, TopicMessageSubmitTransaction, TopicId } = require('@hashgraph/sdk');
const axios = require('axios');
const { getClient } = require('./HederaClientService');

const MIRROR_BASE = 'https://testnet.mirrornode.hedera.com';

class HCSReputationLedger {
  constructor() {
    this.topicId = null;
    this._initialized = false;
  }

  async init() {
    if (this._initialized) return;

    const envTopic = process.env.HEDERA_HCS_TOPIC_ID;
    if (envTopic) {
      this.topicId = TopicId.fromString(envTopic);
      console.log(`[HCS] Using existing topic: ${envTopic}`);
    } else {
      const client = getClient();
      const tx = await new TopicCreateTransaction()
        .setSubmitKey(client.operatorPublicKey)
        .setTopicMemo('Galeon Intelligence Bazaar Reputation')
        .execute(client);
      const receipt = await tx.getReceipt(client);
      this.topicId = receipt.topicId;
      console.log(`[HCS] Created new topic: ${this.topicId.toString()}`);
      console.log(`[HCS] Set HEDERA_HCS_TOPIC_ID=${this.topicId.toString()} in .env`);
    }
    this._initialized = true;
  }

  async recordNegotiation({ agentName, skill, agreedPrice, rounds, buyerOffer, sellerAsk }) {
    await this.init();
    const msg = {
      type: 'NEGOTIATION_RECEIPT',
      ts: Date.now(),
      agentName,
      skill,
      agreedPrice,
      rounds,
      buyerOffer,
      sellerAsk,
    };
    return this._submit(msg);
  }

  async recordOutcome({ agentName, skill, tradeId, symbol, directionCorrect, pnlPct }) {
    await this.init();
    const msg = {
      type: 'OUTCOME_RECORD',
      ts: Date.now(),
      agentName,
      skill,
      tradeId,
      symbol,
      directionCorrect,
      pnlPct: parseFloat(pnlPct?.toFixed(4) || '0'),
    };
    return this._submit(msg);
  }

  async _submit(msg) {
    try {
      const client = getClient();
      const tx = await new TopicMessageSubmitTransaction()
        .setTopicId(this.topicId)
        .setMessage(JSON.stringify(msg))
        .execute(client);
      const receipt = await tx.getReceipt(client);
      const seqNum = receipt.topicSequenceNumber?.toString();
      console.log(`[HCS] Submitted ${msg.type} seq=${seqNum}`);
      return {
        topicId: this.topicId.toString(),
        sequenceNumber: seqNum,
        txId: tx.transactionId?.toString(),
      };
    } catch (err) {
      console.error('[HCS] Submit failed:', err.message);
      return null;
    }
  }

  /**
   * 从 Mirror Node 读取 Agent 的所有 OUTCOME_RECORD，计算准确率
   */
  async getAgentAccuracy(agentName) {
    await this.init();
    try {
      const url = `${MIRROR_BASE}/api/v1/topics/${this.topicId.toString()}/messages?limit=100&order=desc`;
      const res = await axios.get(url, { timeout: 10000 });
      const messages = (res.data?.messages || [])
        .map(m => {
          try { return JSON.parse(Buffer.from(m.message, 'base64').toString()); }
          catch { return null; }
        })
        .filter(m => m && m.type === 'OUTCOME_RECORD' && m.agentName === agentName);

      if (messages.length === 0) return { accuracy: null, total: 0 };

      const correct = messages.filter(m => m.directionCorrect).length;
      return {
        accuracy: parseFloat((correct / messages.length).toFixed(4)),
        total: messages.length,
        correct,
        avgPnl: parseFloat((messages.reduce((s, m) => s + (m.pnlPct || 0), 0) / messages.length).toFixed(4)),
      };
    } catch (err) {
      console.error('[HCS] Mirror read failed:', err.message);
      return { accuracy: null, total: 0 };
    }
  }

  /**
   * 读取最近的谈判记录（前端展示用）
   */
  async getRecentNegotiations(limit = 10) {
    await this.init();
    try {
      const url = `${MIRROR_BASE}/api/v1/topics/${this.topicId.toString()}/messages?limit=${limit}&order=desc`;
      const res = await axios.get(url, { timeout: 10000 });
      return (res.data?.messages || [])
        .map(m => {
          try {
            const parsed = JSON.parse(Buffer.from(m.message, 'base64').toString());
            parsed._consensusTimestamp = m.consensus_timestamp;
            parsed._sequenceNumber = m.sequence_number;
            return parsed;
          } catch { return null; }
        })
        .filter(m => m && m.type === 'NEGOTIATION_RECEIPT');
    } catch (err) {
      console.error('[HCS] Mirror read failed:', err.message);
      return [];
    }
  }
}

module.exports = new HCSReputationLedger();
