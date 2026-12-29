/**
 * @fileoverview Filter diagnostics from complete results and cached facet vocabularies.
 * @module services/eia/filter-value-notice
 */

import type { DataRow, Facet } from './types.js';

/**
 * EIA treats these filters as numbers. Other digit strings are codes:
 * generatorid 01 and 1 select different generators, and coal sector 01
 * does not select sector 1. AEO and IEO share tableId across editions.
 */
const numericFacets = new Map<string, string[]>([
  ['coal/shipments/mine-aggregates', ['mineMSHAId']],
  ['coal/shipments/receipts', ['mineMSHAId', 'mineCountyId', 'plantId']],
  ['coal/mine-production', ['mineCountyId']],
  ['coal/shipments/plant-aggregates', ['plant']],
  ['coal/shipments/by-mine-by-plant', ['mineMSHAId', 'plantId']],
  ['co2-emissions/co2-emissions-and-carbon-coefficients', ['sectorId', 'fuelId']],
  ['electricity/electric-power-operational-data', ['sectorid']],
  ['electricity/facility-fuel', ['plantCode']],
  ['electricity/operating-generator-capacity', ['plantid']],
  ['international', ['productId', 'activityId', 'dataFlagId']],
  ['nuclear-outages/generator-nuclear-outages', ['facility', 'generator']],
  ['nuclear-outages/facility-nuclear-outages', ['facility']],
]);

/**
 * EIA accepts +9, 9.0 and 9e0. Compare integer significands and their powers
 * of ten without rounding the ID or expanding a caller-supplied exponent.
 */
function numericId(value: string): string {
  const match = /^\+?(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(value.trim());
  if (!match) return value;
  const [, whole, fraction = '', exponent = '0'] = match;
  const digits = `${whole}${fraction}`.replace(/^0+/, '');
  if (!digits) return '0';
  let end = digits.length;
  while (digits[end - 1] === '0') end--;
  const power = Number(exponent) - fraction.length + (digits.length - end);
  if (!Number.isSafeInteger(power) || power < 0) return value;
  return `${digits.slice(0, end)}e${power}`;
}

/** A returned ID overrides any vocabulary miss, even on an incomplete page. */
export function filterValueNotices(
  route: string,
  id: string,
  submitted: string | string[],
  rows: readonly DataRow[],
  complete: boolean,
  vocabulary: Facet | undefined,
): string[] {
  let compareRows = complete && Array.isArray(submitted) && submitted.length > 1;
  if (!compareRows && !vocabulary) return [];
  const numeric =
    numericFacets.get(route)?.includes(id) ||
    (id === 'tableId' && (route.startsWith('aeo/') || route.startsWith('ieo/')));
  const key = numeric ? numericId : (value: string) => value;
  const missing = new Map<string, string>();
  for (const value of Array.isArray(submitted) ? submitted : [submitted]) {
    const k = key(value);
    if (!missing.has(k)) missing.set(k, value);
  }
  if (missing.size < 2) compareRows = false;
  for (const row of rows) {
    const value = row[id];
    if (typeof value !== 'string') {
      compareRows = false;
      if (!vocabulary) return [];
      continue;
    }
    missing.delete(key(value));
    if (!missing.size) return [];
  }

  const notices: string[] = [];
  if (vocabulary) {
    const unknown = new Map(missing);
    for (const entry of vocabulary.values) {
      unknown.delete(key(entry.id));
      if (!unknown.size) break;
    }
    if (unknown.size) {
      notices.push(vocabularyNotice(vocabulary, [...unknown.values()]));
      for (const k of unknown.keys()) missing.delete(k);
    }
  }
  if (compareRows && missing.size) {
    notices.push(
      `Filter ${id} ${missing.size === 1 ? 'value' : 'values'} ${Array.from(missing.values(), (value) => JSON.stringify(value)).join(', ')} returned no rows for these filters and dates.`,
    );
  }
  return notices;
}

function vocabularyNotice(facet: Facet, missing: string[]): string {
  const ids = Map.groupBy(facet.values, ({ id }) => id.toLowerCase());
  const labels = new Map<string, Facet['values'][number] | null>();
  for (const entry of facet.values) {
    for (const label of [entry.name, entry.alias]) {
      if (!label) continue;
      const folded = label.toLowerCase();
      const previous = labels.get(folded);
      // One ID can supply both spellings. A second ID makes the label ambiguous.
      labels.set(folded, previous === undefined || previous?.id === entry.id ? entry : null);
    }
  }
  const suggestions: string[] = [];
  for (const value of missing) {
    const key = value.toLowerCase();
    const matches = ids.get(key);
    const label = labels.get(key);
    if (matches) {
      suggestions.push(
        `For ${JSON.stringify(value)}, did you mean ${matches.map(({ id }) => JSON.stringify(id)).join(' or ')}?`,
      );
    } else if (label) {
      suggestions.push(
        `For ${JSON.stringify(value)}, did you mean ${JSON.stringify(label.id)} (${label.name})?`,
      );
    }
  }
  return `Filter ${facet.id} ${missing.length === 1 ? 'value' : 'values'} ${missing.map((value) => JSON.stringify(value)).join(', ')} ${missing.length === 1 ? 'is' : 'are'} not in the complete cached vocabulary.${suggestions.length > 0 ? ` Facet values are case-sensitive; ${suggestions.join(' ')}` : ''} The submitted filter was preserved.`;
}
