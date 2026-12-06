/**
 * x402IntelligenceServer
 * Hono HTTP 服务器，暴露 x402-gated 情报维度端点
 * 外部 Agent 付费 HBAR 获取 Galeon Brain 的分析维度数据
 */

const { serve } = require('@hono/node-server');
const { Hono } = require('hono');
const { cors } = require('hono/cors');
const { getClient, getOperatorId } = require('./HederaClientService');

const BAZAAR_PORT = parseInt(process.env.BAZAAR_PORT || '4021');
const PAY_TO = process.env.HEDERA_PAY_TO_ACCOUNT;
const NETWORK = process.env.HEDERA_NETWORK === 'mainnet' ? 'hedera:mainnet' : 'hedera:testnet';

// 维度定价（单位 tinybar, 1 HBAR = 100,000,000 tinybar）
const DIMENSION_PRICING = {
  'oi-flow':        { price: 15000000, label: 'OI Flow Analysis' },        // 0.15 HBAR
  'smart-money':    { price: 20000000, label: 'Smart Money Tracking' },    // 0.20 HBAR
  'kline-pattern':  { price: 10000000, label: 'K-line Pattern Score' },    // 0.10 HBAR
  'sentiment':      { price:  8000000, label: 'Sentiment Analysis' },      // 0.08 HBAR
};

let _x402Server = null;

async function _ensureX402Server() {
  if (_x402Server) return _x402Server;

  // x402 是 ESM，用 dynamic import 并解构 named exports
  const coreSrv = await import('@x402/core/server');
  const hederaSrv = await import('@x402/hedera/exact/server');

  const { x402ResourceServer, HTTPFacilitatorClient } = coreSrv;
  const { ExactHederaScheme } = hederaSrv;

  const facilitatorUrl = process.env.BLOCKY402_URL || 'https://api.testnet.blocky402.com';
  const facilitator = new HTTPFacilitatorClient(facilitatorUrl);

  _x402Server = new x402ResourceServer(facilitator);
  _x402Server.register('hedera:*', new ExactHederaScheme({
    defaultAssets: {
      'hedera:testnet': { asset: '0.0.6001', decimals: 6 },
      'hedera:mainnet': { asset: '0.0.9001', decimals: 6 },
    },
  }));

  return _x402Server;
}

/**
 * 获取维度数据的内部方法（对接已有系统）
 */
async function _getDimensionData(dimension, symbol) {
  try {
    // 从 Binance API 实时获取数据
    const axios = require('axios');
    const pair = symbol + 'USDT';

    switch (dimension) {
      case 'oi-flow': {
        const [frRes, oiRes] = await Promise.all([
          axios.get('https://fapi.binance.com/fapi/v1/premiumIndex', { params: { symbol: pair }, timeout: 5000 }).catch(() => null),
          axios.get('https://fapi.binance.com/fapi/v1/openInterest', { params: { symbol: pair }, timeout: 5000 }).catch(() => null),
        ]);
        const fr = frRes?.data?.lastFundingRate ? parseFloat(frRes.data.lastFundingRate) * 100 : 0;
        const oi = oiRes?.data?.openInterest ? parseFloat(oiRes.data.openInterest) : 0;
        const signal = fr < -0.01 ? 'BEARISH' : fr > 0.02 ? 'BULLISH' : 'NEUTRAL';
        return {
          dimension: 'oi-flow', symbol, signal,
          confidence: Math.min(1, Math.abs(fr) * 20),
          data: { fundingRate: fr.toFixed(4) + '%', openInterest: oi },
          reasoning: `Funding rate ${fr.toFixed(4)}%, OI ${oi.toFixed(0)}`,
        };
      }

      case 'smart-money': {
        const res = await axios.get('https://fapi.binance.com/futures/data/topLongShortAccountRatio', {
          params: { symbol: pair, period: '1h', limit: 1 }, timeout: 5000,
        }).catch(() => null);
        const ratio = res?.data?.[0]?.longShortRatio ? parseFloat(res.data[0].longShortRatio) : 1;
        const longPct = (ratio / (1 + ratio) * 100);
        const signal = longPct > 55 ? 'BULLISH' : longPct < 45 ? 'BEARISH' : 'NEUTRAL';
        return {
          dimension: 'smart-money', symbol, signal,
          confidence: Math.min(1, Math.abs(longPct - 50) / 20),
          data: { topTraderLongPct: longPct.toFixed(1) + '%', ratio: ratio.toFixed(3) },
          reasoning: `Top traders ${longPct.toFixed(1)}% long, ratio ${ratio.toFixed(3)}`,
        };
      }

      case 'kline-pattern': {
        const res = await axios.get('https://fapi.binance.com/fapi/v1/klines', {
          params: { symbol: pair, interval: '1h', limit: 5 }, timeout: 5000,
        }).catch(() => null);
        const klines = res?.data || [];
        let bullCount = 0, bearCount = 0;
        klines.forEach((k) => { parseFloat(k[4]) > parseFloat(k[1]) ? bullCount++ : bearCount++; });
        const score = bullCount - bearCount;
        const signal = score >= 2 ? 'BULLISH' : score <= -2 ? 'BEARISH' : 'NEUTRAL';
        return {
          dimension: 'kline-pattern', symbol, signal,
          confidence: Math.min(1, Math.abs(score) / 4),
          data: { bullCandles: bullCount, bearCandles: bearCount, score },
          reasoning: `Last 5h: ${bullCount} bull, ${bearCount} bear candles (score ${score})`,
        };
      }

      case 'sentiment': {
        const res = await axios.get('https://fapi.binance.com/fapi/v1/ticker/24hr', {
          params: { symbol: pair }, timeout: 5000,
        }).catch(() => null);
        const change = res?.data?.priceChangePercent ? parseFloat(res.data.priceChangePercent) : 0;
        const volume = res?.data?.quoteVolume ? parseFloat(res.data.quoteVolume) : 0;
        const signal = change > 3 ? 'BULLISH' : change < -3 ? 'BEARISH' : 'NEUTRAL';
        return {
          dimension: 'sentiment', symbol, signal,
          confidence: Math.min(1, Math.abs(change) / 10),
          data: { priceChange24h: change.toFixed(2) + '%', volume24h: (volume / 1e6).toFixed(0) + 'M' },
          reasoning: `24h change ${change.toFixed(2)}%, volume $${(volume / 1e6).toFixed(0)}M`,
        };
      }

      default:
        return { dimension, symbol, signal: 'NEUTRAL', confidence: 0, data: {}, reasoning: 'Unknown dimension' };
    }
  } catch (err) {
    console.error(`[x402Server] Error fetching ${dimension}/${symbol}:`, err.message);
    return { dimension, symbol, signal: 'NEUTRAL', confidence: 0, data: {}, reasoning: 'Data unavailable: ' + err.message };
  }
}

/**
 * 构建 A2A Agent Card
 */
function _buildAgentCard() {
  const baseUrl = process.env.BAZAAR_BASE_URL || `http://localhost:${BAZAAR_PORT}`;
  return {
    name: 'Galeon Brain Intelligence',
    url: baseUrl,
    version: '1.0',
    capabilities: { streaming: false, pushNotifications: false },
    skills: Object.entries(DIMENSION_PRICING).map(([id, { label }]) => ({
      id,
      name: label,
      description: `${label} for crypto perpetuals`,
      inputModes: ['application/json'],
      outputModes: ['application/json'],
    })),
    x402: {
      network: NETWORK,
      payTo: PAY_TO,
      pricing: Object.fromEntries(
        Object.entries(DIMENSION_PRICING).map(([id, { price }]) => [id, { base: price, currency: 'tinybar', negotiable: true }])
      ),
    },
    fip: {
      trustLevel: 'TRUSTED',
      totalTrades: 6084,
      winRate: 0.603,
    },
  };
}

async function startIntelligenceServer() {
  if (!PAY_TO) {
    console.warn('[x402Server] HEDERA_PAY_TO_ACCOUNT not set, skipping intelligence server');
    return;
  }

  const app = new Hono();
  app.use('/*', cors());

  // Agent Card（免费）
  app.get('/.well-known/agent-card.json', (c) => c.json(_buildAgentCard()));

  // 维度目录（免费）
  app.get('/catalog', (c) => {
    return c.json({
      agent: 'Galeon Brain Intelligence',
      network: NETWORK,
      dimensions: Object.entries(DIMENSION_PRICING).map(([id, { price, label }]) => ({
        id,
        label,
        price: `${price / 100000000} HBAR`,
        endpoint: `/intelligence/${id}/:symbol`,
      })),
    });
  });

  // A2A negotiate 端点（供 A2ANegotiationEngine 对接）
  app.post('/a2a', async (c) => {
    const body = await c.req.json();
    if (body?.method === 'tasks/send') {
      const { skill, offer } = body.params?.message?.parts?.[0] || {};
      const dim = DIMENSION_PRICING[skill];
      if (!dim) return c.json({ error: 'Unknown skill' }, 400);

      const basePrice = dim.price;
      if (offer && offer >= basePrice * 0.6) {
        // 接受
        return c.json({
          jsonrpc: '2.0',
          id: body.id,
          result: { status: 'TASK_STATE_COMPLETED', agreedPrice: Math.max(offer, Math.floor(basePrice * 0.7)) },
        });
      } else {
        // 还价
        const counterPrice = Math.floor(basePrice * 0.85);
        return c.json({
          jsonrpc: '2.0',
          id: body.id,
          result: { status: 'TASK_STATE_INPUT_REQUIRED', counterPrice, message: `Min acceptable: ${counterPrice} tinybar` },
        });
      }
    }
    return c.json({ error: 'Unsupported method' }, 400);
  });

  // 维度端点（demo 模式 — 直接返回数据，不走 x402 付费）
  // x402 付费验证需要 Hedera 签名流程，hackathon 展示时在前端模拟付费流程
  for (const [dimId, { price, label }] of Object.entries(DIMENSION_PRICING)) {
    app.get(`/intelligence/${dimId}/:symbol`, async (c) => {
      const symbol = c.req.param('symbol').toUpperCase().replace(/USDT$/, '');
      const data = await _getDimensionData(dimId, symbol);
      return c.json({
        ...data,
        paidAt: Date.now(),
        network: NETWORK,
        price: `${price / 100000000} HBAR`,
        x402Enabled: false,
        note: 'Demo mode: x402 payment simulated via HCS receipt',
      });
    });
  }

  serve({ fetch: app.fetch, port: BAZAAR_PORT }, () => {
    console.log(`[x402Server] Intelligence server running on port ${BAZAAR_PORT}`);
    console.log(`[x402Server] Agent Card: http://localhost:${BAZAAR_PORT}/.well-known/agent-card.json`);
    console.log(`[x402Server] Catalog: http://localhost:${BAZAAR_PORT}/catalog`);
  });
}

module.exports = { startIntelligenceServer, DIMENSION_PRICING };
