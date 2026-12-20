/**
 * @fileoverview Filter diagnostics from the complete vocabulary cached by describe.
 * @module services/eia/filter-value-notice
 */

import type { DataRow, Facet } from './types.js';

/** Diagnose a fresh, complete facet without changing the caller's filters. */
export function filterValueNotice(
  facet: Facet,
  submitted: string | string[],
  rows: readonly DataRow[],
): string | undefined {
  const missing = new Set(Array.isArray(submitted) ? submitted : [submitted]);
  for (const { id } of facet.values) missing.delete(id);
  if (!missing.size) return;

  // A row on any page outweighs an omission in the vocabulary.
  for (const row of rows) {
    const value = row[facet.id];
    if (typeof value !== 'string') continue;
    missing.delete(value);
    if (!missing.size) return;
  }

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
  return `Filter ${facet.id} ${missing.size === 1 ? 'value' : 'values'} ${Array.from(missing, (value) => JSON.stringify(value)).join(', ')} ${missing.size === 1 ? 'is' : 'are'} not in the complete cached vocabulary.${suggestions.length > 0 ? ` Facet values are case-sensitive; ${suggestions.join(' ')}` : ''} The submitted filter was preserved.`;
}
