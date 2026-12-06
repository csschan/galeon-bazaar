/**
 * UniswapExecutor
 * 通过 Uniswap Trading API 在 Base Sepolia 执行 swap
 * 流程: POST /check_approval → POST /quote → POST /swap → 签名广播
 */

const axios = require('axios');
const { createWalletClient, createPublicClient, http, parseEther, formatEther } = require('viem');
const { baseSepolia } = require('viem/chains');
const { privateKeyToAccount } = require('viem/accounts');

const API_URL = process.env.UNISWAP_API_URL || 'https://trade-api.gateway.uniswap.org/v1';
const API_KEY = process.env.UNISWAP_API_KEY;
const CHAIN_ID = parseInt(process.env.UNISWAP_CHAIN_ID || '84532'); // Base Sepolia

// Demo tokens on Base Sepolia
const TOKENS = {
  WETH: '0x4200000000000000000000000000000000000006',
  USDC: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
};

let _wallet = null;
let _publicClient = null;

function _getWallet() {
  if (_wallet) return _wallet;
  const key = process.env.UNISWAP_EXECUTOR_PRIVATE_KEY;
  if (!key) throw new Error('[Uniswap] UNISWAP_EXECUTOR_PRIVATE_KEY not set');
  const account = privateKeyToAccount(key);
  _wallet = createWalletClient({
    account,
    chain: baseSepolia,
    transport: http(),
  });
  _publicClient = createPublicClient({
    chain: baseSepolia,
    transport: http(),
  });
  return _wallet;
}

function _headers() {
  return {
    'Content-Type': 'application/json',
    'x-api-key': API_KEY || '',
  };
}

class UniswapExecutor {

  /**
   * 检查 token 是否已 approve Permit2
   */
  async checkApproval(tokenIn, amount) {
    const wallet = _getWallet();
    const res = await axios.get(`${API_URL}/check_approval`, {
      params: {
        token: tokenIn,
        amount: amount.toString(),
        walletAddress: wallet.account.address,
        chainId: CHAIN_ID,
      },
      headers: _headers(),
      timeout: 15000,
    });
    return res.data;
  }

  /**
   * 获取 swap 报价
   */
  async getQuote(tokenIn, tokenOut, amount) {
    const wallet = _getWallet();
    const res = await axios.post(`${API_URL}/quote`, {
      tokenIn,
      tokenOut,
      amount: amount.toString(),
      type: 'EXACT_INPUT',
      tokenInChainId: CHAIN_ID,
      tokenOutChainId: CHAIN_ID,
      swapper: wallet.account.address,
      protocols: ['V3', 'V4'],
    }, {
      headers: _headers(),
      timeout: 15000,
    });
    return res.data;
  }

  /**
   * 构建 swap 交易
   */
  async buildSwap(quote) {
    const wallet = _getWallet();
    const res = await axios.post(`${API_URL}/swap`, {
      quote: quote.quote || quote,
      walletAddress: wallet.account.address,
      chainId: CHAIN_ID,
    }, {
      headers: _headers(),
      timeout: 15000,
    });
    return res.data;
  }

  /**
   * 执行完整 swap 流程
   * @param {object} signal - { symbol, direction, confidence }
   * @returns {{ txHash, tokenIn, tokenOut, amountIn, chain }}
   */
  async executeSwap(signal) {
    if (!API_KEY) throw new Error('[Uniswap] UNISWAP_API_KEY not set');

    const wallet = _getWallet();
    const isLong = (signal.direction || '').toUpperCase().includes('LONG') ||
                   (signal.direction || '').toUpperCase().includes('BULLISH');

    // LONG = buy WETH with USDC, SHORT = sell WETH for USDC
    const tokenIn = isLong ? TOKENS.USDC : TOKENS.WETH;
    const tokenOut = isLong ? TOKENS.WETH : TOKENS.USDC;
    const amount = isLong ? '10000000' : '5000000000000000'; // 10 USDC or 0.005 WETH (demo amounts)

    console.log(`[Uniswap] Executing ${isLong ? 'LONG' : 'SHORT'} ${signal.symbol} on Base Sepolia`);

    // 1. Check approval
    const approval = await this.checkApproval(tokenIn, amount);
    if (approval.approval) {
      console.log('[Uniswap] Sending approval tx...');
      const approveTx = await wallet.sendTransaction({
        to: approval.approval.to,
        data: approval.approval.data,
        value: 0n,
      });
      await _publicClient.waitForTransactionReceipt({ hash: approveTx });
      console.log(`[Uniswap] Approval confirmed: ${approveTx}`);
    }

    // 2. Get quote
    const quote = await this.getQuote(tokenIn, tokenOut, amount);
    console.log(`[Uniswap] Quote received, output: ${quote.quote?.amountOut || 'N/A'}`);

    // 3. Build swap tx
    const swapData = await this.buildSwap(quote);

    // 4. Sign and broadcast
    const txHash = await wallet.sendTransaction({
      to: swapData.to || swapData.tx?.to,
      data: swapData.data || swapData.tx?.data,
      value: BigInt(swapData.value || swapData.tx?.value || '0'),
    });

    console.log(`[Uniswap] Swap tx: ${txHash}`);

    // 5. Wait for confirmation
    const receipt = await _publicClient.waitForTransactionReceipt({ hash: txHash });

    return {
      txHash,
      status: receipt.status === 'success' ? 'confirmed' : 'failed',
      tokenIn,
      tokenOut,
      amountIn: amount,
      chain: `base-sepolia (${CHAIN_ID})`,
      blockNumber: receipt.blockNumber?.toString(),
    };
  }

  /**
   * 获取钱包地址和余额（前端展示用）
   */
  async getWalletInfo() {
    try {
      const wallet = _getWallet();
      const balance = await _publicClient.getBalance({ address: wallet.account.address });
      return {
        address: wallet.account.address,
        chain: 'base-sepolia',
        balanceETH: formatEther(balance),
      };
    } catch (err) {
      return { error: err.message };
    }
  }
}

module.exports = new UniswapExecutor();
