/**
 * HederaClientService
 * Hedera testnet Client 单例，供 Bazaar 所有模块共享
 */

const { Client, AccountId, PrivateKey } = require('@hashgraph/sdk');

let _client = null;
let _operatorId = null;
let _operatorKey = null;

function getClient() {
  if (_client) return _client;

  const id = process.env.HEDERA_OPERATOR_ID;
  const key = process.env.HEDERA_OPERATOR_KEY;
  if (!id || !key) throw new Error('[HederaClient] Missing HEDERA_OPERATOR_ID or HEDERA_OPERATOR_KEY');

  _operatorId = AccountId.fromString(id);
  _operatorKey = PrivateKey.fromStringECDSA(key);
  _client = Client.forTestnet().setOperator(_operatorId, _operatorKey);

  if (process.env.HEDERA_NETWORK === 'mainnet') {
    _client = Client.forMainnet().setOperator(_operatorId, _operatorKey);
  }

  console.log(`[HederaClient] Initialized for ${process.env.HEDERA_NETWORK || 'testnet'}, operator=${id}`);
  return _client;
}

function getOperatorId() {
  if (!_operatorId) getClient();
  return _operatorId;
}

function getOperatorKey() {
  if (!_operatorKey) getClient();
  return _operatorKey;
}

module.exports = { getClient, getOperatorId, getOperatorKey };
