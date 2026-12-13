// Token Launch Radar — value model derived only from the sealed DefiLlama snapshot.
//
// Idea: protocols whose token already trades tell us what the market pays per
// dollar of TVL, category by category. For every live protocol we take
// mcap_usd / tvl_usd, then use the category median (robust to outliers) as the
// pricing multiple for pre-token protocols in the same category. Categories
// with too few live peers fall back to the global median. The multiple is then
// adjusted for 7-day TVL momentum, how long the protocol has run with no
// token recorded, and chain breadth. Nothing is hardcoded per protocol name:
// change the snapshot and the board re-prices itself.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface Row {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  multiple: number;
  peers: number;
  on_watchlist: boolean;
  signal: string;
}

const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking',
  'Restaked BTC', 'CEX',
]);
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot is missing protocols/watchlist arrays');
  }
  return raw;
}

/** A protocol records no token when both token fields are null. */
export function isPreToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/** Wrapped/staked/bridged products of a token that already trades are not launches. */
export function isDerivative(p: Protocol): boolean {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return true;
  if (VERSION_SUFFIX.test(p.name)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  if (EXCHANGE_PREFIX.test(p.name)) return true;
  return false;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export interface Pricing {
  byCategory: Map<string, { multiple: number; peers: number }>;
  globalMultiple: number;
  liveCount: number;
}

/** Category mcap/TVL medians from live protocols, winsorised to sane bounds. */
export function buildPricing(protocols: Protocol[]): Pricing {
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  let liveCount = 0;
  for (const p of protocols) {
    if (isPreToken(p)) continue;
    liveCount += 1;
    if (p.mcap_usd === null || p.tvl_usd < 5_000_000) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0 || ratio > 20) continue;
    all.push(ratio);
    const key = p.category ?? 'Other';
    const list = ratios.get(key) ?? [];
    list.push(ratio);
    ratios.set(key, list);
  }
  const globalMultiple = clamp(median(all), 0.02, 1.2);
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  for (const [category, list] of ratios) {
    // Shrink thin categories hard toward the global median: a category with a
    // single live peer is an anecdote, not a pricing comp, and must not be
    // allowed to price a whole board above its TVL.
    const weight = list.length / (list.length + 12);
    const multiple = clamp(weight * median(list) + (1 - weight) * globalMultiple, 0.02, 1.2);
    byCategory.set(category, { multiple, peers: list.length });
  }
  return { byCategory, globalMultiple, liveCount };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function ageDays(listedAt: string | null, asOf: string): number | null {
  if (listedAt === null) return null;
  const days = Math.round((Date.parse(asOf) - Date.parse(listedAt)) / 86_400_000);
  return Number.isFinite(days) && days >= 0 ? days : null;
}

/**
 * Implied launch value = TVL x category multiple, adjusted:
 *  - momentum: 7d TVL change, damped (sqrt) and capped, so a spike cannot
 *    double a valuation and a dip cannot erase a large protocol;
 *  - endurance: longer tracked with no token = more unrewarded usage banked,
 *    worth up to +35%, saturating around three years;
 *  - breadth: each extra chain adds a little distribution, capped at +18%.
 */
export function impliedValue(p: Protocol, pricing: Pricing, asOf: string): {
  value: number; multiple: number; peers: number; age: number | null;
} {
  const cat = pricing.byCategory.get(p.category ?? 'Other');
  const multiple = cat?.multiple ?? pricing.globalMultiple;
  const peers = cat?.peers ?? 0;
  const change = p.change_7d ?? 0;
  const momentum = 1 + clamp(Math.sign(change) * Math.sqrt(Math.abs(change)) * 0.045, -0.3, 0.35);
  const age = ageDays(p.listed_at, asOf);
  const endurance = age === null ? 1 : 1 + 0.35 * (1 - Math.exp(-age / 700));
  const breadth = 1 + Math.min(0.18, Math.max(0, p.chains.length - 1) * 0.03);
  const value = Math.max(1, Math.round(p.tvl_usd * multiple * momentum * endurance * breadth));
  return { value, multiple, peers, age };
}

function money(v: number): string {
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
  return `$${v}`;
}

const FARM_BY_CATEGORY: Record<string, string[]> = {
  Lending: [
    'Supply a blue-chip asset (ETH/stablecoin) on the main market; start with $200-$1,000 you can leave for 90+ days.',
    'Borrow a small amount against it and repay twice, so the account shows both sides of the market, not just a deposit.',
    'Keep utilisation healthy: top up or repay if health factor falls under 1.5; a liquidation wipes the history you are building.',
    'Use the protocol on a second chain if it has one, and vote or post in governance once a month.',
  ],
  Dexs: [
    'Swap $50-$500 through the main pools weekly for 8+ weeks; varied pairs and sizes look like a real user, one wash trade does not.',
    'Add $200-$2,000 of liquidity to a core pair and leave it at least 30 days; record fees earned versus impermanent loss.',
    'Try limit orders / advanced order types once, and bridge a small amount in if the DEX runs on several chains.',
    'Hold a small LP position through a volatile week instead of withdrawing at the first drawdown.',
  ],
  Yield: [
    'Deposit $200-$2,000 into the flagship vault and let it compound for 60-90 days without touching it.',
    'Open a second, smaller position in a different strategy so the wallet is not a single-vault footprint.',
    'Claim and restake rewards at least twice; unclaimed dust reads as an abandoned account.',
    'Check the vault curator and underlying venues monthly, and exit if the strategy changes risk without notice.',
  ],
  'Risk Curators': [
    'Deposit into a curated vault ($500-$5,000 sizes count; curator points usually weight size x time).',
    'Stay through at least one full quarter: curator allocations rotate, and snapshots favour money that did not flee.',
    'Spread across two vaults from the same curator rather than one maximum-size deposit.',
    'Follow the curator\'s allocation reports and move only when risk parameters change, not on price noise.',
  ],
  RWA: [
    'Complete KYC early if the product requires it; identity checks are the step farmers leave too late.',
    'Buy/hold $250-$2,500 of the tokenised asset for 90+ days; yield-bearing RWAs reward holding period.',
    'Reinvest distributions instead of withdrawing them, and keep records for tax reporting.',
    'Use a second product line (different asset or chain) with a smaller amount to widen the footprint.',
  ],
  Derivatives: [
    'Trade small ($100-$1,000 notional) across several weeks; volume programmes usually cap per-wallet credit.',
    'Provide liquidity to the perp pool if offered, sized so a bad week cannot liquidate you.',
    'Keep margin topped up and avoid liquidation: a blown account rarely earns retroactive credit.',
    'Use limit/TWAP orders and the mobile or API interface once each, if points track feature use.',
  ],
  'Onchain Capital Allocator': [
    'Allocate $500-$5,000 to the flagship strategy and leave it for a full quarter.',
    'Add a second allocation on another chain; allocators track cross-chain presence.',
    'Rebalance once when the strategy menu changes, showing an active rather than parked account.',
    'Read the allocation reports: if underlying venues change, decide with data, not rumours.',
  ],
  CDP: [
    'Mint a modest amount of the stablecoin against over-collateralised assets (keep ratio above 200%).',
    'Hold or LP the minted stablecoin for 60+ days instead of dumping it immediately.',
    'Repay part of the debt once and re-mint, proving the position is managed, not forgotten.',
    'Never let the collateral ratio drift near liquidation during a drawdown; top up early.',
  ],
  'Basis Trading': [
    'Deposit $500-$5,000 into the basis vault and hold through at least one funding-rate cycle (4-8 weeks).',
    'Understand the hedge: your return is funding minus costs, so size for flat months, not the headline APY.',
    'Add a second deposit after a negative-funding week; contrarian entries often earn loyalty weight.',
    'Withdraw in two tranches when you exit, and keep the account funded with a residual balance.',
  ],
  Chain: [
    'Bridge $100-$1,000 onto the chain and keep a working balance there for 90+ days.',
    'Use 3-5 native apps (DEX, lending, NFT/mint) with real transactions spread over different weeks.',
    'Stake or delegate a small amount if the chain has validators, and claim rewards periodically.',
    'Keep the same wallet: chain airdrops punish fresh-wallet Sybil patterns hardest.',
  ],
};

const DEFAULT_FARM = [
  'Use the core product with $200-$1,000 you can leave in place for 90+ days; size x time is what snapshots measure.',
  'Repeat the main action on a weekly rhythm for 8+ weeks instead of one large one-off transaction.',
  'Use a second feature or second chain with a smaller amount so the wallet reads as a genuine user.',
  'Keep the same wallet, claim any rewards, and never bridge everything out the week before a rumoured snapshot.',
];

export function farmSteps(p: Protocol, onWatchlist: boolean): string[] {
  const base = FARM_BY_CATEGORY[p.category ?? ''] ?? DEFAULT_FARM;
  const chainNote = p.chains.length > 1
    ? `It runs on ${p.chains.length} chains (${p.chains.slice(0, 3).join(', ')}${p.chains.length > 3 ? ', …' : ''}): farm the cheapest-gas chain weekly and the flagship chain monthly.`
    : `It runs on ${p.chains[0] ?? 'one chain'} only: budget gas accordingly and batch actions into one weekly session.`;
  const sizeNote = onWatchlist
    ? `TVL is ${money(p.tvl_usd)}, above the $50M watchlist floor: expect competition, so consistency beats one big deposit.`
    : p.tvl_usd >= 50_000_000
      ? `TVL is ${money(p.tvl_usd)} yet it sits off the house watchlist: verify why (parent protocol or token record) before farming it.`
      : `TVL is ${money(p.tvl_usd)}, below the $50M floor: early and uncrowded, but size positions as money you can afford to lose.`;
  return [...base.slice(0, 3), chainNote, sizeNote];
}

function signalFor(p: Protocol, age: number | null): string {
  const change = p.change_7d ?? 0;
  if (change >= 10) return 'TVL surging';
  if (change <= -15) return 'TVL bleeding';
  if (age !== null && age >= 900) return 'Long pre-token run';
  if (p.tvl_usd >= 500_000_000) return 'Whale-scale TVL';
  if (p.chains.length >= 5) return 'Multi-chain reach';
  if (change >= 3) return 'Steady inflow';
  return 'Quiet accumulator';
}

export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  total_protocols: number;
  live_count: number;
  pretoken_count: number;
  watchlist_count: number;
  global_multiple: number;
  rows: Row[];
  categories: { name: string; multiple: number; peers: number }[];
}

const BOARD_SIZE = 200;

export function buildRadar(snapshot: Snapshot): Radar {
  const pricing = buildPricing(snapshot.protocols);
  const watch = new Set(snapshot.watchlist);
  const candidates = snapshot.protocols.filter(
    (p) => isPreToken(p) && !isDerivative(p) && p.tvl_usd > 0,
  );
  const scored = candidates.map((p) => {
    const { value, multiple, peers, age } = impliedValue(p, pricing, snapshot.as_of);
    return { p, value, multiple, peers, age };
  });
  scored.sort((a, b) => b.value - a.value || b.p.tvl_usd - a.p.tvl_usd || a.p.slug.localeCompare(b.p.slug));

  // Board = top BOARD_SIZE by implied value, but every watchlist slug must appear.
  const picked = new Map<string, (typeof scored)[number]>();
  for (const s of scored.slice(0, BOARD_SIZE)) picked.set(s.p.slug, s);
  for (const s of scored) {
    if (watch.has(s.p.slug) && !picked.has(s.p.slug)) picked.set(s.p.slug, s);
  }
  const ordered = [...picked.values()].sort(
    (a, b) => b.value - a.value || b.p.tvl_usd - a.p.tvl_usd || a.p.slug.localeCompare(b.p.slug),
  );

  const rows: Row[] = ordered.map((s, i) => ({
    slug: s.p.slug,
    name: s.p.name,
    rank: i + 1,
    implied_value_usd: s.value,
    farm_steps: farmSteps(s.p, watch.has(s.p.slug)),
    category: s.p.category ?? 'Other',
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.age,
    multiple: Math.round(s.multiple * 1000) / 1000,
    peers: s.peers,
    on_watchlist: watch.has(s.p.slug),
    signal: signalFor(s.p, s.age),
  }));

  const categories = [...pricing.byCategory.entries()]
    .map(([name, v]) => ({ name, multiple: Math.round(v.multiple * 1000) / 1000, peers: v.peers }))
    .sort((a, b) => b.multiple - a.multiple);

  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    total_protocols: snapshot.protocols.length,
    live_count: pricing.liveCount,
    pretoken_count: candidates.length,
    watchlist_count: snapshot.watchlist.length,
    global_multiple: Math.round(pricing.globalMultiple * 1000) / 1000,
    rows,
    categories,
  };
}

/** Gate-shaped self-check, run before writing anything. */
export function boardIssue(rows: Row[], snapshot: Snapshot): string | null {
  if (rows.length < 100 || rows.length > 4000) return `rows=${rows.length}`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let prev = Number.POSITIVE_INFINITY;
  for (const [i, r] of rows.entries()) {
    if (r.rank !== i + 1) return `rank gap at ${r.slug}`;
    if (!slugs.has(r.slug)) return `unknown slug ${r.slug}`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `bad value ${r.slug}`;
    if (r.implied_value_usd > prev) return `value rises at rank ${r.rank}`;
    prev = r.implied_value_usd;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `farm steps ${r.slug}`;
    for (const step of r.farm_steps) {
      const t = step.trim();
      if (t.length < 20 || t.length > 600) return `farm step length ${r.slug}`;
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist missing ${slug}`;
  }
  return null;
}
