const API_BASE = process.env.REACT_APP_API_URL || '';

export async function fetchBazaarAgents() {
  const res = await fetch(`${API_BASE}/bazaar/agents`);
  return res.json();
}

export async function fetchNegotiations(limit = 10) {
  const res = await fetch(`${API_BASE}/bazaar/negotiations?limit=${limit}`);
  return res.json();
}

export async function fetchReputation(agentName: string) {
  const res = await fetch(`${API_BASE}/bazaar/reputation/${agentName}`);
  return res.json();
}

export async function fetchWalletInfo() {
  const res = await fetch(`${API_BASE}/bazaar/wallet`);
  return res.json();
}

export async function runDemo(symbol = 'BTC') {
  const res = await fetch(`${API_BASE}/bazaar/demo/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbol }),
  });
  return res.json();
}

export async function reportOutcome(data: { symbol: string; tradeId: string; directionCorrect: boolean; pnlPct: number }) {
  const res = await fetch(`${API_BASE}/bazaar/outcome`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return res.json();
}
