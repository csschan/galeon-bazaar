/**
 * A2ANegotiationEngine
 * 买方 Agent（Galeon Brain）主动与卖方 Agent 谈判维度价格
 * 遵循 A2A 协议 JSON-RPC 格式，最多 3 轮议价
 */

const axios = require('axios');
const { v4: uuidv4 } = require('uuid');
const HCSReputationLedger = require('./HCSReputationLedger');

const MAX_ROUNDS = 3;

class A2ANegotiationEngine {

  /**
   * 与单个卖方 Agent 谈判
   * @param {string} agentCardUrl - 卖方 Agent 的 base URL
   * @param {string} skill - 要购买的维度 ID
   * @param {object} agentMeta - { name, accuracy30d, basePrice }
   * @returns {Promise<{ agentName, skill, agreedPrice, rounds, hcsTxId } | null>}
   */
  async negotiate(agentCardUrl, skill, agentMeta) {
    const { name: agentName, accuracy30d = 0.5, basePrice } = agentMeta;
    const fairPrice = this._calculateFairPrice(basePrice, accuracy30d);
    let offer = Math.floor(fairPrice * 0.7);

    const log = (msg) => console.log(`[A2A] ${agentName}/${skill}: ${msg}`);
    log(`starting negotiation, basePrice=${basePrice}, fairPrice=${fairPrice}, opening=${offer}`);

    for (let round = 1; round <= MAX_ROUNDS; round++) {
      try {
        const response = await axios.post(`${agentCardUrl}/a2a`, {
          jsonrpc: '2.0',
          id: uuidv4(),
          method: 'tasks/send',
          params: {
            task: { type: 'negotiate' },
            message: {
              role: 'user',
              parts: [{
                type: 'text',
                skill,
                offer,
                accuracy30d,
                text: `Offering ${offer} tinybar for ${skill}, seller accuracy ${(accuracy30d * 100).toFixed(1)}%`,
              }],
            },
          },
        }, { timeout: 10000 });

        const result = response.data?.result;
        if (!result) {
          log(`round ${round}: no result, aborting`);
          return null;
        }

        if (result.status === 'TASK_STATE_COMPLETED') {
          const agreedPrice = result.agreedPrice || offer;
          log(`DEAL at round ${round}: ${agreedPrice} tinybar`);

          // HCS 存谈判收据
          const hcsResult = await HCSReputationLedger.recordNegotiation({
            agentName,
            skill,
            agreedPrice,
            rounds: round,
            buyerOffer: offer,
            sellerAsk: basePrice,
          });

          return {
            agentName,
            skill,
            agreedPrice,
            rounds: round,
            hcsTxId: hcsResult?.txId || null,
            hcsSeq: hcsResult?.sequenceNumber || null,
          };
        }

        if (result.status === 'TASK_STATE_INPUT_REQUIRED' && result.counterPrice) {
          log(`round ${round}: counter-offer ${result.counterPrice}`);
          // 每轮向对方让步 50%
          offer = Math.floor(offer + (result.counterPrice - offer) * 0.5);
        }

      } catch (err) {
        log(`round ${round} error: ${err.message}`);
        return null;
      }
    }

    log(`no deal after ${MAX_ROUNDS} rounds`);
    return null;
  }

  /**
   * 并发谈判所有所需维度
   * @param {Array<{ agentCardUrl, skill, agentMeta }>} targets
   * @returns {Promise<Deal[]>}
   */
  async negotiateAll(targets) {
    const results = await Promise.allSettled(
      targets.map(t => this.negotiate(t.agentCardUrl, t.skill, t.agentMeta))
    );
    return results
      .filter(r => r.status === 'fulfilled' && r.value)
      .map(r => r.value);
  }

  /**
   * 根据准确率计算合理价格
   * 准确率越高 → 愿意付越多（线性缩放）
   */
  _calculateFairPrice(basePrice, accuracy) {
    const normalizedAccuracy = Math.max(0.3, Math.min(1.0, accuracy));
    return Math.floor(basePrice * (normalizedAccuracy / 0.65));
  }
}

module.exports = new A2ANegotiationEngine();
