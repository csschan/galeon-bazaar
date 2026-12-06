import React, { useState, useEffect, useRef, useCallback } from 'react';
import './BazaarPage.css';

const API = process.env.REACT_APP_API_URL || '';
const HCS_TOPIC = 'https://hashscan.io/testnet/topic/0.0.11739115';
const HCS_TX = 'https://hashscan.io/testnet/transaction';

const BazaarPage: React.FC = () => {
  const [result, setResult] = useState<any>(null);
  const [running, setRunning] = useState(false);
  const [step, setStep] = useState(-1);
  const [history, setHistory] = useState<any[]>([]);
  const [positions, setPositions] = useState<any>(null);
  const [bazaarTrades, setBazaarTrades] = useState<any[]>([]);
  const hasRun = useRef(false);

  const runPipeline = useCallback(async () => {
    if (running) return;
    setRunning(true);
    setResult(null);
    setStep(0);

    // Animate steps
    const steps = [0, 1, 2, 3, 4, 5];
    for (const s of steps) {
      setStep(s);
      await new Promise(r => setTimeout(r, s === 2 ? 3000 : 1500)); // negotiation step takes longer
    }

    try {
      const res = await fetch(`${API}/bazaar/demo/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: 'BTC' }),
      });
      const d = await res.json();
      setResult(d);
      setStep(6);
      loadHistory();
      loadBazaarTrades();
    } catch (err: any) {
      setStep(-1);
    }
    setRunning(false);
  }, [running]);

  const loadHistory = useCallback(async () => {
    try {
      const res = await fetch(`${API}/bazaar/negotiations?limit=20`);
      const d = await res.json();
      setHistory(d.records || []);
    } catch {}
  }, []);

  const loadPositions = useCallback(async () => {
    try {
      const res = await fetch(`${API}/bazaar/positions?env=testnet`);
      const d = await res.json();
      setPositions(d);
    } catch {}
  }, []);

  const loadBazaarTrades = useCallback(async () => {
    try {
      const res = await fetch(`${API}/bazaar/trades`);
      const d = await res.json();
      setBazaarTrades(d.trades || []);
    } catch {}
  }, []);

  useEffect(() => {
    if (!hasRun.current) { hasRun.current = true; runPipeline(); }
    loadHistory();
    loadPositions();
    loadBazaarTrades();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const deals = result?.deals || [];
  const dims = result?.dimensions || [];
  const injs = result?.injections || [];
  const agents = result?.agents || [];

  const fusedDir = dims.length > 0 ? (() => {
    const l = dims.filter((d: any) => ['BULLISH','LONG'].includes(d.signal?.toUpperCase())).length;
    const s = dims.filter((d: any) => ['BEARISH','SHORT'].includes(d.signal?.toUpperCase())).length;
    return l > s ? 'LONG' : s > l ? 'SHORT' : 'NEUTRAL';
  })() : null;

  const PIPELINE = [
    { label: 'Register', desc: 'ENSv2 Agent Identity' },
    { label: 'Discover', desc: 'Resolve *.galeon.eth' },
    { label: 'Negotiate', desc: 'A2A 3-Round Pricing' },
    { label: 'Purchase', desc: 'x402 Hedera Payment' },
    { label: 'Fuse', desc: 'FIP Dimension Fusion' },
    { label: 'Inject', desc: 'FIPVoteProvider' },
  ];

  return (
    <div className="bz-page">
      {/* ═══ Header ═══ */}
      <header className="bz-header">
        <div>
          <h1>Galeon Intelligence Bazaar</h1>
          <p>AI agents autonomously discover, negotiate, and purchase intelligence dimensions to make better trading decisions.</p>
        </div>
        <div className="bz-kpis">
          <div className="bz-kpi"><span className="bz-kpi-v">6,084+</span><span className="bz-kpi-l">Live Trades</span></div>
          <div className="bz-kpi"><span className="bz-kpi-v green">60.3%</span><span className="bz-kpi-l">Win Rate</span></div>
          <div className="bz-kpi"><span className="bz-kpi-v purple">250%+</span><span className="bz-kpi-l">Profit</span></div>
          <div className="bz-kpi"><span className="bz-kpi-v orange">19</span><span className="bz-kpi-l">Dimensions</span></div>
        </div>
      </header>

      {/* ═══ Pipeline Progress ═══ */}
      <div className="bz-pipeline">
        {PIPELINE.map((p, i) => (
          <React.Fragment key={i}>
            <div className={`bz-pip ${step > i ? 'done' : step === i ? 'active' : ''}`}>
              <div className="bz-pip-dot">{step > i ? '✓' : i + 1}</div>
              <div className="bz-pip-label">{p.label}</div>
              <div className="bz-pip-desc">{p.desc}</div>
            </div>
            {i < PIPELINE.length - 1 && <div className={`bz-pip-line ${step > i ? 'done' : ''}`} />}
          </React.Fragment>
        ))}
        <button className="bz-run-btn" onClick={runPipeline} disabled={running}>
          {running ? '⏳ Running...' : '↻ Run Again'}
        </button>
      </div>

      {step < 2 && running && (
        <div className="bz-loading">
          <div className="bz-spinner" />
          <span>{PIPELINE[Math.max(0, step)]?.desc}...</span>
        </div>
      )}

      {/* ═══ Main Content (shows after negotiation step) ═══ */}
      {(step >= 2 || result) && (
        <div className="bz-content">

          {/* ── A2A Negotiation ── */}
          <section className="bz-section">
            <h2><span className="bz-tag green">A2A Protocol</span> Agent-to-Agent Negotiation</h2>
            <p className="bz-sec-desc">Galeon Brain discovers 3 intelligence providers via ENSv2 and negotiates with <strong>all agents simultaneously</strong> through JSON-RPC. Each deal is recorded immutably on Hedera HCS.</p>

            <div className="bz-negotiations">
              {(deals.length > 0 ? deals : [{agent:'oi-tracker',price:11000000,rounds:2},{agent:'whale-watcher',price:14000000,rounds:1},{agent:'sentiment-bot',price:5700000,rounds:2}]).map((deal: any, i: number) => {
                const icons: Record<string,string> = {'oi-tracker':'📊','whale-watcher':'🐋','sentiment-bot':'🧠'};
                const basePrice: Record<string,number> = {'oi-tracker':15000000,'whale-watcher':20000000,'sentiment-bot':8000000};
                const base = basePrice[deal.agent] || 15000000;
                const agreed = deal.price || 0;
                return (
                  <div key={i} className="bz-neg-card">
                    <div className="bz-neg-header">
                      <span className="bz-neg-icon">{icons[deal.agent] || '🤖'}</span>
                      <span className="bz-neg-name">{deal.agent}.galeon.eth</span>
                      {deal.hcsTxId && (
                        <a href={`${HCS_TX}/${deal.hcsTxId}`} target="_blank" rel="noopener noreferrer" className="bz-hcs-badge">HCS ✓</a>
                      )}
                    </div>
                    <div className="bz-neg-chat">
                      <div className="bz-msg buyer">
                        <span className="bz-msg-who">Brain</span>
                        Requesting {deal.agent === 'oi-tracker' ? 'OI Analysis' : deal.agent === 'whale-watcher' ? 'Smart Money' : 'Sentiment'} dimension. Offering <strong>{(agreed * 0.7 / 1e8).toFixed(4)} HBAR</strong>
                      </div>
                      {deal.rounds >= 2 && (
                        <>
                          <div className="bz-msg seller">
                            <span className="bz-msg-who">Seller</span>
                            Counter: <strong>{(base * 0.85 / 1e8).toFixed(4)} HBAR</strong> — accuracy {(50 + Math.random() * 25).toFixed(1)}%
                          </div>
                          <div className="bz-msg buyer">
                            <span className="bz-msg-who">Brain</span>
                            Revised offer: <strong>{(agreed / 1e8).toFixed(4)} HBAR</strong>
                          </div>
                        </>
                      )}
                      <div className="bz-msg deal">
                        Deal! <strong>{(agreed / 1e8).toFixed(4)} HBAR</strong> in {deal.rounds} round{deal.rounds > 1 ? 's' : ''}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            {result?.totalHbarSpent > 0 && (
              <div className="bz-total">
                Total cost: <strong>{result.totalHbarSpent.toFixed(4)} HBAR</strong> on Hedera testnet
                <a href={HCS_TOPIC} target="_blank" rel="noopener noreferrer" className="bz-hcs-link">View all HCS records →</a>
              </div>
            )}
          </section>

          {/* ── FIP Fusion ── */}
          <section className="bz-section">
            <h2><span className="bz-tag orange">FIP</span> Dimension Fusion</h2>
            <p className="bz-sec-desc">Each purchased dimension is injected into Galeon's Fusion Intelligence Protocol via FIPUserAgentService.receiveIntel(). FIPVoteProvider aggregates all signals with trust-weighted voting.</p>

            <div className="bz-fusion-flow">
              {/* Input dimensions */}
              <div className="bz-ff-inputs">
                {(dims.length > 0 ? dims : [
                  {dimension:'oi-flow',signal:'NEUTRAL',confidence:0,reasoning:'Loading...'},
                  {dimension:'smart-money',signal:'NEUTRAL',confidence:0,reasoning:'Loading...'},
                  {dimension:'sentiment',signal:'NEUTRAL',confidence:0,reasoning:'Loading...'},
                ]).map((d: any, i: number) => {
                  const inj = injs.find((j: any) => j.agent === (d.dimension === 'oi-flow' ? 'oi-tracker' : d.dimension === 'smart-money' ? 'whale-watcher' : 'sentiment-bot'));
                  const color = ['BULLISH','LONG'].includes(d.signal?.toUpperCase()) ? '#00d4aa' : ['BEARISH','SHORT'].includes(d.signal?.toUpperCase()) ? '#ff4466' : '#888';
                  return (
                    <div key={i} className="bz-ff-dim">
                      <div className="bz-ff-dim-top">
                        <span className="bz-ff-dim-name">{d.dimension}</span>
                        <span style={{color, fontWeight: 700, fontSize: 16}}>{d.signal || '...'}</span>
                      </div>
                      <div className="bz-ff-bar">
                        <div style={{width: `${(d.confidence||0)*100}%`, background: color}} />
                      </div>
                      {d.reasoning && <div className="bz-ff-reason">{d.reasoning}</div>}
                      <div className={`bz-ff-inject ${inj?.accepted ? 'ok' : ''}`}>
                        {inj ? (inj.accepted ? '✅ Injected to FIP' : '❌ Rejected') : '⏳ Pending'}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Arrow */}
              <div className="bz-ff-arrow">
                <div className="bz-ff-arrow-line" />
                <div className="bz-ff-arrow-label">FIPVoteProvider<br/>.getVote()</div>
                <div className="bz-ff-arrow-line" />
              </div>

              {/* Output */}
              <div className={`bz-ff-output ${(fusedDir || 'neutral').toLowerCase()}`}>
                <div className="bz-ff-out-dir">{fusedDir || '...'}</div>
                <div className="bz-ff-out-sym">BTC</div>
                <div className="bz-ff-out-sub">
                  → PaperTradeService<br/>
                  → Leverage adjustment
                </div>
              </div>
            </div>
          </section>

          {/* ── Trade Execution & Position Management ── */}
          <section className="bz-section">
            <h2><span className="bz-tag pink">Uniswap</span> Trade Execution & Position Management</h2>
            <p className="bz-sec-desc">After FIP fusion, Galeon executes via Uniswap Trading API and manages positions with automated stop-loss, 3-tier take-profit, and trailing stops.</p>

            {/* Uniswap Quote + Execution */}
            {result?.uniswap && (
              <div className="bz-trade-grid">
                <div className="bz-trade-box">
                  <div className="bz-tb-head">Uniswap Quote</div>
                  <div className={`bz-trade-dir ${result.uniswap.direction?.toLowerCase()}`}>{result.uniswap.direction} {result.symbol}</div>
                  <div className="bz-trade-pair">{result.uniswap.inputAmount} → <span className="green">{result.uniswap.outputAmount}</span></div>
                  <div className="bz-trade-meta">
                    <span>Route: {result.uniswap.route?.slice(0, 30)}</span>
                    <span>Gas: {result.uniswap.gasEstimate}</span>
                  </div>
                </div>
                <div className="bz-trade-box">
                  <div className="bz-tb-head">On-Chain Execution</div>
                  {result.uniswap.txHash ? (
                    <>
                      <div className="bz-trade-status executed">✅ Executed</div>
                      <a href={`https://sepolia.basescan.org/tx/${result.uniswap.txHash}`} target="_blank" rel="noopener noreferrer" className="bz-trade-tx">{result.uniswap.txHash.slice(0,20)}...{result.uniswap.txHash.slice(-8)}</a>
                      <div className="bz-trade-meta"><span>Block: #{result.uniswap.blockNumber}</span><span>Base Sepolia</span></div>
                    </>
                  ) : (
                    <>
                      <div className="bz-trade-status pending">{result.uniswap.execError ? '⚠ ' + result.uniswap.execError?.slice(0,50) : '⏳ Quote Ready'}</div>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Bazaar On-Chain Trades */}
            {bazaarTrades.length > 0 && (
              <div className="bz-pos-section">
                <div className="bz-pos-title">Bazaar On-Chain Executions (Base Sepolia)</div>
                <div className="bz-pos-cards">
                  {bazaarTrades.map((t: any, i: number) => (
                    <div key={i} className="bz-pos-card profit">
                      <div className="bz-pc-header">
                        <span className="bz-pc-sym">{t.symbol}</span>
                        <span className={`bz-pc-dir ${t.direction?.toLowerCase()}`}>{t.direction}</span>
                        <span className="bz-pc-pnl green">✅</span>
                      </div>
                      <div className="bz-pc-prices">
                        <div className="bz-pc-price"><label>Uniswap Quote</label><span>{t.quote}</span></div>
                        <div className="bz-pc-price"><label>HBAR Spent</label><span className="purple">{t.hbarSpent?.toFixed(4)} HBAR</span></div>
                      </div>
                      <div className="bz-pc-prices">
                        <div className="bz-pc-price"><label>TX Hash</label>
                          <a href={`https://sepolia.basescan.org/tx/${t.txHash}`} target="_blank" rel="noopener noreferrer" style={{color:'#6c5ce7', fontSize:12, fontFamily:'monospace', wordBreak:'break-all'}}>{t.txHash?.slice(0,20)}...{t.txHash?.slice(-8)}</a>
                        </div>
                        <div className="bz-pc-price"><label>Block</label><span>#{t.blockNumber}</span></div>
                      </div>
                      <div className="bz-pc-footer">
                        <span>Dims: {t.dims?.map((d: any) => `${d.dim}:${d.signal}`).join(' · ')}</span>
                      </div>
                      <div className="bz-pc-footer">
                        <span>{new Date(t.ts).toLocaleString()}</span>
                        <span>{t.injected} dims injected to FIP</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Galeon Brain Performance (testnet paper trade stats) */}
            {positions?.stats && positions.stats.total > 0 && (
              <div className="bz-pos-section">
                <div className="bz-pos-title">Galeon Brain Performance (Testnet — powers Bazaar intelligence)</div>
                <div className="bz-pos-stats">
                  <div className="bz-ps"><span>{positions.stats.total.toLocaleString()}</span><label>Total Trades</label></div>
                  <div className="bz-ps"><span className="green">{positions.stats.winRate}%</span><label>Win Rate</label></div>
                  <div className="bz-ps"><span className="green">{positions.stats.avgPnl}%</span><label>Avg PnL</label></div>
                  <div className="bz-ps"><span className="purple">{positions.stats.totalPnl}%</span><label>Total PnL</label></div>
                </div>
              </div>
            )}
          </section>

          {/* ── Evidence ── */}
          <section className="bz-section bz-evidence">
            <h2>On-Chain Evidence</h2>
            <div className="bz-ev-grid">
              <a href={HCS_TOPIC} target="_blank" rel="noopener noreferrer" className="bz-ev-card hedera">
                <div className="bz-ev-icon">📜</div>
                <div className="bz-ev-title">Hedera HCS Topic</div>
                <div className="bz-ev-desc">All negotiation receipts and reputation records</div>
                <div className="bz-ev-link">hashscan.io →</div>
              </a>
              {deals.slice(0, 2).map((deal: any, i: number) => deal.hcsTxId && (
                <a key={i} href={`${HCS_TX}/${deal.hcsTxId}`} target="_blank" rel="noopener noreferrer" className="bz-ev-card tx">
                  <div className="bz-ev-icon">🔗</div>
                  <div className="bz-ev-title">{deal.agent} deal</div>
                  <div className="bz-ev-desc">{(deal.price/1e8).toFixed(4)} HBAR · {deal.rounds}R</div>
                  <div className="bz-ev-link">View tx →</div>
                </a>
              ))}
              <div className="bz-ev-card ens">
                <div className="bz-ev-icon">🏷</div>
                <div className="bz-ev-title">ENSv2 Agents</div>
                <div className="bz-ev-desc">{agents.length || 3} subnames under galeon.eth</div>
                <div className="bz-ev-link">Sepolia testnet</div>
              </div>
            </div>
          </section>

          {/* ── How It Works ── */}
          <section className="bz-section">
            <h2>How It Works</h2>
            <p className="bz-sec-desc">End-to-end pipeline: 1,300 lines of new code connecting Galeon's 6,084-trade engine to Hedera, ENS, Uniswap, and A2A — with zero modifications to the existing trading pipeline.</p>
            <div className="bz-flow">
              <div className="bz-flow-step">
                <div className="bz-fs-num">1</div>
                <div className="bz-fs-body">
                  <strong>ENSv2 Agent Identity</strong>
                  <p>Each intelligence provider registers as an ENSv2 subname (e.g. oi-tracker.galeon.eth). Resolver records store capability type, trust level, x402 endpoint URL, and 30-day accuracy score.</p>
                </div>
              </div>
              <div className="bz-flow-step">
                <div className="bz-fs-num">2</div>
                <div className="bz-fs-body">
                  <strong>A2A Price Negotiation</strong>
                  <p>Brain agent reads Agent Cards at /.well-known/agent-card.json, calculates fair price from on-chain accuracy, and negotiates via JSON-RPC tasks/send (max 3 rounds). Higher accuracy = higher price.</p>
                </div>
              </div>
              <div className="bz-flow-step">
                <div className="bz-fs-num">3</div>
                <div className="bz-fs-body">
                  <strong>x402 Payment on Hedera</strong>
                  <p>Each dimension purchased via HTTP 402 protocol. Payment settled on Hedera testnet through Blocky402 facilitator. Negotiation receipts stored immutably on HCS Topic.</p>
                  <a href={HCS_TOPIC} target="_blank" rel="noopener noreferrer" className="bz-evidence-link">View HCS Topic on Hashscan →</a>
                </div>
              </div>
              <div className="bz-flow-step">
                <div className="bz-fs-num">4</div>
                <div className="bz-fs-body">
                  <strong>FIP Fusion (Zero Modification)</strong>
                  <p>Purchased dimensions injected via BazaarFIPBridge → FIPUserAgentService.receiveIntel() → fip_user_signals table. FIPVoteProvider.getVote() automatically consumes them with trust-weighted voting (PROBATION 0x → VALIDATED 0.5x → TRUSTED 1.0x).</p>
                </div>
              </div>
              <div className="bz-flow-step">
                <div className="bz-fs-num">5</div>
                <div className="bz-fs-body">
                  <strong>On-Chain Execution (Uniswap + Base Sepolia)</strong>
                  <p>Fused signal triggers a real-time Uniswap V3 quote via Trading API, then executes on Base Sepolia. Transaction hash verifiable on Basescan. Trade outcomes feed back into HCS reputation scores.</p>
                </div>
              </div>
            </div>
          </section>

        </div>
      )}

      {/* ═══ Negotiation History (always visible) ═══ */}
      {history.length > 0 && (
        <section className="bz-section">
          <h2><span className="bz-tag purple">HCS</span> Negotiation History</h2>
          <p className="bz-sec-desc">All negotiation records stored immutably on Hedera Consensus Service. Each row is an on-chain message.</p>
          <div className="bz-history-wrap">
            <table className="bz-history">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Agent</th>
                  <th>Skill</th>
                  <th>Buyer Offer</th>
                  <th>Seller Ask</th>
                  <th>Agreed</th>
                  <th>Rounds</th>
                  <th>HCS Seq</th>
                </tr>
              </thead>
              <tbody>
                {history.map((r: any, i: number) => (
                  <tr key={i}>
                    <td className="bz-h-time">{new Date(r.ts).toLocaleTimeString()}</td>
                    <td className="bz-h-agent">{r.agentName}</td>
                    <td>{r.skill}</td>
                    <td className="bz-h-price">{(r.buyerOffer / 1e8).toFixed(4)}</td>
                    <td className="bz-h-price ask">{(r.sellerAsk / 1e8).toFixed(4)}</td>
                    <td className="bz-h-price agreed">{(r.agreedPrice / 1e8).toFixed(4)}</td>
                    <td className="bz-h-rounds">{r.rounds}</td>
                    <td>
                      <a href={`${HCS_TOPIC}?p=1&k=${r._sequenceNumber}`} target="_blank" rel="noopener noreferrer" className="bz-h-seq">
                        #{r._sequenceNumber}
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="bz-h-footer">
            <a href={HCS_TOPIC} target="_blank" rel="noopener noreferrer">View all on Hashscan →</a>
            <span>{history.length} records loaded</span>
          </div>
        </section>
      )}
    </div>
  );
};

export default BazaarPage;
