/**
 * @fileoverview EIA bounds and response periods. A coarse end can select its
 * first period or extend beyond it depending on the route. The first-period
 * reading helps diagnose empty results. Mixed granularities cannot be ordered
 * as strings. At `hourly` a bound without an hour — or with a UTC offset — is
 * read as its first day, which as an end covers the whole day; at
 * `local-hourly` every bound carries an offset and two bounds compare as
 * instants. Weekly and four-week-average periods compare as dates. A bound naming a
 * month, day, or hour that does not exist is never read as written: EIA rolls
 * it into another day or answers HTTP 500, and `impossiblePeriod` names the
 * ones EIA would not answer with the period the bound names. The one rollover
 * whose period depends on the route — an hour 24–99 at a weekly frequency — is
 * judged from EIA's answer by `rolledWeekBound`.
 * @module services/eia/period-bounds
 */

import type { DataRow } from './types.js';

/** Granularity of a bound as written, coarsest first. */
type Precision = 'year' | 'quarter' | 'month' | 'day' | 'hour';

/** A bound in one of the period shapes EIA accepts. */
interface PeriodBound {
  /** Day of month of the bound's first day (1 for a year, quarter, or month bound). */
  day: number;
  /** Hour of day, present on hour-precision bounds. */
  hour?: number;
  /** First month of the bound (1–12): a quarter bound starts at its quarter's first month. */
  month: number;
  /** UTC offset in hours, present when the bound carries `±HH`. */
  offsetHours?: number;
  precision: Precision;
  year: number;
}

/** Longest bound the lexer reads, `YYYY-MM-DDTHHH±HH`; anything longer is not a period. */
const MAX_BOUND_LENGTH = 17;

/**
 * The shapes EIA's own format check lets through, components unchecked: a
 * quarter digit, two-digit month and day, and a one-to-three-digit hour (EIA
 * passes `2024-02-01T5` and `2024-02-01T005` to its parser, which then fails).
 */
const BOUND_PATTERN = /^(\d{4})(?:-Q(\d)|-(\d{2})(?:-(\d{2})(?:T(\d{1,3})([+-]\d{2})?)?)?)?$/;

/** A bound's components as written, before any range check. */
interface LexedBound {
  day?: string;
  hour?: string;
  month?: string;
  offset?: string;
  quarter?: string;
  year: string;
}

function lexBound(value: string): LexedBound | undefined {
  if (value.length > MAX_BOUND_LENGTH) return;
  const match = BOUND_PATTERN.exec(value);
  if (!match) return;
  const [, year = '', quarter, month, day, hour, offset] = match;
  return {
    year,
    ...(quarter !== undefined && { quarter }),
    ...(month !== undefined && { month }),
    ...(day !== undefined && { day }),
    ...(hour !== undefined && { hour }),
    ...(offset !== undefined && { offset }),
  };
}

const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** Days in `month` (1–12) of `year`, leap years included. */
function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** The first component of a lexed bound that does not exist. */
interface ImpossibleComponent {
  problem: string;
  /**
   * What EIA rolls into an adjacent day as `Date.UTC` does: a `day` the month
   * lacks, or an `hour` 24–99 of a real day. Absent for a month outside 01–12
   * or an hour that is not two digits, which it never reads as a period the
   * bound names.
   */
  rollover?: 'day' | 'hour';
}

/**
 * What is wrong with the date and hour of a lexed bound — a month outside
 * 01–12, an hour that is not two digits, a day the month does not have, an
 * hour past 23, checked in that order — or undefined when every component it
 * carries exists.
 */
function impossibleComponent(bound: LexedBound): ImpossibleComponent | undefined {
  const { month, day, hour } = bound;
  if (month !== undefined && (Number(month) < 1 || Number(month) > 12)) {
    return { problem: `month ${month}, but months run 01–12` };
  }
  const hourProblem = `hour ${hour}, but the hour is two digits, 00–23`;
  if (hour !== undefined && hour.length !== 2) return { problem: hourProblem };
  if (month !== undefined && day !== undefined) {
    const last = daysInMonth(Number(bound.year), Number(month));
    if (Number(day) < 1) return { problem: `day ${day}, but days start at 01`, rollover: 'day' };
    if (Number(day) > last) {
      return {
        problem: `day ${day}, but ${bound.year}-${month} has ${last} days`,
        rollover: 'day',
      };
    }
  }
  if (hour !== undefined && Number(hour) > 23) return { problem: hourProblem, rollover: 'hour' };
  return;
}

/**
 * Parse `YYYY`, `YYYY-Qn`, `YYYY-MM`, `YYYY-MM-DD`, or `YYYY-MM-DDTHH[±HH]`;
 * undefined for anything else, including a quarter outside 1–4 and a month,
 * day, or hour that does not exist.
 */
function parseBound(value: string): PeriodBound | undefined {
  const lexed = lexBound(value);
  if (!lexed || impossibleComponent(lexed) !== undefined) return;
  const bound: PeriodBound = { year: Number(lexed.year), month: 1, day: 1, precision: 'year' };
  if (lexed.quarter !== undefined) {
    const quarter = Number(lexed.quarter);
    if (quarter < 1 || quarter > 4) return;
    bound.month = quarter * 3 - 2;
    bound.precision = 'quarter';
    return bound;
  }
  if (lexed.month === undefined) return bound;
  bound.month = Number(lexed.month);
  bound.precision = 'month';
  if (lexed.day === undefined) return bound;
  bound.day = Number(lexed.day);
  bound.precision = 'day';
  if (lexed.hour === undefined) return bound;
  bound.hour = Number(lexed.hour);
  bound.precision = 'hour';
  if (lexed.offset !== undefined) bound.offsetHours = Number(lexed.offset);
  return bound;
}

/**
 * True when `value` is written in one of the period shapes without a UTC
 * offset (`2024-02-01T02`, `2024-02-01`, `2024`) — the bounds EIA answers with
 * HTTP 500 at `local-hourly`, whatever their components. A shape outside them
 * is false: EIA is left to judge it.
 */
export function lacksUtcOffset(value: string): boolean {
  const bound = lexBound(value);
  return bound !== undefined && bound.offset === undefined;
}

/** Frequencies whose period is a day or an hour, which every rolled-over day or hour leaves. */
const DAY_OR_HOUR_FREQUENCIES = new Set(['daily', 'hourly', 'local-hourly']);

/**
 * Frequencies whose period is a week-ending date. A day the month lacks names
 * no day to select from (and draws HTTP 500 in the strict `YYYY-MM-DD` shape);
 * an hour 24–99 rolls a real day forward by at most four days, which selects
 * the period the named day selects unless a period date falls in between — a
 * matter of the route's weekly calendar, which only the periods EIA answers
 * with reveal (`rolledWeekBound`).
 */
const WEEK_FREQUENCIES = new Set(['weekly', 'four-week-average']);

/**
 * Why EIA would not read `value` as the period it names at `frequency`, or
 * undefined when it would — measured against live EIA in every bound shape at
 * every frequency. A month outside 01–12 names no period, and EIA's reading of
 * it flips with the side and the frequency (`2024-13` is 2025-01 as a monthly
 * start, 2024-12 as a monthly end); an hour that is not two digits (`T5`,
 * `T005`) draws HTTP 500. Both are refused at any frequency, and with none
 * known (`frequency` undefined). A day the month lacks — February 29 outside a
 * leap year included — or an hour 24–99 rolls over as `Date.UTC` does
 * (`2024-02-30` is March 1, `T24` the next day's 00), or draws HTTP 500 in the
 * one shape each frequency parses strictly. It is refused when the rollover
 * leaves the period the bound's year, month, and day name, which it always
 * does at daily, hourly, and local-hourly, and goes through when it stays
 * inside it: `2024-02-30` at quarterly or annual, `2024-01-15T99` at monthly.
 * At weekly and four-week-average a day the month lacks is refused and an hour
 * 24–99 is left to EIA (`WEEK_FREQUENCIES`): start `2024-02-01T24` selects the
 * same week as `2024-02-01` on a route whose weeks end on Fridays, and where
 * the rolled day steps over a week-ending date, `rolledWeekBound` discloses it
 * once EIA has answered. With no frequency known, or one this module does not
 * model, the rollover is left to EIA. An out-of-range UTC offset reads
 * leniently and an out-of-range quarter draws EIA's own 400, so neither is
 * checked.
 */
export function impossiblePeriod(value: string, frequency: string | undefined): string | undefined {
  const bound = lexBound(value);
  const impossible = bound && impossibleComponent(bound);
  if (!impossible) return;
  if (impossible.rollover === undefined) return impossible.problem;
  if (frequency === undefined) return;
  if (DAY_OR_HOUR_FREQUENCIES.has(frequency)) return impossible.problem;
  if (WEEK_FREQUENCIES.has(frequency)) {
    return impossible.rollover === 'day' ? impossible.problem : undefined;
  }
  return rollsOutOfPeriod(bound, frequency) ? impossible.problem : undefined;
}

/**
 * Whether the day and hour of `bound` roll it out of the period its year and
 * month select at a frequency coarser than a day — false at a frequency this
 * module does not model. Both periods come from `Date.UTC`, so its reading of
 * a two-digit year as 19xx applies to each alike.
 */
function rollsOutOfPeriod(bound: LexedBound, frequency: string): boolean {
  const year = Number(bound.year);
  const month = Number(bound.month);
  const periodAt = (epochMs: number) => {
    const date = new Date(epochMs);
    return selectedPeriod(
      { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: 1, precision: 'month' },
      'start',
      frequency,
    );
  };
  const named = periodAt(Date.UTC(year, month - 1, 1));
  const read = periodAt(Date.UTC(year, month - 1, Number(bound.day), Number(bound.hour ?? 0)));
  return named !== undefined && read !== undefined && named.key !== read.key;
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** A position on the frequency's own axis plus the period label it renders as. */
interface SelectedPeriod {
  key: number;
  label: string;
}

function dayPeriod(year: number, month: number, day: number): SelectedPeriod {
  return {
    key: Date.UTC(year, month - 1, day) / DAY_MS,
    label: `${year}-${pad(month)}-${pad(day)}`,
  };
}

function hourPeriod(epochMs: number): SelectedPeriod {
  const d = new Date(epochMs);
  return {
    key: epochMs / HOUR_MS,
    label: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())} UTC`,
  };
}

/**
 * The period `bound` selects as `side` at `frequency`, or undefined when the
 * frequency is one this module does not model or the bound cannot be read at
 * it (a `local-hourly` bound without an offset).
 */
function selectedPeriod(
  bound: PeriodBound,
  side: 'start' | 'end',
  frequency: string,
): SelectedPeriod | undefined {
  const { year, month, day } = bound;
  switch (frequency) {
    case 'annual':
      return { key: year, label: String(year) };
    case 'quarterly': {
      const quarter = Math.ceil(month / 3);
      return { key: year * 4 + quarter - 1, label: `${year}-Q${quarter}` };
    }
    case 'monthly':
      return { key: year * 12 + month - 1, label: `${year}-${pad(month)}` };
    case 'weekly':
    case 'four-week-average':
    case 'daily':
      return dayPeriod(year, month, day);
    case 'hourly': {
      // An hour without an offset is a UTC hour; anything else is read as its day.
      const hour =
        bound.hour !== undefined && bound.offsetHours === undefined
          ? bound.hour
          : side === 'start'
            ? 0
            : 23;
      return hourPeriod(Date.UTC(year, month - 1, day, hour));
    }
    case 'local-hourly':
      if (bound.hour === undefined || bound.offsetHours === undefined) return;
      return hourPeriod(Date.UTC(year, month - 1, day, bound.hour) - bound.offsetHours * HOUR_MS);
    default:
      return;
  }
}

/** Verified response shapes. An hourly date-only end already covers the entire day. */
const FORMATS = new Map<string, { format: string; precision: Precision }>([
  ['annual', { format: 'YYYY', precision: 'year' }],
  ['quarterly', { format: 'YYYY-"Q"Q', precision: 'quarter' }],
  ['monthly', { format: 'YYYY-MM', precision: 'month' }],
  ['weekly', { format: 'YYYY-MM-DD', precision: 'day' }],
  ['four-week-average', { format: 'YYYY-MM-DD', precision: 'day' }],
  ['daily', { format: 'YYYY-MM-DD', precision: 'day' }],
  ['hourly', { format: 'YYYY-MM-DD"T"HH24', precision: 'hour' }],
  ['local-hourly', { format: 'YYYY-MM-DD"T"HH24TZH', precision: 'hour' }],
]);
const PRECISION_ORDER: readonly Precision[] = ['year', 'quarter', 'month', 'day', 'hour'];

/**
 * The bound naming the last period of a coarse end's span at `frequency`
 * (`2023` → `2023-12` at monthly, `2024-02` → `2024-02-29` at daily) — the end
 * a caller who meant the whole span would pass — or undefined when `end` is
 * not coarser than the frequency resolves.
 */
function spanEnd(end: PeriodBound, frequency: string): string | undefined {
  if (frequency === 'local-hourly') return;
  const resolution = frequency === 'hourly' ? 'day' : FORMATS.get(frequency)?.precision;
  if (!resolution) return;
  if (PRECISION_ORDER.indexOf(end.precision) >= PRECISION_ORDER.indexOf(resolution)) return;
  const lastMonth =
    end.precision === 'year' ? 12 : end.precision === 'quarter' ? end.month + 2 : end.month;
  if (frequency === 'quarterly') return `${end.year}-Q4`;
  if (frequency === 'monthly') return `${end.year}-${pad(lastMonth)}`;
  const lastDay = daysInMonth(end.year, lastMonth);
  return `${end.year}-${pad(lastMonth)}-${pad(lastDay)}`;
}

/**
 * The explanation for a range whose `start` selects a later period than its
 * `end` at `frequency` — the frequency EIA reports for the response — naming
 * the period each bound selected and the end that fixes it. Undefined when the
 * range is ordered, when either bound is not one of the accepted period
 * shapes, when only one bound carries a UTC offset, or when the frequency is
 * not one whose bound reading has been measured against EIA (annual,
 * quarterly, monthly, weekly, four-week-average, daily, hourly, local-hourly).
 */
export function invertedRange(start: string, end: string, frequency: string): string | undefined {
  const startBound = parseBound(start);
  const endBound = parseBound(end);
  if (!startBound || !endBound) return;
  if ((startBound.offsetHours === undefined) !== (endBound.offsetHours === undefined)) return;
  const from = selectedPeriod(startBound, 'start', frequency);
  const to = selectedPeriod(endBound, 'end', frequency);
  if (!from || !to || from.key <= to.key) return;

  const widened = spanEnd(endBound, frequency);
  const widenedBound = widened === undefined ? undefined : parseBound(widened);
  const widenedPeriod = widenedBound && selectedPeriod(widenedBound, 'end', frequency);
  const fix =
    widened !== undefined && widenedPeriod && from.key <= widenedPeriod.key
      ? `To request all of ${end}, pass end ${JSON.stringify(widened)}.`
      : 'Swap start and end.';
  const condition = widened ? ' if this route takes the coarse end as its first period' : '';
  return `Date range is inverted at the effective ${frequency} frequency${condition}: start ${JSON.stringify(start)} selects ${from.label}, after end ${JSON.stringify(end)}, which selects ${to.label}. ${fix}`;
}

/** Exclusive UTC end of a row's period. Weekly series carry the week-ending date. */
function periodEndMs(bound: PeriodBound): number {
  const { year, month, day, hour, offsetHours } = bound;
  if (hour !== undefined)
    return dayNumber(year, month, day) * DAY_MS + (hour + 1 - (offsetHours ?? 0)) * HOUR_MS;
  if (bound.precision === 'day') return dayNumber(year, month, day + 1) * DAY_MS;
  const months = bound.precision === 'year' ? 12 : bound.precision === 'quarter' ? 3 : 1;
  return dayNumber(year, month + months, 1) * DAY_MS;
}

/** Describe only periods visible in the supplied population, irrespective of sort order or total. */
export function periodNotices(
  { frequency, dateFormat }: { frequency: string; dateFormat: string },
  rows: readonly DataRow[],
  now: Date,
  page: { start?: string | undefined; end?: string | undefined } | 'staged' = {},
): { bounds?: string; unfinished?: string } {
  const shape = FORMATS.get(frequency);
  if (!shape || shape.format !== dateFormat) return {};
  let earliest: string | undefined;
  let earliestMs = Infinity;
  let latest: string | undefined;
  let latestMs = -Infinity;
  let count = 0;
  for (const { period, history } of rows) {
    if (!period) continue;
    const bound = parseBound(period);
    if (!bound || bound.precision !== shape.precision) continue;
    if ((frequency === 'local-hourly') !== (bound.offsetHours !== undefined)) continue;
    if (bound.offsetHours !== undefined && (bound.offsetHours < -12 || bound.offsetHours > 14))
      continue;
    const endMs = periodEndMs(bound);
    if (endMs > latestMs) {
      latestMs = endMs;
      latest = period;
    }
    if (endMs <= now.getTime() || history?.trim()) continue;
    count++;
    if (endMs < earliestMs) {
      earliestMs = endMs;
      earliest = period;
    }
  }
  const result: { bounds?: string; unfinished?: string } = {};
  if (earliest) {
    const asOf =
      shape.precision === 'hour'
        ? now.toISOString().slice(0, 19).replace('T', ' ')
        : now.toISOString().slice(0, 10);
    const population = page === 'staged' ? 'staged' : 'inline';
    result.unfinished = `${count} of ${rows.length} ${population} ${rows.length === 1 ? 'row' : 'rows'} ${count === 1 ? 'lacks' : 'lack'} a history marker for periods that have not ended as of ${asOf} UTC, starting with ${earliest}. Values may be estimates or forecasts.`;
  }
  if (page === 'staged') return result;
  const guidance: string[] = [];
  for (const side of ['start', 'end'] as const) {
    const value = page[side];
    const bound = value && parseBound(value);
    if (!bound) continue;
    const last = spanEnd(bound, frequency);
    if (!last) continue;
    const first =
      frequency === 'monthly'
        ? `${bound.year}-${pad(bound.month)}`
        : frequency === 'quarterly'
          ? `${bound.year}-Q1`
          : `${bound.year}-${pad(bound.month)}-01`;
    guidance.push(
      side === 'start'
        ? `start "${value}" begins at ${first}.`
        : `end "${value}" can stop at ${first} or extend later. This depends on the route. Use ${last} as end to request the full ${bound.precision}.`,
    );
  }
  if (guidance.length) {
    const observed = latest ? ` Latest period on this page: ${latest}.` : '';
    result.bounds = `At the effective ${frequency} frequency (${dateFormat}), ${guidance.join(' The ')}${observed} Submitted bounds were preserved.`;
  }
  return result;
}

/** Days since 1970-01-01; unlike `Date.UTC`, a year before 100 stays that year. */
function dayNumber(year: number, month: number, day: number): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getTime() / DAY_MS;
}

function dayLabel(dayNo: number): string {
  const date = new Date(dayNo * DAY_MS);
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function weekday(dayNo: number): number {
  return ((dayNo % 7) + 7) % 7;
}

/**
 * The notice for a `weekly` or `four-week-average` bound with an hour 24–99,
 * which `impossiblePeriod` sends — given the frequency EIA reports and the
 * `period` of each row it returned — or undefined when there is nothing to
 * disclose. EIA reads such a bound as its day plus ⌊hour/24⌋, any UTC offset
 * ignored, and compares that day as a date (measured on Friday- and
 * Monday-ending routes), so it selects another week than the named day when a
 * period date falls between them: from the named day to the day before the
 * read one for a start, which leaves that date out of the range, and from the
 * day after the named one through the read one for an end, which takes it in.
 * A route's weekly periods share a weekday and a rollover spans at most four
 * days, so the weekdays of the returned periods place any period date in that
 * gap; none there is undefined. Whether the route has a row at that date —
 * none past either end of its data — only another request could tell, so the
 * notice speaks of the range. With no dated period to place one from (no rows),
 * the notice names EIA's reading and the date-only bound alone.
 */
export function rolledWeekBound(
  side: 'start' | 'end',
  value: string,
  frequency: string,
  periods: ReadonlyArray<string | null | undefined>,
): string | undefined {
  if (!WEEK_FREQUENCIES.has(frequency)) return;
  const bound = lexBound(value);
  if (!bound || impossibleComponent(bound)?.rollover !== 'hour') return;
  const named = dayNumber(Number(bound.year), Number(bound.month), Number(bound.day));
  const days = Math.floor(Number(bound.hour) / 24);

  const periodWeekdays = new Set<number>();
  for (const period of periods) {
    const date = period ? parseBound(period) : undefined;
    if (date?.precision === 'day')
      periodWeekdays.add(weekday(dayNumber(date.year, date.month, date.day)));
  }

  const dateOnly = `${bound.year}-${bound.month}-${bound.day}`;
  const carry = days === 1 ? 'into the next day' : `${days} days forward`;
  const reading = `At the effective ${frequency} frequency, EIA read ${side} ${JSON.stringify(value)} as ${dayLabel(named + days)} (hour ${bound.hour} carries ${carry})`;
  const preserved = 'The submitted bound was preserved.';
  if (periodWeekdays.size === 0) {
    return `${reading}; pass ${side} ${JSON.stringify(dateOnly)} to have it read as the day it names. ${preserved}`;
  }
  const first = side === 'start' ? named : named + 1;
  const gap = Array.from({ length: days }, (_, i) => first + i);
  const stepped = gap.find((dayNo) => periodWeekdays.has(weekday(dayNo)));
  if (stepped === undefined) return;
  const effect =
    side === 'start'
      ? `so the range left out any period dated ${dayLabel(stepped)}; pass start ${JSON.stringify(dateOnly)} to include it`
      : `so the range took in any period dated ${dayLabel(stepped)}; pass end ${JSON.stringify(dateOnly)} to leave it out`;
  return `${reading}, ${effect}. ${preserved}`;
}
