/**
 * HederaPaymentClient
 * x402 买方客户端：自动处理 402 → 签名 Hedera TransferTransaction → 重试 → 返回数据
 */

const { getOperatorId, getOperatorKey } = require('./HederaClientService');

let _client = null;

async function _ensureClient() {
  if (_client) return _client;

  const { x402Client } = await import('@x402/core/client');
  const { createClientHederaSigner } = await import('@x402/hedera');
  const { ExactHederaScheme } = await import('@x402/hedera/exact/client');

  const signer = createClientHederaSigner(
    getOperatorId().toString(),
    getOperatorKey(),
    { network: process.env.HEDERA_NETWORK === 'mainnet' ? 'hedera:mainnet' : 'hedera:testnet' }
  );

  _client = new x402Client().register('hedera:*', new ExactHederaScheme(signer));
  console.log('[x402Client] Initialized, operator=' + getOperatorId().toString());
  return _client;
}

/**
 * 付费获取资源（自动处理 402 流程）
 * @param {string} url - x402-gated endpoint
 * @returns {Promise<object>} - parsed JSON response
 */
async function fetchWithPayment(url) {
  const client = await _ensureClient();
  const response = await client.fetch(url);

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`x402 fetch failed: ${response.status} ${text}`);
  }

  return response.json();
}

module.exports = { fetchWithPayment };
