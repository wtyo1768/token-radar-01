// Token Radar's model, radar-2: one snapshot of the protocol universe in, one ranked board out.
//
// The board ranks every protocol the snapshot shows as a genuine pre-token candidate: every slug on
// the watchlist (the floor) plus every other rankable pre-token protocol, below the floor or
// above it, that passes the same exclusions the watchlist rule uses (no exchange, no versioned
// pool, no wrapped / staked / bridged product of a token that already trades). A protocol is
// pre-token when its record carries no token at all: no market cap, no CoinGecko id, no symbol.
// Live-token protocols are kept apart and shown as the market's own values, never mixed into
// the ranked board.
//
// Implied value follows only from the snapshot's own figures, and every factor is stated in the
// dashboard with a worked example. No protocol name is ever special-cased: the same function scores
// every row, and the page recomputes every number from the same figures.
//
//   multiple  = the category's own FDV/TVL: the median mcap_usd / tvl_usd of the token-bearing
//               protocols in the same category (at least 5 of them, else the global median),
//               clamped to [0.05, 1.00]. A DEX's token is worth more per dollar of TVL than a
//               lender's, and the snapshot's own market says by how much.
//   base      = tvl_usd x multiple
//   growth    = clamp(change_7d, -60, 150) per cent; growthMult = 1 + growth/100 x 0.6
//   maturity  = 0.6 + min(age_days, 1095) / 1095 x 0.4   (age unknown: 365 days)
//   novelty   = 0.85 while age_days < 90: a protocol younger than a season whose TVL spiked is
//               discounted until it has run long enough to be a habit, not a spike
//   chains    = 1 + 0.05 x (chains - 1), capped at 1.25: each extra chain is more surface to farm
//   prior     = 0.85 + 0.30 x token_rate(category): categories where tokens already trade have a
//               proven path to a launch; the effect is deliberately small, a prior, not a verdict
//   implied   = max(1, round(base x growthMult x maturity x novelty x chains x prior))
//
// Why this beats a TVL table: a TVL table ranks Steakhouse Financial first because it is biggest.
// This model asks what a token would be worth if the protocol's record stayed as it is, so a
// fast-growing mid-size DEX on three chains can outrank a flat giant, and a young spike cannot.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_cap: number;
  prior_base: number;
  prior_span: number;
  novelty_days: number;
  novelty_discount: number;
  multiple_floor: number;
  multiple_cap: number;
  min_live_for_category: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.6,
  growth_floor: -60,
  growth_cap: 150,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  chain_step: 0.05,
  chain_cap: 1.25,
  prior_base: 0.85,
  prior_span: 0.3,
  novelty_days: 90,
  novelty_discount: 0.85,
  multiple_floor: 0.05,
  multiple_cap: 1.0,
  min_live_for_category: 5,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** One category's market evidence, computed from the snapshot's own token-bearing protocols. */
export interface CategoryStat {
  category: string;
  live_count: number;
  total_count: number;
  median_multiple: number;
  token_rate: number;
}

/** Every factor behind one protocol's implied value, for the detail view's breakdown. */
export interface ValueFactors {
  multiple: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  novelty_multiplier: number;
  chain_multiplier: number;
  prior_multiplier: number;
  age_days: number | null;
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: ValueFactors & { base_multiple: number };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with the raw figures the sandbox recomputes from. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  on_watchlist: boolean;
  farm_steps: string[];
  multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  novelty_multiplier: number;
  chain_multiplier: number;
  prior_multiplier: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, the category evidence, and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  snapshot_size: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_multiple: number;
  categories: CategoryStat[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a non-empty list; null when it is empty. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/**
 * The market evidence per category: the median mcap/TVL of the token-bearing protocols in it, and
 * the share of the category that already has a token. Computed from the snapshot alone, once.
 * The model param supplies the min_live_for_category threshold (a caller passing a different
 * model gets that model's threshold, not the shipped MODEL's).
 */
export function categoryStats(snapshot: Snapshot, model: ModelConstants = MODEL): { byCategory: Map<string, CategoryStat>; globalMultiple: number } {
  const liveRatios: number[] = [];
  const perCategory = new Map<string, { ratios: number[]; live: number; total: number }>();
  for (const p of snapshot.protocols) {
    const key = p.category ?? '(no category)';
    const entry = perCategory.get(key) ?? { ratios: [], live: 0, total: 0 };
    entry.total++;
    if (p.mcap_usd !== null && p.tvl_usd > 0) {
      entry.live++;
      entry.ratios.push(p.mcap_usd / p.tvl_usd);
      liveRatios.push(p.mcap_usd / p.tvl_usd);
    }
    perCategory.set(key, entry);
  }
  const globalMultiple = median(liveRatios) ?? 0.25;
  const byCategory = new Map<string, CategoryStat>();
  for (const [category, entry] of perCategory) {
    const own = entry.ratios.length >= model.min_live_for_category ? median(entry.ratios) : null;
    byCategory.set(category, {
      category,
      live_count: entry.live,
      total_count: entry.total,
      median_multiple: own ?? globalMultiple,
      token_rate: entry.total === 0 ? 0 : entry.live / entry.total,
    });
  }
  return { byCategory, globalMultiple };
}

/** The category multiple one protocol is scored with, clamped to the model's band. */
export function multipleFor(protocol: SnapshotProtocol, stats: Map<string, CategoryStat>, globalMultiple: number, model: ModelConstants): number {
  const stat = stats.get(protocol.category ?? '(no category)');
  const raw = stat === undefined ? globalMultiple : stat.median_multiple;
  return Math.min(model.multiple_cap, Math.max(model.multiple_floor, raw));
}

/** The launch prior of a category: a proven token path is worth a small boost, no more. */
export function priorFor(protocol: SnapshotProtocol, stats: Map<string, CategoryStat>, model: ModelConstants): number {
  const stat = stats.get(protocol.category ?? '(no category)');
  const rate = stat === undefined ? 0 : stat.token_rate;
  return model.prior_base + model.prior_span * rate;
}

/** The factors and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  stats: Map<string, CategoryStat>,
  globalMultiple: number,
  model: ModelConstants,
): { implied: number; factors: ValueFactors } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const noveltyMult = age !== null && age < model.novelty_days ? model.novelty_discount : 1;
  const chainCount = Math.max(1, protocol.chains.length);
  const chainMult = Math.min(model.chain_cap, 1 + model.chain_step * (chainCount - 1));
  const multiple = multipleFor(protocol, stats, globalMultiple, model);
  const priorMult = priorFor(protocol, stats, model);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple * growthMult * maturityMult * noveltyMult * chainMult * priorMult));
  return {
    implied,
    factors: {
      multiple,
      growth_pct: growthPct,
      growth_multiplier: growthMult,
      maturity_multiplier: maturityMult,
      novelty_multiplier: noveltyMult,
      chain_multiplier: chainMult,
      prior_multiplier: priorMult,
      age_days: age,
    },
  };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** A whole word that marks a wrapped or staked product of a token that already trades. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
/** An exchange's name at the start of a protocol's name. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
/** Categories the watchlist rule keeps out: a bridged, staked or exchange product is not a launch. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, and not a wrapped, staked, bridged, exchange or versioned product. */
export function isRankable(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    !EXCLUDED_CATEGORIES.has(p.category ?? '') &&
    !VERSIONED.test(p.name) &&
    !WRAPPED_WORD.test(p.name) &&
    !EXCHANGE_PREFIX.test(p.name)
  );
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n.
 * `stats` lets a caller that already computed categoryStats (buildRadar) pass it in instead of
 * computing it a second time; when omitted it is computed from the snapshot and `model`. */
export function buildBoard(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
  stats?: { byCategory: Map<string, CategoryStat>; globalMultiple: number },
): BoardRow[] {
  const { byCategory, globalMultiple } = stats ?? categoryStats(snapshot, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug on it, whatever its size.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other rankable protocol, below the floor or above it. The floor is
  // where the house's reading started, not where this radar stops: a protocol the list leaves out
  // is no worse a subject than one on it.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => {
    const { implied, factors } = impliedValue(p, snapshot.as_of, byCategory, globalMultiple, model);
    return { p, implied, factors };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.factors.age_days,
    implied_value_usd: s.implied,
    model: { ...s.factors, base_multiple: s.factors.multiple },
    farm_steps: farmSteps(s.p, s.factors.age_days).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open; borrow a small amount against it once, so the wallet shows both sides of the market.`;
  if (c.includes('dex') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open; route one swap through the pool each week.`;
  if (c.includes('yield') || c.includes('vault') || c.includes('allocator') || c.includes('curator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares; check the vault's allocation each week and note any strategy change.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app, so the wallet shows a completed crossing, not just a deposit.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token; restake the receipt once if the app offers it.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position; close it after a week and reopen it, so the wallet shows repeated use.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}; settle it and place another the next week.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it; use it for one payment or swap a week.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it; record the yield it pays each week.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy; file nothing, just hold the cover to term.`;
  if (c.includes('index')) return `Buy $${capital} of the ${name} index on ${chain} and hold it; rebalance with the index when it changes.`;
  if (c.includes('privacy')) return `Deposit $${capital} into ${name}'s shielded pool on ${chain} and make one shielded transfer a week.`;
  if (c.includes('launchpad') || c.includes('launch')) return `Stake $${capital} in ${name}'s launch pool on ${chain} and join one sale the pool qualifies for.`;
  if (c.includes('option')) return `Deposit $${capital} of USDC as collateral on ${name} and write or buy one small option a week.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open; use the app once a week.`;
}

/** The weekly qualifying action, matched to the category. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'Make one qualifying action each week: a supply, a borrow, a repayment or a vote on a governance proposal.';
  if (c.includes('dex') || c.includes('leveraged farm')) return 'Make one qualifying action each week: a swap through the pool, adding or removing a little liquidity, or a vote on a pool proposal.';
  if (c.includes('yield') || c.includes('vault') || c.includes('allocator') || c.includes('curator')) return 'Make one qualifying action each week: a deposit, a withdrawal of yield, or a vote on a vault strategy.';
  if (c.includes('bridge')) return 'Make one qualifying action each week: a crossing in either direction, or a swap of the bridged funds in the destination app.';
  if (c.includes('staking') || c.includes('restak')) return 'Make one qualifying action each week: a stake, an unstake of yield, or a vote in the staking app.';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return 'Make one qualifying action each week: open, close or adjust one small position, and keep the margin topped up.';
  if (c.includes('prediction')) return 'Make one qualifying action each week: place or settle one market position.';
  if (c.includes('stable')) return 'Make one qualifying action each week: mint, redeem or spend the stable asset once.';
  if (c.includes('rwa')) return 'Make one qualifying action each week: mint, hold or redeem a little of the yield asset, and record the yield.';
  if (c.includes('insurance')) return 'Make one qualifying action each week: check the cover terms and renew or extend it when it nears expiry.';
  return 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.';
}

/** What to watch on this protocol, matched to the category: the metric that would move its value. */
function watchFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'Watch the borrow demand and the utilisation rate: a lending market whose borrowing stalls is a market whose token would price lower.';
  if (c.includes('dex') || c.includes('leveraged farm')) return 'Watch the pool volume and the fees it earns: a DEX whose volume falls is a DEX whose token would price lower.';
  if (c.includes('yield') || c.includes('vault') || c.includes('allocator') || c.includes('curator')) return 'Watch the vault APY and every strategy change: a vault whose yield comes from one trade is a vault whose token would price lower.';
  if (c.includes('bridge')) return 'Watch the crossing volume and the bridge fees: a bridge whose crossings fall is a bridge whose token would price lower.';
  if (c.includes('staking') || c.includes('restak')) return 'Watch the staked total and the yield it pays: a staking product whose total falls is one whose token would price lower.';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return 'Watch the open interest and the funding rate: a perps market whose open interest falls is one whose token would price lower.';
  if (c.includes('prediction')) return 'Watch the markets volume and how often new markets open: a prediction market with no new markets is one whose token would price lower.';
  if (c.includes('stable')) return 'Watch the peg and the collateral behind it: a stable asset that slips its peg is one whose token would price lower.';
  if (c.includes('rwa')) return 'Watch the yield the asset pays and its redemption terms: an RWA product whose yield falls is one whose token would price lower.';
  if (c.includes('insurance')) return 'Watch the cover sold and the claims paid: an insurer whose cover stalls is one whose token would price lower.';
  if (c.includes('index')) return 'Watch the index composition and its rebalances: an index that never rebalances is one whose token would price lower.';
  return 'Watch the protocol TVL trend and its own announcements: a protocol whose TVL falls for a month is one whose token would price lower.';
}

/** Gas is chain-aware: Ethereum mainnet costs dollars per transaction, while every other chain
 * the snapshot names costs a few cents. A farm plan for a vault on Base must quote Base gas, not
 * mainnet prices — the plan is written for the chain the protocol actually runs on. */
function gasFor(chain: string, capital: number): { first: string; setup: string; weekly: string } {
  if (chain === 'Ethereum') {
    return {
      first: 'under $3 of gas for the first transaction',
      setup: `about $${capital >= 150 ? 8 : 4} of gas`,
      weekly: 'about $2 of gas a week',
    };
  }
  return {
    first: 'under $0.10 of gas for the first transaction',
    setup: 'about $0.05 of gas',
    weekly: 'about $0.05 of gas a week',
  };
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names. It says what the snapshot does not prove: the snapshot records no token and no points
 * program for this protocol, so the plan tells the reader to confirm the program on the protocol's
 * own site before spending gas on it.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain, capital);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: gas.first,
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and ${gas.setup}`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyFor(p),
      cost: gas.weekly,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `${watchFor(p)} The snapshot records no token and no points program for ${p.name}, so confirm the program on the protocol's own site before you chase it.`,
      cost: 'nothing to check',
      time: '10 minutes a week',
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from a link the protocol itself publishes; never pay anyone to claim for you.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the raw figures the sandbox recomputes from. */
export function radarRow(row: BoardRow, onWatchlist: boolean): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    on_watchlist: onWatchlist,
    farm_steps: row.farm_steps,
    multiple: row.model.base_multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    novelty_multiplier: row.model.novelty_multiplier,
    chain_multiplier: row.model.chain_multiplier,
    prior_multiplier: row.model.prior_multiplier,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const stats = categoryStats(snapshot, model);
  const board = buildBoard(snapshot, model, stats);
  const live = liveRows(snapshot);
  const { byCategory, globalMultiple } = stats;
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    snapshot_size: snapshot.protocols.length,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    global_multiple: round4(globalMultiple),
    categories: [...byCategory.values()].sort((a, b) => b.total_count - a.total_count || (a.category < b.category ? -1 : 1)),
    rows: board.map((r) => radarRow(r, snapshot.watchlist.includes(r.slug))),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
