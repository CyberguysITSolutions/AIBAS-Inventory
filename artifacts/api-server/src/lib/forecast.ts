/**
 * Demand forecasting and reorder math. Pure functions (no database), so the
 * numbers are testable and explainable. The AI layer only explains them.
 *
 * Usage = issue + waste + transfer_out at a location (what leaves it).
 */

export interface DailyUsage {
  /** YYYY-MM-DD */
  day: string;
  qty: number; // positive
}

export interface DemandContext {
  /** Event uplift by day (1 = normal), e.g. from tournaments and weddings. */
  eventFactor?: (day: string) => number;
  /** Occupancy uplift by day (1 = normal). */
  occupancyFactor?: (day: string) => number;
}

const DAY_MS = 86_400_000;

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  return new Date(d.getTime() + n * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / DAY_MS);
}

function weekday(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

export interface UsageStats {
  /** Weighted average units per day (recent weeks count more). */
  avgDaily: number;
  /** Multiplier per weekday (0 = Sunday), averaging 1. */
  dowFactor: number[];
  /** Days with any usage in the window. */
  activeDays: number;
  /** Weeks in the window with any usage. */
  activeWeeks: number;
  weeks: number[]; // usage per week, oldest first
}

/**
 * Weighted moving average over the last `weeks` weeks ending yesterday,
 * with a day-of-week profile. Weeks are weighted 1..n (most recent = n).
 */
export function usageStats(history: DailyUsage[], today: string, weeks = 12): UsageStats {
  const start = addDays(today, -weeks * 7);
  const byDay = new Map<string, number>();
  for (const h of history) {
    if (h.day >= start && h.day < today) byDay.set(h.day, (byDay.get(h.day) ?? 0) + h.qty);
  }
  const weekTotals = new Array<number>(weeks).fill(0);
  const dowTotals = new Array<number>(7).fill(0);
  for (const [day, qty] of byDay) {
    const idx = Math.floor(daysBetween(start, day) / 7);
    if (idx >= 0 && idx < weeks) weekTotals[idx]! += qty;
    dowTotals[weekday(day)]! += qty;
  }
  let weighted = 0;
  let weightSum = 0;
  weekTotals.forEach((total, i) => {
    weighted += total * (i + 1);
    weightSum += i + 1;
  });
  const avgDaily = weightSum ? weighted / weightSum / 7 : 0;
  const dowMean = dowTotals.reduce((a, b) => a + b, 0) / 7;
  const dowFactor = dowTotals.map((t) => (dowMean > 0 ? Math.min(2, Math.max(0.5, t / dowMean)) : 1));
  return {
    avgDaily,
    dowFactor,
    activeDays: [...byDay.values()].filter((q) => q > 0).length,
    activeWeeks: weekTotals.filter((t) => t > 0).length,
    weeks: weekTotals,
  };
}

/** Expected usage over [from, from + days), applying weekday, event and occupancy factors. */
export function forecastUsage(stats: UsageStats, from: string, days: number, ctx: DemandContext = {}): number {
  let total = 0;
  for (let i = 0; i < days; i++) {
    const day = addDays(from, i);
    const factor =
      (stats.dowFactor[weekday(day)] ?? 1) * (ctx.eventFactor?.(day) ?? 1) * (ctx.occupancyFactor?.(day) ?? 1);
    total += stats.avgDaily * factor;
  }
  return total;
}

/** Uplift for days with events at the property: more guests, more demand (capped at 3x). */
export function eventFactorFor(
  events: Array<{ startsOn: string; endsOn: string; expectedGuests: number | null }>,
  baselineGuestsPerDay = 100,
) {
  return (day: string) => {
    let factor = 1;
    for (const e of events) {
      if (day >= e.startsOn && day <= e.endsOn) {
        const guests = e.expectedGuests ?? baselineGuestsPerDay * 0.5;
        factor += Math.min(2, guests / baselineGuestsPerDay);
      }
    }
    return Math.min(3, factor);
  };
}

/** Occupancy relative to the recent average (clamped 0.5x–2.5x); 1 when there's no data. */
export function occupancyFactorFor(rows: Array<{ day: string; roomsOrCovers: number }>, today: string) {
  const recent = rows.filter((r) => r.day < today && r.day >= addDays(today, -28));
  const avg = recent.length ? recent.reduce((s, r) => s + r.roomsOrCovers, 0) / recent.length : 0;
  const byDay = new Map(rows.map((r) => [r.day, r.roomsOrCovers]));
  return (day: string) => {
    const v = byDay.get(day);
    if (!avg || v == null) return 1;
    return Math.min(2.5, Math.max(0.5, v / avg));
  };
}

/** Round a quantity up to whole packs. */
export function roundUpToPack(qty: number, packSize: number | null | undefined): number {
  if (qty <= 0) return 0;
  if (!packSize || packSize <= 0) return Math.ceil(qty);
  return Math.ceil(qty / packSize - 1e-9) * packSize;
}

export interface ReorderInput {
  today: string;
  onHand: number;
  onOrder: number; // open purchase order quantity not yet received
  parLevel: number | null;
  reorderPoint: number | null;
  packSize: number | null;
  stats: UsageStats;
  /** Days until stock ordered now arrives. */
  leadDays: number;
  /** Days the order must cover after it arrives (until the following delivery). */
  coverDays: number;
  /** Extra days of cover (storm buffer). */
  bufferDays: number;
  ctx?: DemandContext;
}

export interface ReorderResult {
  method: "forecast" | "par";
  needed: number; // base units, before rounding
  suggested: number; // rounded to packs
  forecastToArrival: number;
  forecastCover: number;
  projectedAtArrival: number;
  runsOutBeforeArrival: boolean;
}

/**
 * How much to order now so stock lasts until the following delivery, plus any
 * buffer. With too little history (<2 active weeks or <5 active days) it
 * falls back to topping up to par.
 */
export function reorderSuggestion(input: ReorderInput): ReorderResult {
  const thin = input.stats.activeWeeks < 2 || input.stats.activeDays < 5;
  const position = input.onHand + input.onOrder;
  if (thin) {
    const target = input.parLevel ?? 0;
    const needed = Math.max(0, target - position);
    return {
      method: "par",
      needed,
      suggested: roundUpToPack(needed, input.packSize),
      forecastToArrival: 0,
      forecastCover: 0,
      projectedAtArrival: position,
      runsOutBeforeArrival: false,
    };
  }
  const toArrival = forecastUsage(input.stats, input.today, input.leadDays, input.ctx);
  const cover = forecastUsage(input.stats, addDays(input.today, input.leadDays), input.coverDays + input.bufferDays, input.ctx);
  const safety = input.reorderPoint ?? 0;
  const projectedAtArrival = position - toArrival;
  const needed = Math.max(0, cover + safety - projectedAtArrival);
  return {
    method: "forecast",
    needed,
    suggested: roundUpToPack(needed, input.packSize),
    forecastToArrival: toArrival,
    forecastCover: cover,
    projectedAtArrival,
    runsOutBeforeArrival: input.onHand - toArrival < 0,
  };
}

/** Units that can move from a surplus location to a short one without buying. */
export function transferAmount(
  short: { onHand: number; parLevel: number | null; reorderPoint: number | null },
  surplus: { onHand: number; parLevel: number | null },
): number {
  const target = short.parLevel ?? short.reorderPoint ?? 0;
  const deficit = target - short.onHand;
  const spare = surplus.parLevel == null ? 0 : surplus.onHand - surplus.parLevel;
  return Math.max(0, Math.floor(Math.min(deficit, spare)));
}

/** Is this week's waste unusually high? (>3x the prior weekly average and at least `min` units.) */
export function isWasteSpike(lastWeek: number, priorWeeks: number[], min = 5): boolean {
  const prior = priorWeeks.length ? priorWeeks.reduce((a, b) => a + b, 0) / priorWeeks.length : 0;
  return lastWeek >= min && lastWeek > 3 * Math.max(prior, 1);
}

/** Is a count variance unusual? Bigger than 10% of expected and than 3 days of normal usage. */
export function isUnusualVariance(expected: number, counted: number, avgDaily: number): boolean {
  const diff = Math.abs(counted - expected);
  return diff > Math.max(1, 0.1 * expected) && diff > 3 * avgDaily;
}
