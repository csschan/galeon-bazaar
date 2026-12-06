/**
 * ENSAgentRegistry
 * ENSv2 subname 注册与解析
 * 每个 Bazaar intelligence agent 注册为 <name>.galeon.eth subname
 * Text records 存储: capability / trustLevel / x402Endpoint / accuracy
 */

const { createPublicClient, createWalletClient, http } = require('viem');
const { sepolia } = require('viem/chains');
const { privateKeyToAccount } = require('viem/accounts');

const ENS_PARENT = process.env.ENS_PARENT_NAME || 'galeon.eth';
const ENS_RPC = process.env.ENS_REGISTRY_RPC || 'https://rpc.sepolia.org';

let _publicClient = null;
let _walletClient = null;

// 本地缓存（ENS 读取慢，hackathon demo 用缓存加速）
const _agentCache = new Map();

function _getPublicClient() {
  if (!_publicClient) {
    _publicClient = createPublicClient({
      chain: sepolia,
      transport: http(ENS_RPC),
    });
  }
  return _publicClient;
}

function _getWalletClient() {
  if (!_walletClient) {
    const key = process.env.ENS_DEPLOYER_PRIVATE_KEY;
    if (!key) throw new Error('[ENS] ENS_DEPLOYER_PRIVATE_KEY not set');
    const account = privateKeyToAccount(key);
    _walletClient = createWalletClient({
      account,
      chain: sepolia,
      transport: http(ENS_RPC),
    });
  }
  return _walletClient;
}

class ENSAgentRegistry {

  /**
   * 注册一个 Agent 为 ENS subname（本地缓存 + 链上写入）
   * @param {string} subname - 如 'oi-tracker'
   * @param {object} metadata - { capability, trustLevel, endpoint, accuracy30d }
   */
  async registerAgent(subname, metadata) {
    const fullName = `${subname}.${ENS_PARENT}`;

    // 本地缓存
    _agentCache.set(subname, {
      name: fullName,
      subname,
      ...metadata,
      registeredAt: Date.now(),
    });

    // 链上写入 ENSv2 text records（best-effort，失败不阻塞）
    try {
      await this._setTextRecords(fullName, {
        'capability': metadata.capability || '',
        'trustLevel': metadata.trustLevel || 'PROBATION',
        'x402Endpoint': metadata.endpoint || '',
        'accuracy': String(metadata.accuracy30d || 0),
        'description': `Galeon Bazaar intelligence: ${metadata.capability}`,
      });
      console.log(`[ENS] Registered ${fullName} on-chain`);
    } catch (err) {
      console.warn(`[ENS] On-chain registration failed for ${fullName}: ${err.message}`);
      console.warn('[ENS] Using local cache only (chain write can be retried)');
    }

    return { fullName, subname, ...metadata };
  }

  /**
   * 解析所有已注册的 Agent（从缓存 + 链上）
   * @returns {Array<{ name, subname, capability, trustLevel, endpoint, accuracy30d }>}
   */
  async resolveAgents() {
    // hackathon: 返回本地缓存（链上枚举 subnames 需要 Subgraph，太慢）
    const agents = Array.from(_agentCache.values())
      .sort((a, b) => (b.accuracy30d || 0) - (a.accuracy30d || 0));
    return agents;
  }

  /**
   * 通过 ENS 名称解析单个 Agent 的 text records
   */
  async resolveAgent(fullName) {
    try {
      const client = _getPublicClient();
      const ensjs = await import('@ensdomains/ensjs');
      const records = await ensjs.getTextRecord(client, { name: fullName, key: 'capability' });
      return records;
    } catch (err) {
      // Fallback to cache
      const subname = fullName.replace(`.${ENS_PARENT}`, '');
      return _agentCache.get(subname) || null;
    }
  }

  /**
   * 更新 Agent 的准确率（HCS outcome 后调用）
   */
  async updateAccuracy(subname, newAccuracy) {
    const cached = _agentCache.get(subname);
    if (cached) {
      cached.accuracy30d = newAccuracy;
      cached.updatedAt = Date.now();
    }

    // 链上更新（best-effort）
    try {
      const fullName = `${subname}.${ENS_PARENT}`;
      await this._setTextRecords(fullName, { 'accuracy': String(newAccuracy.toFixed(4)) });
    } catch (err) {
      console.warn(`[ENS] Accuracy update failed for ${subname}: ${err.message}`);
    }
  }

  /**
   * 写入 ENS text records
   */
  async _setTextRecords(name, records) {
    // ENSv2 text record 写入需要 ensjs v4+
    // hackathon scope: 链上写入是 best-effort
    const client = _getWalletClient();
    const ensjs = await import('@ensdomains/ensjs');

    for (const [key, value] of Object.entries(records)) {
      await ensjs.setTextRecord(client, { name, key, value });
    }
  }

  /**
   * 获取已注册的 Agent 数量
   */
  getRegisteredCount() {
    return _agentCache.size;
  }

  /**
   * 获取本地缓存中的所有 Agent（同步方法，前端快速查询）
   */
  getCachedAgents() {
    return Array.from(_agentCache.values());
  }
}

module.exports = new ENSAgentRegistry();
