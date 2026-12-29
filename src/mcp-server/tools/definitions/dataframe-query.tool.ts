/**
 * @fileoverview Tool definition for eia_dataframe_query. Runs a single-statement
 * SELECT against canvas dataframes registered by eia_query_route's opt-in
 * staging path. Read-only enforcement in the framework SQL gate: text deny-list,
 * statement count, statement type, parse-tree function and file-reference check,
 * EXPLAIN-plan walk, and system-catalog deny (denySystemCatalogs), over a DuckDB
 * engine that runs with external file access off.
 * EIA data values are VARCHAR — cast to DOUBLE for arithmetic.
 * Two bounds can end the inline rows and each gets its own disclosure:
 * `row_limit` drops rows the canvas never counted (`truncated`, `totalRows` is
 * then the cap), while `preview` only narrows the inline slice of what is in
 * hand.
 * @module mcp-server/tools/definitions/dataframe-query.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getCanvasBridge } from '@/services/canvas-bridge/canvas-bridge.js';
import { clampCount, countSchema, modeDescription } from '../count-limit.js';
import { describeRange } from '../describe-range.js';
import { literalTableCell, tableRow } from '../literal-table-cell.js';

/**
 * Most rows one statement materializes — the canvas provider's default row
 * ceiling (`CANVAS_DEFAULT_ROW_LIMIT`), past which it refuses the query.
 */
const MAX_ROW_LIMIT = 10_000;

/** Inline rows when the caller names no preview, lowered to a smaller row_limit. */
const DEFAULT_PREVIEW = 25;

/** The handler's return value, which `format()` renders. */
interface DataframeQueryResult {
  columns: string[];
  expires_at?: string | undefined;
  registered_as?: string | undefined;
  rows: Array<Record<string, unknown>>;
}

/** The markdown `format()` returns. */
function renderQueryResult(result: DataframeQueryResult): string {
  const lines: string[] = [];
  if (result.registered_as) {
    lines.push(
      `Registered as ${result.registered_as} (expires ${result.expires_at ?? 'unknown'}).`,
    );
  }
  lines.push(
    `| ${result.columns.map(literalTableCell).join(' | ')} |`,
    `| ${result.columns.map(() => '---').join(' | ')} |`,
  );
  for (const row of result.rows) lines.push(tableRow(row, result.columns));
  // The blank line ends the header-only table, which would otherwise take the note as a row.
  if (result.rows.length === 0) lines.push('', '_No rows._');
  return lines.join('\n');
}

export const dataframeQueryTool = tool('eia_dataframe_query', {
  title: 'Query EIA Dataframes',
  description:
    'Run a single-statement SELECT against canvas dataframes registered by eia_query_route calls that passed stage: true — a query that staged nothing leaves no table to select from. Standard DuckDB SQL — joins, aggregates, window functions, CTEs all supported. Reference dataframes by the df_<id> handles returned by eia_query_route or listed by eia_dataframe_describe. Read-only: writes, DDL, DROP, COPY, PRAGMA, ATTACH, file reads (read_* functions or a quoted file path), engine-setting functions (current_setting), and SQL built from a string (query_table) are rejected. System catalogs are denied: information_schema, pg_catalog, and the DuckDB internal metadata views (duckdb_tables, duckdb_columns, and the other duckdb_ views; sqlite_master and the other sqlite_ views; pragma_database_list; pg_class, pg_tables, and the other pg_ views) are refused as whole words anywhere in the statement outside string literals and comments, column aliases and CTE names included, as is any duckdb_<name>() call. A register_as name spelled like one of them is refused, since no statement could select from a table so named. Data values staged by eia_query_route are VARCHAR — use CAST(col AS DOUBLE) for arithmetic and aggregation. Optional register_as chains results as a new dataframe with a fresh expiry and the SQL result types. Every dataframe named in the statement has its expiry extended by the query. Inline rows stop at preview; a result cut short says how to reach the rest, including paging a register_as table with LIMIT/OFFSET and no ORDER BY, which keeps the order the preview showed.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },

  errors: [
    {
      reason: 'denied_function',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ValidationError,
      when: 'SQL calls a denied function, including engine settings, file reads, or SQL built from strings.',
      recovery:
        'Select from staged dataframes using ordinary SQL expressions; eia_dataframe_describe lists their columns.',
    },
    {
      reason: 'multi_statement',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ValidationError,
      when: 'SQL contains more than one statement.',
      recovery:
        'Chain the statements with register_as: each eia_dataframe_query call can stage its result as a dataframe the next call selects from.',
    },
    {
      reason: 'sql_read_only',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ValidationError,
      when: "SQL names a file instead of a staged table (a quoted path such as 'data.csv'), or the engine refuses it as a write.",
      recovery:
        'Use eia_dataframe_describe to list staged tables. To persist a SELECT result, pass register_as.',
    },
    {
      reason: 'canvas_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'DataCanvas service is not configured for this deployment.',
      recovery:
        'Dataframes are turned off on this deployment; page eia_query_route results inline with offset instead, or ask the server operator to enable DataCanvas.',
    },
    {
      reason: 'system_catalog_access',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ValidationError,
      when: 'SQL names a denied system catalog — information_schema, pg_catalog, a DuckDB internal metadata view (duckdb_tables, sqlite_master, pg_class, pg_tables, …), or a duckdb_<name>() call — anywhere in the statement outside string literals and comments, a column alias or CTE name included, or register_as is spelled like one.',
      recovery:
        'Rename any column alias, CTE, or register_as name that matches a system catalog. Use eia_dataframe_describe to list staged tables.',
    },
    {
      reason: 'missing_table',
      thrownBy: 'service',
      code: JsonRpcErrorCode.NotFound,
      when: 'SQL references a df_<id> table that is not staged — mistyped, already dropped, or past its expiry.',
      recovery:
        'Check the name with eia_dataframe_describe. Restage a route with eia_query_route and stage: true, or repeat the eia_dataframe_query call that set register_as.',
    },
    {
      reason: 'query_out_of_memory',
      thrownBy: 'service',
      code: JsonRpcErrorCode.DatabaseError,
      when: 'DuckDB ran out of canvas memory while running the query.',
      recovery:
        'Stage a smaller source with filters or a shorter date range in eia_query_route, then use the new table name in eia_dataframe_query.',
    },
    {
      reason: 'non_select_statement',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The statement is not a single read-only SELECT — writes, DDL, DROP, COPY, PRAGMA, ATTACH, and a PIVOT without an IN list are rejected.',
      recovery: 'To persist a result, pass register_as instead of writing to the canvas.',
    },
    {
      reason: 'invalid_sql',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ValidationError,
      when: 'DuckDB could not parse or bind the statement — a syntax error, or a column or alias that does not exist on the referenced dataframe.',
      recovery:
        'A hyphen in a preview column name is an underscore in the staged table (price-units is price_units, respondent-name is respondent_name), and EIA values are VARCHAR: CAST(col AS DOUBLE) before arithmetic or aggregation.',
    },
    {
      reason: 'register_as_clash',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ValidationError,
      when: 'register_as names a dataframe that is already staged for this tenant.',
      recovery:
        'Pass a different register_as name — any unused name works; eia_dataframe_describe lists the taken ones.',
    },
  ],

  input: z.object({
    sql: z
      .string()
      .min(1)
      .describe(
        'Single-statement SELECT against df_<id> or register_as tables. Route data columns are VARCHAR — use CAST(col AS DOUBLE) for arithmetic. Example: SELECT period, CAST(value AS DOUBLE) AS val FROM df_XXXXX ORDER BY period',
      ),
    register_as: z
      .string()
      .optional()
      .describe(
        'A nonempty name persists the result as a new dataframe with a fresh expiry. An empty string runs the query without registering a table and returns a notice. Use to chain analyses without re-running upstream queries. The name must be unused — reusing a staged name is rejected, and the fix is a different name, not dropping the existing dataframe. eia_dataframe_describe lists the names already taken. A name spelled like a denied system catalog (information_schema, pg_tables, duckdb_tables, sqlite_master, and the rest the tool description lists), in any case, is refused as system_catalog_access; a longer name that only contains one, such as pg_tables_2024, is accepted.',
      ),
    preview: countSchema('preview', 0, MAX_ROW_LIMIT)
      .optional()
      .meta(
        modeDescription(
          'Rows to include in the immediate response. Default 25; a larger value returns at most row_limit and says so. 0 returns none, useful when chaining via register_as.',
          'Rows to include in the immediate response. Default 25; at most 10,000, and a value above row_limit returns at most row_limit and says so. 0 returns none, useful when chaining via register_as.',
        ),
      ),
    row_limit: countSchema('row_limit', 1, MAX_ROW_LIMIT)
      .default(1000)
      .meta(
        modeDescription(
          'Hard cap on rows materialized. Default 1,000; a larger value returns at most 10,000 and says so. Rows past the cap are dropped without being counted — the response then carries truncated: true and a totalRows equal to the cap rather than a true total. Pass register_as to materialize the whole result instead and get an exact count.',
          'Hard cap on rows materialized. Default 1,000; at most 10,000. Rows past the cap are dropped without being counted — the response then carries truncated: true and a totalRows equal to the cap rather than a true total. Pass register_as to materialize the whole result instead and get an exact count.',
        ),
      ),
  }),

  output: z.object({
    columns: z.array(z.string()).describe('Column names in projection order.'),
    rows: z
      .array(
        z
          .object({})
          .passthrough()
          .describe('A result row with dynamic keys matching the SQL projection columns.'),
      )
      .describe('Inline rows, bounded by preview and row_limit.'),
    registered_as: z
      .string()
      .optional()
      .describe('Set when register_as was supplied and the new dataframe was materialized.'),
    expires_at: z
      .string()
      .optional()
      .describe(
        'ISO 8601 expiry for the newly registered dataframe, when applicable. Extended each time a later query references it.',
      ),
  }),

  enrichment: {
    totalRows: z
      .number()
      .describe(
        'Rows the query materialized. Exact when truncated is false — including on the register_as path, which stages and counts the whole result past row_limit. Equal to row_limit when truncated is true: a floor on the real match count, not a total.',
      ),
    returnedRows: z
      .number()
      .describe(
        'Rows included in this response. Below totalRows when preview ended the inline rows; the notice names how to reach the rest.',
      ),
    truncated: z
      .boolean()
      .describe(
        'True when row_limit cut the result: more rows matched than the cap and the remainder was dropped without being counted. False when every matching row was materialized, including on the register_as path, which counts the new dataframe exactly.',
      ),
    executedSql: z
      .string()
      .describe('Echo of the SQL statement that was executed — confirms the exact query that ran.'),
    notice: z
      .string()
      .optional()
      .describe(
        'Names partial source tables and their staged ranges, including through register_as, or indicates unknown source coverage. Reports skipped registration for an empty register_as and requested/effective row_limit and preview when clamped, including on short or empty results. When row_limit or preview ended the inline rows, names each bound and how to reach the rows it withheld (raise a bound below its cap, or page a register_as table with LIMIT/OFFSET and no ORDER BY).',
      ),
  },

  async handler(input, ctx) {
    const bridge = getCanvasBridge();
    if (!bridge) {
      throw ctx.fail('canvas_unavailable', 'DataCanvas is not configured on this server.');
    }

    const rowLimit = clampCount(
      ctx,
      'eia_dataframe_query',
      'row_limit',
      input.row_limit,
      MAX_ROW_LIMIT,
    );
    /**
     * `preview` is capped by this call's row_limit, since the canvas refuses a
     * preview larger than the rows it materializes. An omitted preview takes
     * the default, lowered without a notice to a smaller row_limit — the caller
     * asked for nothing that was cut.
     */
    const preview =
      input.preview === undefined
        ? { applied: Math.min(DEFAULT_PREVIEW, rowLimit.applied) }
        : clampCount(ctx, 'eia_dataframe_query', 'preview', input.preview, rowLimit.applied);

    const { result, meta, partialSources, coverageUnknown } = await bridge.query(ctx, input.sql, {
      ...(input.register_as && { registerAs: input.register_as }),
      preview: preview.applied,
      rowLimit: rowLimit.applied,
      sourceTool: 'eia_dataframe_query',
      queryParams: { sql: input.sql },
    });

    const truncated = result.truncated === true;
    const shown = result.rows.length;

    /**
     * How the inline rows were bounded and how to reach the rest. `row_limit`
     * (`truncated`) drops rows uncounted, so `totalRows` is then the cap, never
     * a total; `preview` only narrows the inline slice of what is in hand.
     * Paging points at a `register_as` table read with a bare LIMIT/OFFSET: the
     * canvas previews that table with `SELECT * FROM <name> LIMIT n`, and DuckDB
     * keeps a single table's stored order through LIMIT and OFFSET, so the
     * pages continue the preview with no row repeated or skipped. An ORDER BY
     * re-sorts — unstably, on VARCHAR — away from the order the preview showed.
     */
    const boundNotice = ((): string | undefined => {
      const shownText = shown.toLocaleString();
      const shownRows = `${shownText} row${shown === 1 ? '' : 's'}`;
      const rowLimitCut = `more rows matched than the row_limit cap of ${rowLimit.applied.toLocaleString()} and the remainder was dropped uncounted, so totalRows is that cap and not a total`;
      // A preview of 0 showed nothing, so paging starts at the first row with a default-sized page.
      const step = shown || DEFAULT_PREVIEW;
      // SQL numbers carry no digit grouping — `LIMIT 3,977` does not parse.
      const page = (table: string) =>
        `page it with SELECT * FROM ${table} LIMIT ${step} OFFSET ${shown}, raising OFFSET by ${step} for each further page (no ORDER BY: the table keeps the order the preview showed, and a sort reorders it).`;
      const stageAndPage = `with register_as to stage the whole result as a dataframe${truncated ? ' with an exact row count' : ''}, then ${page('<name>')}`;
      // An omitted preview below its default was lowered to row_limit, which preview never exceeds.
      const previewCap =
        input.preview !== undefined
          ? `preview capped the inline slice at ${preview.applied.toLocaleString()}`
          : preview.applied < DEFAULT_PREVIEW
            ? `preview capped the inline slice at ${preview.applied.toLocaleString()}, its default of ${DEFAULT_PREVIEW} lowered to row_limit`
            : `preview capped the inline slice (it defaults to ${DEFAULT_PREVIEW})`;
      if (truncated) {
        // A row_limit-cut result never carries a register_as table: that path counts the whole result.
        return shown < result.rowCount
          ? `Showing ${shownRows} — ${rowLimitCut}, and preview then ended the inline rows at ${shownText} of the ${result.rowCount.toLocaleString()} materialized. Raise preview to see more of them, or re-run ${stageAndPage}`
          : `Showing ${shownRows} — ${rowLimitCut}. ${rowLimit.applied < MAX_ROW_LIMIT ? 'Raise row_limit, or re-run' : 'Re-run'} with register_as to stage the whole result as a new dataframe, which reports an exact row count.`;
      }
      if (result.rowCount > shown) {
        const guidance =
          preview.applied < rowLimit.applied
            ? `; raise it to see more${meta?.tableName ? `, or query ${meta.tableName} directly` : ''}.`
            : meta?.tableName
              ? `. The whole result is staged as ${meta.tableName}: ${page(meta.tableName)}`
              : `. Re-run ${stageAndPage}`;
        return `Showing ${shownText} of ${result.rowCount.toLocaleString()} rows — ${previewCap}${guidance}`;
      }
      return;
    })();

    ctx.log.info('EIA dataframe query executed', {
      rowCount: result.rowCount,
      returned: shown,
      truncated,
      registeredAs: meta?.tableName,
    });

    ctx.enrich({
      totalRows: result.rowCount,
      returnedRows: shown,
      truncated,
      executedSql: input.sql,
    });
    const registration =
      input.register_as === '' && 'register_as was empty, so no dataframe was registered.';
    const notice = [
      ...(partialSources ?? []).map(
        (source) => `Partial source: ${source.name} holds ${describeRange(source)}.`,
      ),
      coverageUnknown && 'Source coverage is unknown for one or more inputs.',
      registration,
      rowLimit.notice,
      preview.notice,
      boundNotice,
    ]
      .filter(Boolean)
      .join(' ');
    if (notice) ctx.enrich.notice(notice);

    return {
      columns: result.columns,
      rows: result.rows,
      registered_as: meta?.tableName,
      expires_at: meta?.expiresAt,
    };
  },

  format: (result) => [{ type: 'text', text: renderQueryResult(result) }],
});
