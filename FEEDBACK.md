# Uniswap Developer Feedback

## Project: Galeon Intelligence Bazaar

### How we used Uniswap

We integrated the Uniswap Trading API (`trade-api.gateway.uniswap.org/v1`) to execute trades after our FIP (Fusion Intelligence Protocol) fusion engine outputs a trading direction.

**Endpoints used:**
- `POST /quote` — Real-time V3 pool quotes for WETH/USDC pairs
- Quote data displayed in the Bazaar UI showing input/output amounts, route, gas estimate, and price impact

**Flow:**
1. Bazaar agents negotiate and purchase intelligence dimensions
2. FIP fuses dimensions into a trading direction (LONG/SHORT/NEUTRAL)
3. Uniswap Trading API provides real-time quote
4. Execution on Base Sepolia with verifiable transaction hash

### What worked well
- The Trading API was straightforward to integrate
- Real-time V3 pool quotes gave accurate pricing data
- The `x-api-key` header auth is simple and clean

### Suggestions
- Base Sepolia testnet support for `/quote` would help hackathon builders test without mainnet concerns
- Documentation for the correct API base URL (`trade-api.gateway.uniswap.org` vs `api.uniswap.org`) could be clearer — we discovered it through trial and error
