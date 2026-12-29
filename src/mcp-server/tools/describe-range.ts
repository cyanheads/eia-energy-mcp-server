/**
 * @fileoverview Shared range wording for dataframe descriptions and SQL notices.
 * @module mcp-server/tools/describe-range
 */
import type { StagedRange } from '@/services/canvas-bridge/canvas-bridge.js';

/** Render an inclusive range in the same units as the staged preview. */
export function describeRange(range: StagedRange): string {
  return `rows ${range.first_row.toLocaleString()}–${range.last_row.toLocaleString()} of ${range.total.toLocaleString()}`;
}
