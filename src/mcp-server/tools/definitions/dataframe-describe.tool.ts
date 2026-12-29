/**
 * @fileoverview Tool definition for eia_dataframe_describe. Lists canvas
 * dataframes staged by eia_query_route or eia_dataframe_query with
 * provenance, expiry, row count, and column schema. Reconciles stored provenance against the canvas's
 * live tables before responding so the list is always current, and reports a
 * name that does not resolve as a miss against the staged set rather than as an
 * empty workspace.
 * @module mcp-server/tools/definitions/dataframe-describe.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getCanvasBridge } from '@/services/canvas-bridge/canvas-bridge.js';
import { describeRange } from '../describe-range.js';

const stagedRange = z.object({
  first_row: z.number().describe('First staged row, counting from one in the upstream result.'),
  last_row: z.number().describe('Last staged row, inclusive.'),
  total: z.number().describe('Total matching rows reported by EIA.'),
});

export const dataframeDescribeTool = tool('eia_dataframe_describe', {
  title: 'Describe EIA Dataframes',
  description:
    'List dataframes staged by eia_query_route (stage: true) or eia_dataframe_query (register_as), with provenance, expiry, row count, and live DuckDB column types. Pass a name to inspect one dataframe or omit it to list all active dataframes for this tenant. A missing name returns found=false alongside the active names. Listing removes stale entries without extending expiry. Only an eia_dataframe_query statement referencing a dataframe extends its expiry.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },

  errors: [
    {
      reason: 'canvas_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'DataCanvas service is not configured for this deployment.',
      recovery:
        'Dataframes are turned off on this deployment; page eia_query_route results inline with offset instead, or ask the server operator to enable DataCanvas.',
    },
  ],

  input: z.object({
    name: z
      .string()
      .optional()
      .describe(
        'df_<id> handle or register_as name. Omit or pass "" to list all active dataframes.',
      ),
  }),

  output: z.object({
    requested_name: z
      .string()
      .optional()
      .describe('Echo of the name input. Absent when no name was supplied.'),
    found: z
      .boolean()
      .optional()
      .describe(
        'True when the requested name is staged, false when it is not. Absent when no name was supplied — an unscoped list has nothing to resolve.',
      ),
    active_names: z
      .array(z.string())
      .describe(
        'Every staged handle and register_as name for this tenant, regardless of the requested scope. On a miss these are the names that are still usable.',
      ),
    dataframes: z
      .array(
        z
          .object({
            name: z.string().describe('Canvas table name (df_<id> or register_as).'),
            source_tool: z.string().describe('Tool that produced this dataframe.'),
            query_params: z
              .record(z.string(), z.unknown())
              .describe('Input parameters the source tool was called with.'),
            created_at: z.string().describe('ISO 8601 creation timestamp.'),
            expires_at: z
              .string()
              .optional()
              .describe(
                'ISO 8601 expiry, extended each time an eia_dataframe_query statement references this dataframe. Reading it here does not extend it. Absent when the dataframe carries no expiry of its own and follows the canvas lifecycle.',
              ),
            row_count: z.number().describe('Rows materialized in the dataframe.'),
            staged_range: stagedRange
              .optional()
              .describe('Rows of the original EIA result staged by eia_query_route.'),
            partial_sources: z
              .array(
                stagedRange
                  .extend({
                    name: z
                      .string()
                      .describe('Original route table name at the time of the SQL query.'),
                  })
                  .describe('A route table that held only part of its upstream result.'),
              )
              .optional()
              .describe(
                'Partial route inputs inherited by register_as, including through earlier saved queries.',
              ),
            coverage_unknown: z
              .boolean()
              .optional()
              .describe('True when source coverage could not be established for every input.'),
            truncated: z
              .boolean()
              .describe(
                'True when staging stopped before the last matching row. Rows before the requested offset do not count.',
              ),
            max_rows: z
              .number()
              .optional()
              .describe('Materialization cap that produced truncated, when applicable.'),
            column_schema: z
              .array(
                z
                  .object({
                    name: z.string().describe('Column name.'),
                    type: z
                      .string()
                      .describe('DuckDB column type, including decimal precision and scale.'),
                    nullable: z.boolean().describe('Whether the column permits NULL.'),
                  })
                  .describe('A column in the dataframe schema.'),
              )
              .describe(
                'Live columns in table order. Route data values are nullable VARCHAR. Tables created with register_as retain their SQL types.',
              ),
          })
          .describe('A canvas dataframe entry.'),
      )
      .describe(
        'Dataframes matching the requested scope, newest first. Empty when nothing is staged, or when a supplied name does not resolve — read found and active_names to tell those apart.',
      ),
  }),

  async handler(input, ctx) {
    const bridge = getCanvasBridge();
    if (!bridge) {
      throw ctx.fail('canvas_unavailable', 'DataCanvas is not configured on this server.');
    }

    // Always list unscoped, then narrow locally: the full set is what
    // distinguishes "that handle is not staged" from "nothing is staged", and
    // it is what a caller who mistyped a handle needs back.
    const entries = await bridge.describe(ctx);
    const scoped = input.name ? entries.filter((e) => e.tableName === input.name) : entries;

    return {
      ...(input.name && {
        requested_name: input.name,
        found: scoped.length > 0,
      }),
      active_names: entries.map((meta) => meta.tableName),
      dataframes: scoped.map((meta) => ({
        name: meta.tableName,
        source_tool: meta.sourceTool,
        query_params: meta.queryParams,
        created_at: meta.createdAt,
        expires_at: meta.expiresAt,
        row_count: meta.rowCount,
        ...(meta.range && { staged_range: meta.range }),
        ...(meta.partialSources && { partial_sources: meta.partialSources }),
        ...(meta.coverageUnknown && { coverage_unknown: true }),
        truncated: meta.truncated,
        ...(meta.maxRows !== undefined && { max_rows: meta.maxRows }),
        column_schema: meta.columnSchema.map((c) => ({
          name: c.name,
          type: c.engineType ?? c.type,
          nullable: c.nullable ?? true,
        })),
      })),
    };
  },

  format: (result) => {
    const active =
      result.active_names.length > 0
        ? `${result.active_names.length} active dataframe(s): ${result.active_names.join(', ')}`
        : 'No active dataframes';

    if (result.requested_name !== undefined && result.dataframes.length === 0) {
      return [{ type: 'text', text: `${result.requested_name} not found. ${active}.` }];
    }

    const heading =
      result.requested_name !== undefined
        ? `**${result.requested_name}** is staged. ${active}.`
        : `**${active}.**`;

    if (result.dataframes.length === 0) {
      return [{ type: 'text', text: heading }];
    }

    const lines: string[] = [`${heading}\n`];
    for (const df of result.dataframes) {
      const truncated = df.truncated
        ? ` (truncated${df.max_rows != null ? ` at ${df.max_rows}` : ''})`
        : '';
      lines.push(`### ${df.name}`);
      lines.push(`- Source: ${df.source_tool}`);
      lines.push(`- Rows: ${df.row_count}${truncated}`);
      if (df.staged_range) lines.push(`- Staged ${describeRange(df.staged_range)}`);
      for (const source of df.partial_sources ?? []) {
        lines.push(`- Partial source: ${source.name}, ${describeRange(source)}`);
      }
      if (df.coverage_unknown) lines.push('- Source coverage is unknown for one or more inputs.');
      lines.push(
        `- Created: ${df.created_at}${df.expires_at ? ` — Expires: ${df.expires_at}` : ''}`,
      );
      /**
       * `structuredContent` drops undefined-valued keys on serialization, so
       * rendering them here would put parameters in `content[]` that the
       * structured surface never reported — and `JSON.stringify(undefined)`
       * renders them as the literal `undefined` rather than as a value.
       */
      const paramEntries = Object.entries(df.query_params).filter(([, v]) => v !== undefined);
      if (paramEntries.length > 0) {
        const params = paramEntries.map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ');
        lines.push(`- Params: ${params}`);
      }
      const cols = df.column_schema
        .map((c) => `${c.name}:${c.type}(nullable=${c.nullable})`)
        .join(', ');
      lines.push(`- Columns: ${cols}`);
      lines.push('');
    }

    return [{ type: 'text', text: lines.join('\n').trimEnd() }];
  },
});
