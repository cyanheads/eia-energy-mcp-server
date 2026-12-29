/**
 * @fileoverview Tool definition for eia_query_route. Fetches data from a leaf
 * route with optional facet filters, date range, frequency, and column
 * selection. Data values come back as strings per the EIA API. Staging is
 * opt-in: with `stage: true` and a canvas configured
 * (CANVAS_PROVIDER_TYPE=duckdb, the default) the service walks offset pages up to
 * EIA_CANVAS_MAX_ROWS and registers the accumulated set, returning a dataset
 * handle whose note points at eia_dataframe_describe for its column names and
 * eia_dataframe_query for SQL. Left off, the call fetches one data page
 * and nothing is registered. The route echoed back is the canonical
 * spelling the service resolved to, which is also what dataframe provenance
 * records.
 * @module mcp-server/tools/definitions/query-route.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { type ColumnRename, getCanvasBridge } from '@/services/canvas-bridge/canvas-bridge.js';
import { apiKeyRejected } from '@/services/eia/api-key-rejected.js';
import { getEiaApiService } from '@/services/eia/eia-service.js';
import { invertedRange, periodNotices, rolledWeekBound } from '@/services/eia/period-bounds.js';
import type { EiaWarning } from '@/services/eia/types.js';
import { clampCount, countSchema, modeDescription } from '../count-limit.js';
import { literalTableCell, tableRow } from '../literal-table-cell.js';

/** EIA's per-request row maximum, and so the most one page can hold. */
const MAX_LENGTH = 5000;

/**
 * EIA's per-page advisory: it fires whenever the requested `length` is smaller
 * than the query's `total`, and its "5000 rows in JSON format" text is fixed
 * boilerplate that appears at any size. It describes the inline page rather
 * than the result set, so once the response itself states where the caller
 * stands — the staged table reaches the last row, a notice explains the
 * row-less page, or `canvas_preview_note` places the inline page against
 * `total` because nothing was staged — forwarding it contradicts the
 * response and sends an agent back for rows it already has. Matched on the
 * `warning` label so every other advisory EIA reports, which the response does
 * not otherwise explain, still reaches the caller.
 */
function isIncompleteReturn(warning: EiaWarning): boolean {
  return warning.warning.trim().toLowerCase() === 'incomplete return';
}

/**
 * The stage-outcome sentence for a registered dataset: the tool that lists its
 * column names, then the one that runs SQL. Staging renames every column that
 * is not a SQL identifier, so SQL written from the preview's keys misses them;
 * the clause quotes one real rename from this table — a hyphen one when there
 * is one, the common case (`price-units`) — and is absent when nothing was
 * renamed, as on `steo`.
 */
function stagedPointer(rowCount: number, tableName: string, renamed: ColumnRename[]): string {
  const example = renamed.find((r) => r.from.includes('-')) ?? renamed[0];
  const clause = !example
    ? ''
    : example.from.includes('-')
      ? ` (hyphens become underscores: ${example.from} → ${example.to})`
      : ` (staged names are SQL-safe identifiers: ${example.from} → ${example.to})`;
  return `${rowCount.toLocaleString()} rows staged as ${tableName} — call eia_dataframe_describe for its column names${clause}, then eia_dataframe_query to run SQL over it.`;
}

/** Trailer renderers for the structured echoes, which would otherwise render as JSON blobs. */
const enrichmentTrailer = {
  appliedFilters: {
    render: (filters: Filters | undefined) => {
      if (!filters || Object.keys(filters).length === 0) return null as unknown as string;
      const entries = Object.entries(filters)
        .map(([k, v]) => `- **${k}:** ${Array.isArray(v) ? v.join(', ') : v}`)
        .join('\n');
      return `**Applied Filters:**\n${entries}`;
    },
  },
  appliedColumns: {
    render: (columns: string[] | undefined) =>
      columns && columns.length > 0
        ? `**Applied Columns:** ${columns.join(', ')}`
        : (null as unknown as string),
  },
  appliedSort: {
    render: (sort: Array<{ column: string; direction: 'asc' | 'desc' }> | undefined) =>
      sort && sort.length > 0
        ? `**Applied Sort:** ${sort.map((s) => `${s.column} ${s.direction}`).join(', ')}`
        : (null as unknown as string),
  },
};

type Filters = Record<string, string | string[]>;

/** The handler's return value, which `format()` renders. */
interface QueryRouteResult {
  canvas_preview_note?: string | undefined;
  data: Array<Record<string, unknown>>;
  dataset?: string | undefined;
  date_format: string;
  frequency: string;
  next_offset?: number | undefined;
  notice?: string | undefined;
  returned_count: number;
  route: string;
  total: number;
  truncation_warning?: string | undefined;
}

/** Body columns and header lines for a preview table. */
interface TableLayout {
  columns: string[];
  header: string[];
}

/**
 * Lay out the preview table — each `{col}-units` companion is decided from the
 * whole preview, not from row 0. The unit follows a facet value on some routes
 * (fuel type, most obviously), so one row cannot speak for the column:
 * annotating the header from row 0 stamps its unit on rows measured in
 * something else, and a null on row 0 drops units later rows carry. Absent
 * from every row, the companion is dropped — the body column would be blank.
 * Identical on every row, it annotates the header, which is the width win and
 * correct on most routes. Anything else stays as its own body column.
 */
function tableLayout(rows: Array<Record<string, unknown>>): TableLayout {
  const allKeys = Object.keys(rows[0] ?? {});
  const unitsMap: Record<string, string> = {};
  const absorbedUnitKeys = new Set<string>();
  for (const key of allKeys) {
    if (!key.endsWith('-units')) continue;
    const units = rows.map((row) => row[key]);
    const first = units[0];
    if (units.every((u) => u === null || u === undefined)) {
      absorbedUnitKeys.add(key);
    } else if (units.every((u) => u === first)) {
      unitsMap[key.slice(0, -6)] = String(first); // strip trailing '-units'
      absorbedUnitKeys.add(key);
    }
  }

  // Body columns: data columns, plus every {col}-units column the header could not absorb.
  const columns = allKeys.filter((k) => !absorbedUnitKeys.has(k));
  // Header: "col (unit)" when a unit is known, else just "col"
  const headerCells = columns.map((c) =>
    unitsMap[c] ? `${literalTableCell(c)} (${literalTableCell(unitsMap[c])})` : literalTableCell(c),
  );
  return {
    columns,
    header: [`| ${headerCells.join(' | ')} |`, `| ${columns.map(() => '---').join(' | ')} |`],
  };
}

/** The markdown `format()` returns. */
function renderQueryResult(result: QueryRouteResult): string {
  const lines: string[] = [];

  lines.push(`## Query: ${result.route}`);
  const next =
    result.next_offset !== undefined
      ? ` | **Next offset:** ${result.next_offset.toLocaleString()}`
      : '';
  lines.push(
    `**Frequency:** ${result.frequency} | **Date format:** ${result.date_format} | **Rows:** ${result.returned_count.toLocaleString()} of ${result.total.toLocaleString()}${next}\n`,
  );

  if (result.notice) {
    lines.push(`> ${literalTableCell(result.notice)}\n`);
  }
  if (result.canvas_preview_note) {
    lines.push(`> ${result.canvas_preview_note}\n`);
  }
  if (result.dataset) {
    lines.push(`**Dataset:** \`${result.dataset}\`\n`);
  }
  if (result.truncation_warning) {
    lines.push(`> **Warning:** ${result.truncation_warning}\n`);
  }

  if (result.data.length === 0) {
    lines.push('_No rows returned._');
    return lines.join('\n');
  }

  const layout = tableLayout(result.data);
  lines.push(...layout.header);
  for (const row of result.data) lines.push(tableRow(row, layout.columns));
  return lines.join('\n');
}

export const queryRouteTool = tool('eia_query_route', {
  inputAliases: { path: 'route', facets: 'filters', data: 'columns', limit: 'length' },
  title: 'Query EIA Route Data',
  description:
    'Fetches data from a leaf route with optional facet filters, date range, frequency, and column selection. Use eia_describe_route first to discover valid facet IDs, facet values, column IDs, and frequency codes. Data values are strings in the response (EIA API returns all numeric values as strings, e.g. "9.13"); cast to DOUBLE in SQL when arithmetic is needed. Returns a preview inline and stages nothing by default — one data page, whatever total says. Pass stage: true to also page past the preview and stage the accumulated set as a DataCanvas table, then pass the returned dataset name to eia_dataframe_describe for its column names and eia_dataframe_query for SQL. Every dataset a tenant stages lands in the same canvas, so tables from different routes cross-join by name with nothing to thread between calls.',
  annotations: { readOnlyHint: true, openWorldHint: false },

  input: z.object({
    route: z
      .string()
      .min(1)
      .describe(
        'Leaf route path (e.g. "electricity/retail-sales", "steo"). Discoverable via eia_browse_routes or eia_search_routes. Whitespace and slashes are normalized, then one complete leading v2 segment is removed: "/v2/electricity/retail-sales/" resolves to "electricity/retail-sales". A path naming an EIA endpoint is refused: pass the route before its data or facet segment ("petroleum/pri/spt", not "petroleum/pri/spt/data" or "petroleum/pri/spt/facet/series"), and give the ID of a seriesid/{id} path to eia_search_routes. Full URLs are not normalized.',
      ),
    filters: z
      .record(z.string(), z.union([z.string(), z.array(z.string())]))
      .optional()
      .describe(
        'Empty strings and empty lists are ignored. Spaces are literal values. Facet filters keyed by facet ID (e.g. { "stateid": "TX", "sectorid": ["RES", "COM"] }). Use the facets[].id values returned by eia_describe_route as keys here. Every value travels in the request URI, which EIA caps at about 8 KB — a few hundred values across all filters; split a longer list across calls.',
      ),
    columns: z
      .array(z.string())
      .optional()
      .describe(
        'Data column IDs to return (reduces payload). Empty strings are ignored. Defaults to all. IDs discoverable via eia_describe_route data_columns[].id. Every row also carries period and each facet ID whatever this lists, so naming those here is unnecessary and they are dropped from the request.',
      ),
    frequency: z
      .string()
      .optional()
      .describe(
        'Aggregation frequency ID (e.g. "monthly", "annual"). Omit or pass "" for the route default. Valid IDs from eia_describe_route.',
      ),
    start: z
      .string()
      .optional()
      .describe(
        'Omit or pass "" for no lower bound. Period start in the route date format (e.g. "2020-01" for monthly, "2020" for annual). Format from eia_describe_route. A coarse start begins at its first period ("2020-Q4" begins in October). At local-hourly every bound needs its hour and UTC offset (YYYY-MM-DDTHH±HH, e.g. "2024-02-01T02-06").',
      ),
    end: z
      .string()
      .optional()
      .describe(
        'Period end. Omit or pass "" for no upper bound. A coarse end can stop at its first period or extend later depending on the route. Use an explicit end such as "2020-12" for a full year at monthly frequency. At hourly a date-only end covers its whole day.',
      ),
    sort: z
      .array(
        z
          .object({
            column: z.string().describe('Column ID to sort by.'),
            direction: z.enum(['asc', 'desc']).describe('Sort direction.'),
          })
          .describe('A sort criterion.'),
      )
      .optional()
      .describe(
        'Result ordering. On routes with a series facet, defaults to period desc then series asc. An explicit sort keeps its order and directions, followed by any missing default keys. If metadata or URI length prevents adding keys, notice explains the paging risk and appliedSort reports only the keys sent.',
      ),
    offset: z
      .number()
      .int()
      .min(0)
      .default(0)
      .describe(
        'Row offset into the matching set (default 0). An offset at or beyond total returns zero rows.',
      ),
    length: countSchema('length', 1, MAX_LENGTH)
      .default(25)
      .meta(
        modeDescription(
          'Rows per page. Default 25; a larger value returns at most 5,000 and says so. With stage: true, staging is not bounded by this — it pages past the page on its own.',
          'Rows per page. Default 25; at most 5,000. With stage: true, staging is not bounded by this — it pages past the page on its own.',
        ),
      ),
    stage: z
      .boolean()
      .default(false)
      .describe(
        'Stage the matching rows as a DataCanvas table for SQL (default false). Off, the call fetches one data page and returns the preview alone. On, the service pages past the preview up to the staging row cap this server sets and registers the accumulated rows, starting at offset, returning the handle in dataset — several extra upstream requests and seconds of latency on a large route, so turn it on when moving to analysis, not while exploring. Requires the server to have a canvas, which it does unless its operator turned it off; without one nothing is staged whatever this is set to.',
      ),
  }),

  output: z.object({
    route: z
      .string()
      .describe(
        'The canonical route path queried: whitespace/slashes normalized and one complete leading v2 segment removed. Reusable verbatim in a follow-up call.',
      ),
    data: z
      .array(z.object({}).passthrough().describe('A single data row with dynamic column keys.'))
      .describe(
        'Inline rows: the length rows from offset, fewer only at the end of the matching set. All numeric values are strings per the EIA API (e.g. "9.13"). Cast to DOUBLE in SQL for arithmetic: CAST(value AS DOUBLE). Per-column units appear as {col}-units fields inline in each row. Keys are dynamic column IDs from the EIA route.',
      ),
    total: z
      .number()
      .describe(
        'Total matching rows in the EIA dataset for this query (may exceed returned rows when pagination or spillover applies).',
      ),
    returned_count: z
      .number()
      .describe(
        'Number of rows in data. When returned_count < total, continue at next_offset or stage the rest for SQL.',
      ),
    next_offset: z
      .number()
      .optional()
      .describe(
        'Offset that continues right after the rows in data (offset + returned_count) — pass it as offset for the next page, keeping all other query parameters unchanged. Present whenever rows remain past this page; absent on the last page.',
      ),
    frequency: z.string().describe('Frequency of the returned data.'),
    date_format: z.string().describe('Period format for the returned data (e.g. "YYYY-MM").'),
    notice: z
      .string()
      .optional()
      .describe(
        'Composed guidance for empty results or an offset past total, unavailable sort keys or URI limits affecting paging, values missing from complete cached vocabularies or from a fully fetched nonempty comparison, coarse date bounds and inline rows without a history marker whose periods have not ended in UTC, a weekly or four-week-average bound whose hour past 23 EIA read as a later day past a period date, which moves the range by a week (or, with no rows, how EIA read it), and requested/effective length when clamped. Suggestions leave nonempty filters and date bounds unchanged.',
      ),
    dataset: z
      .string()
      .optional()
      .describe(
        'df_<id> handle for the staged rows — eia_dataframe_describe lists its column names; eia_dataframe_query runs SQL over it (SELECT … FROM df_<id>). Present only when a stage: true call registered a table on a deployment with a canvas configured; absent otherwise, since nothing was staged. Every dataset a tenant stages shares one canvas, so handles from different routes join directly.',
      ),
    canvas_preview_note: z
      .string()
      .optional()
      .describe(
        'Human-readable note, present whenever dataset is set or staging failed, and otherwise when total exceeds the inline rows. On a stage: true call it opens with the stage outcome: the staged row count and dataset name, naming eia_dataframe_describe for the staged column names (quoting one rename when staging renamed a column) and then eia_dataframe_query for SQL — or, when the canvas failed, that no dataframe was created (dataset is then absent), with the retry — from offset 0 past the first page — and, while rows remain, offset paging. Next, where in the matching set the staged rows sit whenever the stage does not start at row 1, and when staging stopped short of total (the staging row cap this server sets, the time limit of the call, or an upstream page that did not return) the offset to resume from; any count of staged rows with unfinished periods and no history marker, then the row range of the inline page (e.g. rows 21–30 of 55), whether it is the last page, and next_offset — and, after a registered stage, that the inline rows page with stage left off, since another stage: true call stages a new table. Where staging was not requested it names the row range of the inline page, says when it is the last page, and names stage: true and eia_dataframe_query as the way to get SQL access to the matching rows — with offset 0 past the first page, since a stage starts at offset — and offset paging while rows remain; where this server has no canvas, it says staging is unavailable on this deployment and, while rows remain, names offset paging instead.',
      ),
    truncation_warning: z
      .string()
      .optional()
      .describe(
        "Upstream advisories forwarded verbatim from EIA's warnings[], joined with '; ' when more than one applies. These describe the inline page — EIA's \"incomplete return\" entry fires whenever the requested length is under total, at any size — not a 5,000-row ceiling on this response. Absent when the response already accounts for the gap the advisory names (the staged table reaches the last row, notice explains the empty page, or canvas_preview_note places the inline page against total because nothing was staged).",
      ),
  }),

  enrichment: {
    effectiveRoute: z.string().describe('The route path that was queried.'),
    totalCount: z.number().describe('Total matching rows in the EIA dataset.'),
    returnedCount: z
      .number()
      .describe(
        'Rows in this response. When returnedCount < totalCount, continue at next_offset or stage the rest.',
      ),
    appliedFilters: z
      .record(z.string(), z.union([z.string(), z.array(z.string())]))
      .optional()
      .describe('Facet filters applied to the query, when provided.'),
    appliedStart: z
      .string()
      .optional()
      .describe('Echo of the start period as applied, when a start was provided.'),
    appliedEnd: z
      .string()
      .optional()
      .describe('Echo of the end period as applied, when an end was provided.'),
    appliedFrequency: z
      .string()
      .optional()
      .describe('Echo of the frequency as applied, when a frequency was provided.'),
    appliedColumns: z
      .array(z.string())
      .optional()
      .describe(
        'Echo of the column projection as sent to EIA, when columns named at least one data column — period and facet IDs, which every row carries anyway, are not part of it.',
      ),
    appliedSort: z
      .array(
        z
          .object({
            column: z.string().describe('Column ID sorted by.'),
            direction: z.enum(['asc', 'desc']).describe('Sort direction.'),
          })
          .describe('A sort criterion as applied.'),
      )
      .optional()
      .describe(
        'Order sent to EIA on every page, including default keys on routes with a series facet. This determines which rows a capped stage holds.',
      ),
    appliedOffset: z
      .number()
      .describe('Row offset applied to the query — the cause when a page comes back empty.'),
    appliedLength: z
      .number()
      .describe('Rows per page applied to this call — length, after any clamp.'),
  },
  enrichmentTrailer,

  errors: [
    apiKeyRejected,
    {
      reason: 'upstream_invalid_response',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ServiceUnavailable,
      retryable: true,
      when: 'EIA returned an unusable response body or a missing route or data envelope.',
      recovery: 'Retry after a short wait; if it persists, check api.eia.gov availability.',
    },
    {
      reason: 'upstream_unavailable',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ServiceUnavailable,
      retryable: true,
      when: 'EIA answered with a retryable HTTP service failure.',
      recovery: 'Retry after a short wait; if it persists, check api.eia.gov availability.',
    },
    {
      reason: 'upstream_timeout',
      thrownBy: 'service',
      code: JsonRpcErrorCode.Timeout,
      retryable: true,
      when: 'EIA did not answer in time: one attempt passed 45 s, or the call passed its 56 s deadline across retries. Staging that runs out of time ends early instead, keeping the rows already staged.',
      recovery:
        'Retry after a short wait, or narrow the query with filters, start, or end so EIA has less to return — a deep offset (millions of rows in) is slow at any length, so narrowing until the rows you want sit at a small offset helps where a smaller length does not; if it keeps timing out, check api.eia.gov availability.',
    },
    {
      reason: 'route_not_found',
      thrownBy: 'service',
      code: JsonRpcErrorCode.NotFound,
      when: 'Route does not exist in the EIA taxonomy, or names an EIA endpoint rather than a route: a data or facet segment, or a leading seriesid segment.',
      recovery: 'Use eia_browse_routes or eia_search_routes to find a valid leaf route path.',
    },
    {
      reason: 'route_not_queryable',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ValidationError,
      when: 'Route is a category node with sub-routes, not a queryable leaf.',
      recovery:
        'Use eia_browse_routes to drill into sub-routes, or eia_search_routes to find leaf routes.',
    },
    {
      reason: 'invalid_facet',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ValidationError,
      when: 'An unknown facet key was used in filters.',
      recovery: 'Call eia_describe_route and pick a facet key from facets[].id.',
    },
    {
      reason: 'invalid_column',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ValidationError,
      when: 'An unknown data column ID was passed in columns.',
      recovery: 'Call eia_describe_route and pick a column from data_columns[].id.',
    },
    {
      reason: 'invalid_frequency',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ValidationError,
      when: 'An unknown frequency code was passed.',
      recovery: 'Call eia_describe_route and pick a frequency from frequencies[].id.',
    },
    {
      reason: 'invalid_sort',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A sort entry named a column the route does not sort by.',
      recovery:
        'Call eia_describe_route and sort by a column ID from data_columns[].id or a facet ID from facets[].id.',
    },
    {
      reason: 'invalid_period',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ValidationError,
      when: 'start or end was not in a period format the route accepts; named a month outside 01–12 or an hour that is not two digits; named a day its month lacks or an hour 24–99 that rolls the bound into another period at the chosen frequency (any such day or hour at daily, hourly, and local-hourly, and any such day at weekly and four-week-average); or lacked its UTC offset at local-hourly frequency.',
      recovery:
        'Call eia_describe_route and use the period format frequencies[].format gives for the chosen frequency, with a month 01–12, a day its month has, and a two-digit hour 00–23; at local-hourly each bound needs its hour and UTC offset, e.g. 2024-02-01T02-06.',
    },
    {
      reason: 'uri_too_long',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ValidationError,
      retryable: false,
      when: 'The request URI passed the EIA limit of about 8 KB (HTTP 414) — typically a filter list of several hundred values.',
      recovery:
        'Split the filter values across several calls, or narrow the list; EIA rejects a request URI past about 8 KB. A filter covering most of a facet can be dropped instead, since an absent filter returns every value.',
    },
    {
      reason: 'no_data',
      code: JsonRpcErrorCode.ValidationError,
      when: 'EIA returned no rows and start appears to select a later period than end at the effective frequency under a first-period reading of coarse bounds.',
      recovery:
        'Pass an explicit end no earlier than start. A coarse end may select only its first period depending on the route (use 2023-12 for the full year at monthly frequency). Otherwise swap start and end.',
    },
    {
      reason: 'rate_limited',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ServiceUnavailable,
      retryable: true,
      when: 'EIA rate limit hit (OVER_RATE_LIMIT).',
      recovery: 'Back off and retry; use a production EIA API key for higher rate limits.',
    },
    {
      reason: 'upstream_unreachable',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ServiceUnavailable,
      retryable: true,
      when: 'EIA could not be reached (connection refused or reset, DNS failure) on the data request, the route metadata request, or the route-tree build.',
      recovery:
        'Retry after a short wait — EIA could not be reached; if it keeps failing, check api.eia.gov availability.',
    },
  ],

  async handler(requestedInput, ctx) {
    const length = clampCount(ctx, 'eia_query_route', 'length', requestedInput.length, MAX_LENGTH);
    const input = { ...requestedInput, length: length.applied };
    for (const key of ['frequency', 'start', 'end'] as const) {
      if (input[key] === '') delete input[key];
    }
    ctx.log.info('Executing eia_query_route', {
      route: input.route,
      offset: input.offset,
      length: input.length,
      stage: input.stage,
    });

    // Only literal empty strings are form placeholders. A single space is a real facet ID value.
    const filters: Filters = Object.create(null);
    for (const [key, raw] of Object.entries(input.filters ?? {})) {
      const values = Array.isArray(raw) ? raw.filter((value) => value !== '') : raw;
      if (values.length) filters[key] = values;
    }
    const hasFilters = Object.keys(filters).length > 0;

    /**
     * Staging is what makes the service page past the preview, and it needs
     * both the caller's opt-in and a canvas to register into — so both are
     * resolved before the query, not after. Without the opt-in the call costs
     * one data page whatever `total` says.
     */
    const bridge = getCanvasBridge();
    const stagingBridge = input.stage ? bridge : undefined;

    const service = getEiaApiService();
    const dataResp = await service.query(
      input.route,
      {
        accumulate: stagingBridge !== undefined,
        ...(hasFilters && { filters }),
        ...(input.columns !== undefined && { columns: input.columns.filter((id) => id !== '') }),
        ...(input.frequency !== undefined && { frequency: input.frequency }),
        ...(input.start !== undefined && { start: input.start }),
        ...(input.end !== undefined && { end: input.end }),
        ...(input.sort !== undefined && { sort: input.sort }),
        offset: input.offset,
        length: input.length,
      },
      ctx,
    );

    const fetched = dataResp.data;
    const { total } = dataResp;

    /**
     * An inverted range is diagnosed only once EIA has answered it with no
     * rows: bounds of mixed granularity cannot be ordered as strings, and EIA
     * reads each as the period of the frequency it reports, so a call it
     * answers with rows is never refused. Nothing has been staged yet — an
     * empty result registers no table.
     */
    if (
      total === 0 &&
      fetched.length === 0 &&
      input.start !== undefined &&
      input.end !== undefined
    ) {
      const inverted = invertedRange(input.start, input.end, dataResp.frequency);
      if (inverted) {
        throw ctx.fail('no_data', inverted, {
          route: dataResp.route,
          start: input.start,
          end: input.end,
          frequency: dataResp.frequency,
        });
      }
    }

    const notices = [...(dataResp.notices ?? [])];
    if (length.notice) notices.push(length.notice);
    /**
     * A weekly bound with an hour 24–99 was sent as written; whether EIA's
     * reading of it stepped over a week-ending date shows only in the periods
     * it answered with, so it is disclosed here, never refused.
     */
    const periods = fetched.map((row) => row.period);
    for (const side of ['start', 'end'] as const) {
      const value = input[side];
      const rolled = value && rolledWeekBound(side, value, dataResp.frequency, periods);
      if (rolled) notices.push(rolled);
    }
    const now = new Date();
    const inlinePeriods = periodNotices(dataResp, fetched, now, input);
    if (inlinePeriods.bounds) notices.push(inlinePeriods.bounds);
    if (inlinePeriods.unfinished) notices.push(inlinePeriods.unfinished);

    /**
     * DataCanvas spillover — the caller asked for it and a canvas is
     * configured, so the service has already accumulated offset pages.
     */
    const canvasRows = dataResp.accumulated?.rows ?? fetched;
    const staging =
      fetched.length > 0 && stagingBridge
        ? await stagingBridge.registerDataframe(ctx, {
            rows: canvasRows,
            sourceTool: 'eia_query_route',
            queryParams: {
              // The canonical route, not the caller's spelling — two spellings of
              // one route must not read as two different sources in provenance.
              route: dataResp.route,
              ...(hasFilters && { filters }),
              ...(dataResp.appliedColumns && { columns: dataResp.appliedColumns }),
              ...(input.frequency !== undefined && { frequency: input.frequency }),
              ...(input.start !== undefined && { start: input.start }),
              ...(input.end !== undefined && { end: input.end }),
              // Sort order decides which rows a stage that stops short of total
              // holds, so provenance without it cannot distinguish two opposite
              // orderings of the same query.
              ...(dataResp.appliedSort && { sort: dataResp.appliedSort }),
              offset: input.offset,
              length: input.length,
            },
            range: {
              first_row: input.offset + 1,
              last_row: input.offset + canvasRows.length,
              total,
            },
            truncated: input.offset + canvasRows.length < total,
            ...(dataResp.accumulated?.capped && { maxRows: dataResp.accumulated.cap }),
          })
        : undefined;

    /** Every fetched row goes inline: `length` is the page. */
    const shown = fetched.length;
    const nextOffset = input.offset + shown < total ? input.offset + shown : undefined;
    /**
     * The last page has nothing further to page to, and past offset 0 the
     * stage advice names offset 0: a stage starts at `offset`, so one from here
     * would hold only the tail.
     */
    const lastPage = nextOffset === undefined;
    const paging = lastPage ? '' : ', or page through with offset';
    const stageFrom = input.offset > 0 ? 'stage: true and offset 0' : 'stage: true';

    /**
     * The stage-outcome sentences. Sentence order is fixed: the outcome
     * (pointer or failure), then where the staged rows sit and how to resume
     * staging, then the inline page.
     */
    let stageOutcome: string | undefined;
    let stageCoversTotal = false;
    if (staging?.status === 'registered') {
      const lastStaged = input.offset + staging.rowCount;
      stageCoversTotal = lastStaged >= total;
      const accumulated = dataResp.accumulated;
      const range = `staged rows are ${(input.offset + 1).toLocaleString()}–${lastStaged.toLocaleString()} of ${total.toLocaleString()}`;
      let stagedRange: string | undefined;
      if (!accumulated || stageCoversTotal) {
        /**
         * An offset-bound stage holds a slice the row count alone cannot
         * locate — without the range it reads like a prefix of the same
         * query, which holds disjoint rows.
         */
        if (input.offset > 0) stagedRange = `The ${range}.`;
      } else if (accumulated.capped) {
        stagedRange = `Accumulation stopped at the staging row cap (${accumulated.cap.toLocaleString()}), so the ${range}. Narrow with filters, start, or end — or re-query with offset ${lastStaged.toLocaleString()} — to reach the rest.`;
      } else if (accumulated.timedOut) {
        stagedRange = `Staging stopped when the call's time limit ran out before EIA could answer another page, so the ${range}. Re-query with offset ${lastStaged.toLocaleString()} and stage: true to stage the next rows, or narrow with filters, start, or end so fewer pages are needed.`;
      } else {
        stagedRange = `Staging stopped before the end of the matching set, so the ${range}. Re-query with offset ${lastStaged.toLocaleString()} to continue.`;
      }
      stageOutcome = [
        stagedPointer(staging.rowCount, staging.tableName, staging.renamedColumns),
        stagedRange,
        periodNotices(dataResp, canvasRows, now, 'staged').unfinished,
      ]
        .filter(Boolean)
        .join(' ');
    } else if (staging?.status === 'failed') {
      /**
       * The inline rows are valid and the upstream request is spent, so a
       * failed stage stays a successful call — the missing dataset is the
       * signal, and the note is the account of it.
       */
      stageOutcome = `Staging failed, so no dataframe was created — re-run with ${stageFrom} to try again${paging}.`;
    }

    const result: QueryRouteResult = {
      route: dataResp.route,
      data: fetched,
      total,
      returned_count: shown,
      ...(nextOffset !== undefined && { next_offset: nextOffset }),
      frequency: dataResp.frequency,
      date_format: dataResp.dateFormat,
    };
    const continueAt =
      nextOffset !== undefined
        ? `Continue the inline page at next_offset ${nextOffset.toLocaleString()}.`
        : undefined;
    /** Where the inline page sits in the matching set, written like the staged range. */
    const pageRange = `rows ${(input.offset + 1).toLocaleString()}–${(input.offset + shown).toLocaleString()} of ${total.toLocaleString()}`;

    /**
     * Whether the response already states where the caller stands relative to
     * `total` — a notice explaining the row-less page, a staged table running
     * from the caller's `offset` to the last row (leaving nothing further to
     * page to), or a `canvas_preview_note` placing the inline page against
     * `total` because nothing was staged. Decides whether EIA's per-page
     * advisory still tells the caller anything (see `isIncompleteReturn`).
     */
    let gapAccountedFor = false;

    // A row-less response is a valid success, but the two causes need
    // different guidance and neither can spill to canvas.
    if (shown === 0) {
      result.notice =
        total > 0
          ? `Offset ${input.offset.toLocaleString()} is past the last row — total is ${total.toLocaleString()}. Reduce offset below total to page through the matching rows.`
          : 'No rows matched the filters. Broaden filters, remove date constraints, or call eia_describe_route to verify facet values — an invalid facet value silently returns zero rows.';
      gapAccountedFor = true;
    } else if (stageOutcome !== undefined) {
      if (staging?.status === 'registered') result.dataset = staging.tableName;
      const inline =
        total > shown
          ? [`Showing ${pageRange} inline${lastPage ? ', the last page' : ''}.`, continueAt]
          : [];
      /**
       * Another stage: true call at next_offset registers a second table and
       * re-spends the accumulation, so paging the inline rows is a stage-off call.
       */
      const pageWithoutStaging =
        staging?.status === 'registered' && nextOffset !== undefined
          ? 'Page the inline rows with stage left off — another stage: true call stages a new table.'
          : undefined;
      result.canvas_preview_note = [stageOutcome, ...inline, pageWithoutStaging]
        .filter(Boolean)
        .join(' ');
      gapAccountedFor = staging?.status === 'failed' || stageCoversTotal;
    } else if (total > shown) {
      /**
       * Nothing was staged, and the two reasons need different advice. A
       * canvas is configured and the caller simply did not ask to stage —
       * naming `stage: true` is the only way they learn the capability is
       * there. With no canvas the lever does not exist, so offset paging is
       * what is left; that note names no setting, since the caller cannot
       * change one and the `.mcpb` bundle pins the canvas off (it ships
       * without DuckDB's native bindings).
       */
      const head = `Showing ${pageRange}${lastPage ? ', the last page' : ''}`;
      const advice = bridge
        ? `${head} — nothing was staged. Re-run with ${stageFrom} to stage the matching rows for SQL with eia_dataframe_query${paging}.`
        : `${head} — staging rows for SQL is unavailable on this deployment${lastPage ? '' : ', so page through with offset'}.`;
      result.canvas_preview_note = [advice, continueAt].filter(Boolean).join(' ');
      gapAccountedFor = true;
    }

    // Forward EIA's own top-level advisories. Each entry is
    // { warning, description } — flatten to one readable line, dropping only
    // the per-page advisory the response above has already answered.
    const advisories = (dataResp.warnings ?? []).filter(
      (w) => !(gapAccountedFor && isIncompleteReturn(w)),
    );
    if (advisories.length > 0) {
      result.truncation_warning = advisories
        .map((w) => `${w.warning}: ${w.description}`)
        .join('; ');
    }
    if (notices.length) {
      result.notice = [result.notice, ...notices].filter(Boolean).join(' ');
    }

    // Populate enrichment — reaches both structuredContent and content[] trailer.
    ctx.enrich({
      effectiveRoute: dataResp.route,
      totalCount: total,
      returnedCount: shown,
      ...(hasFilters && { appliedFilters: filters }),
      ...(input.start !== undefined && { appliedStart: input.start }),
      ...(input.end !== undefined && { appliedEnd: input.end }),
      ...(input.frequency !== undefined && { appliedFrequency: input.frequency }),
      ...(dataResp.appliedColumns && { appliedColumns: dataResp.appliedColumns }),
      ...(dataResp.appliedSort && { appliedSort: dataResp.appliedSort }),
      appliedOffset: input.offset,
      appliedLength: input.length,
    });
    return result;
  },

  format: (result) => [{ type: 'text', text: renderQueryResult(result) }],
});
