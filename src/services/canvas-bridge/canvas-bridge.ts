/**
 * @fileoverview Adapter between EIA tools and the framework DataCanvas
 * primitive. Mints df_<id> table handles, sanitizes column identifiers to the
 * canvas identifier shape (EIA's hyphenated keys — {col}-units companions, and
 * data and label columns such as respondent-name — fail the gate), derives
 * all-nullable column schemas (EIA data values are all strings), and tracks
 * provenance in ctx.state. Every call reaches the tenant's one canvas through
 * the framework's `acquireShared`, which serializes the mint per tenant.
 * Expiry is the canvas's:
 * every table is registered with the framework's per-table sliding TTL, which
 * the canvas extends whenever a query references the table and whose sweeper
 * drops it once the window lapses. Listing and registering reconcile against
 * live tables. Plain SQL reads provenance without mutating it.
 * Errors thrown below `query()` are re-thrown
 * with the calling tool's declared recovery after the framework's own hint.
 * Registration and drop report their outcome as a value rather than a throw, so
 * a tool can keep a valid inline response beside a failed stage, and fail a
 * drop with its own declared reason. A caller abort is never folded into an
 * outcome — it rethrows as cancellation.
 * @module services/canvas-bridge/canvas-bridge
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import {
  assertNoSystemCatalogs,
  CANVAS_IDENTIFIER_REGEX,
  type CanvasInstance,
  type ColumnSchema,
  type DataCanvas,
  type DescribedColumn,
  inferSchemaFromRows,
  type QueryResult,
  SQL_GATE_REASONS,
} from '@cyanheads/mcp-ts-core/canvas';
import { McpError, validationError } from '@cyanheads/mcp-ts-core/errors';
import { idGenerator } from '@cyanheads/mcp-ts-core/utils';
import { getServerConfig } from '@/config/server-config.js';
import { sqlSources } from './sql-sources.js';

/** Positions within the ordered upstream result, one-based and inclusive. */
export interface StagedRange {
  first_row: number;
  last_row: number;
  total: number;
}

interface SourceCoverage {
  coverageUnknown?: boolean;
  partialSources?: (StagedRange & { name: string })[];
}

/**
 * Per-table provenance persisted in ctx.state. The canvas owns the schema and
 * sliding expiry and reports both in the same listing.
 */
export interface DataframeMeta extends SourceCoverage {
  createdAt: string;
  maxRows: number | undefined;
  queryParams: Record<string, unknown>;
  range?: StagedRange;
  rowCount: number;
  sourceTool: string;
  tableName: string;
  truncated: boolean;
}

/** Stored provenance joined with the canvas's live columns and expiry. */
export interface DataframeEntry extends DataframeMeta {
  columnSchema: DescribedColumn[];
  /**
   * ISO 8601 expiry reported by the canvas for this table's sliding TTL.
   * Undefined when the table carries no independent expiry and follows the
   * canvas lifecycle instead.
   */
  expiresAt: string | undefined;
}

/** A source column staging gave a different, canvas-safe name. */
export interface ColumnRename {
  from: string;
  to: string;
}

/**
 * What `registerDataframe` did: staged the rows, failed to (the canvas threw —
 * no table is left behind), or skipped an empty row set.
 */
export type RegisterDataframeOutcome =
  | {
      status: 'registered';
      columnSchema: ColumnSchema[];
      expiresAt: string;
      /** Every column staging renamed, in column order; empty when none was. */
      renamedColumns: ColumnRename[];
      rowCount: number;
      tableName: string;
    }
  | { status: 'failed'; message: string }
  | { status: 'skipped' };

/**
 * What `drop` did: removed a table the canvas held, found nothing under the
 * name, or could not reach the canvas — provenance is left as it was.
 */
export type DropDataframeOutcome =
  { status: 'dropped' } | { status: 'absent' } | { status: 'failed'; message: string };

export interface RegisterDataframeOptions {
  maxRows?: number;
  queryParams: Record<string, unknown>;
  range?: StagedRange;
  rows: Record<string, unknown>[];
  sourceTool: string;
  truncated?: boolean;
}

export interface BridgeQueryOptions {
  preview?: number;
  queryParams?: Record<string, unknown>;
  registerAs?: string;
  rowLimit?: number;
  sourceTool?: string;
}

const META_PREFIX = 'eia-df-meta/';
const CANVAS_ID_KEY = 'eia-canvas-id';
const TABLE_NAME_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/**
 * Derive an all-nullable column schema from a row sample. EIA data values are
 * all strings (VARCHAR). Forcing nullable=true prevents DuckDB appender
 * rollbacks when sparse columns carry nulls past the sniff window.
 */
export function deriveAllNullableSchema(rows: Record<string, unknown>[]): ColumnSchema[] {
  return inferSchemaFromRows(rows).map((col) => ({ ...col, nullable: true }));
}

/**
 * Sanitize a column name to the canvas identifier shape
 * (`/^[A-Za-z_][A-Za-z0-9_]{0,62}$/`). EIA emits paired `{col}` / `{col}-units`
 * companion columns; the framework's canvas identifier gate rejects the hyphen
 * (`reason: 'identifier_shape'`). Characters outside `[A-Za-z0-9_]` become
 * underscores, a leading non-letter/underscore gets an underscore prefix, and
 * the result is capped at the 63-char identifier limit.
 */
export function sanitizeColumnName(name: string): string {
  const replaced = name.replace(/[^A-Za-z0-9_]/g, '_');
  const prefixed = /^[A-Za-z_]/.test(replaced) ? replaced : `_${replaced}`;
  return prefixed.slice(0, 63);
}

/**
 * Remap row keys to canvas-safe column identifiers, returning new row objects so
 * the caller's inline preview keeps the original `{col}-units` keys for display,
 * plus every column whose name changed. The original→safe map is built once
 * from the union of all row keys, so the DuckDB appender — which reads
 * `row[col.name]` per schema column — finds every value even when a column is
 * sparse; collisions (two source columns sanitizing to the same identifier) are
 * disambiguated with a numeric suffix.
 */
export function sanitizeRowsForCanvas(rows: Record<string, unknown>[]): {
  renamedColumns: ColumnRename[];
  rows: Record<string, unknown>[];
} {
  const renameMap = new Map<string, string>();
  const used = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (renameMap.has(key)) continue;
      let safe = sanitizeColumnName(key);
      if (used.has(safe)) {
        let suffix = 2;
        while (used.has(`${safe}_${suffix}`)) suffix++;
        safe = `${safe}_${suffix}`;
      }
      used.add(safe);
      renameMap.set(key, safe);
    }
  }

  return {
    rows: rows.map((row) => {
      const remapped: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(row)) {
        remapped[renameMap.get(key) ?? key] = value;
      }
      return remapped;
    }),
    renamedColumns: [...renameMap]
      .filter(([from, to]) => from !== to)
      .map(([from, to]) => ({ from, to })),
  };
}

/**
 * Re-throw a framework canvas error with the calling definition's declared
 * recovery after the framework's own hint. The framework derives its hint from
 * the engine's error class (a parse error's syntax fix, a PIVOT's IN list, a
 * bare name to qualify), so it leads; the declared recovery follows with what
 * only this server knows — its tool names, register_as, VARCHAR values — and
 * stands alone when the framework gave none. Done here rather than left to the
 * tool boundary, which keeps a hint already present, so direct bridge calls
 * carry the same hint. Reasons the calling definition does not declare pass
 * through untouched.
 */
function withContractRecovery(ctx: Context, error: unknown): unknown {
  if (!(error instanceof McpError)) return error;
  const reason = error.data?.reason;
  if (typeof reason !== 'string') return error;
  const declared = ctx.recoveryFor(reason);
  if (!('recovery' in declared)) return error;
  const prior = error.data?.recovery;
  const derived =
    typeof prior === 'object' && prior !== null && 'hint' in prior && typeof prior.hint === 'string'
      ? prior.hint
      : undefined;
  const hint =
    derived === undefined ? declared.recovery.hint : `${derived} ${declared.recovery.hint}`;
  return new McpError(
    error.code,
    error.message,
    { ...error.data, recovery: { hint } },
    { cause: error },
  );
}

/**
 * Refuse, as `system_catalog_access`, a `register_as` name spelled like a
 * system catalog the SQL gate denies: the gate refuses that name as a whole
 * word in any case wherever a statement uses it, so no query could select from
 * a table so named. A name that only contains one (`pg_tables_2024`) is
 * admitted, and a name outside the canvas identifier shape is left to the
 * canvas, whose identifier gate names that fault.
 */
function assertSelectableTableName(ctx: Context, name: string): void {
  if (!CANVAS_IDENTIFIER_REGEX.test(name)) return;
  try {
    assertNoSystemCatalogs(name);
  } catch (error) {
    if (!(error instanceof McpError)) throw error;
    const catalog = String(error.data?.catalog);
    throw withContractRecovery(
      ctx,
      validationError(
        `Cannot register a dataframe as ${name}: it is spelled like the system catalog ${catalog}, and every statement naming a system catalog is refused, so no query could select from it.`,
        { reason: SQL_GATE_REASONS.systemCatalogAccess, catalog },
      ),
    );
  }
}

export class CanvasBridge {
  private readonly provenanceQueues = new Map<Context['tenantId'], Set<() => void>>();
  private readonly reads = new Set<{ tenantId: Context['tenantId']; changed: Set<string> }>();

  constructor(private readonly canvas: DataCanvas) {}

  /**
   * A plain read runs independently of the writer queue. If a name gets
   * reused between execution and provenance lookup, its new ranges cannot
   * describe the old result. Track only overlapping reads, never a name cache.
   */
  private trackRead(tenantId: Context['tenantId']) {
    const read = { tenantId, changed: new Set<string>() };
    this.reads.add(read);
    return { changed: read.changed, [Symbol.dispose]: () => this.reads.delete(read) };
  }

  private async store(ctx: Context, meta: DataframeMeta) {
    await ctx.state.set(`${META_PREFIX}${meta.tableName}`, meta);
    for (const read of this.reads) {
      if (read.tenantId === ctx.tenantId) read.changed.add(meta.tableName.toLowerCase());
    }
  }

  /**
   * Shared acquisition serializes minting only. Hold the tenant's turn through
   * the final state write so a stale delete cannot erase a reused name.
   */
  private async lockProvenance({ tenantId, signal }: Context): Promise<Disposable> {
    signal.throwIfAborted();
    const waiting = this.provenanceQueues.get(tenantId);
    const queue = waiting ?? new Set<() => void>();
    if (waiting) {
      const turn = Promise.withResolvers<void>();
      const cancel = () => {
        if (queue.delete(turn.resolve)) turn.reject(signal.reason);
      };
      queue.add(turn.resolve);
      signal.addEventListener('abort', cancel, { once: true });
      try {
        await turn.promise;
      } finally {
        signal.removeEventListener('abort', cancel);
      }
    } else {
      this.provenanceQueues.set(tenantId, queue);
    }
    return {
      [Symbol.dispose]: () => {
        const next = queue.values().next();
        if (next.done) {
          this.provenanceQueues.delete(tenantId);
        } else {
          queue.delete(next.value);
          next.value();
        }
      },
    };
  }

  /**
   * Stage `options.rows` as a new df_<id> table. A canvas failure comes back as
   * a `failed` outcome, logged at warning, with any table the attempt created
   * dropped again; a caller abort rethrows instead.
   */
  async registerDataframe(
    ctx: Context,
    options: RegisterDataframeOptions,
  ): Promise<RegisterDataframeOutcome> {
    if (options.rows.length === 0) {
      ctx.log.debug('Skipping dataframe registration — no rows', {
        sourceTool: options.sourceTool,
      });
      return { status: 'skipped' };
    }

    using _turn = await this.lockProvenance(ctx);
    let attempt: { instance: CanvasInstance; tableName: string } | undefined;
    try {
      const instance = await this.acquireSharedCanvas(ctx);
      await this.reconcile(ctx, instance);
      const tableName = this.mintTableName();
      /**
       * EIA's hyphenated keys ({col}-units companions, and data and label
       * columns) fail the canvas identifier gate; sanitize keys before
       * registration. options.rows (the caller's inline preview) keeps the
       * original names.
       */
      const { rows: safeRows, renamedColumns } = sanitizeRowsForCanvas(options.rows);
      const schema = deriveAllNullableSchema(safeRows);

      const ttlMs = getServerConfig().datasetTtlSeconds * 1000;
      attempt = { instance, tableName };
      const result = await instance.registerTable(tableName, safeRows, {
        schema,
        ttlMs,
        signal: ctx.signal,
      });

      const now = Date.now();
      const meta: DataframeMeta = {
        tableName: result.tableName,
        sourceTool: options.sourceTool,
        queryParams: options.queryParams,
        ...(options.range && { range: options.range }),
        createdAt: new Date(now).toISOString(),
        rowCount: result.rowCount,
        truncated: options.truncated ?? false,
        maxRows: options.maxRows,
      };
      await this.store(ctx, meta);

      ctx.log.info('EIA dataframe registered', {
        tableName: result.tableName,
        rowCount: result.rowCount,
        sourceTool: options.sourceTool,
      });

      return {
        status: 'registered',
        tableName: result.tableName,
        rowCount: result.rowCount,
        // Exact at this instant — the canvas started the sliding window on the
        // registerTable call above. Later queries push it out; describe reports
        // the current value.
        expiresAt: new Date(now + ttlMs).toISOString(),
        columnSchema: schema,
        renamedColumns,
      };
    } catch (error) {
      // A partial append, or a table whose provenance never landed, would be
      // reachable by SQL yet listed nowhere — remove it before reporting.
      if (attempt) await attempt.instance.drop(attempt.tableName).catch(() => false);
      if (ctx.signal.aborted) throw error;
      const message = error instanceof Error ? error.message : String(error);
      ctx.log.warning('EIA dataframe registration failed', {
        error: message,
        sourceTool: options.sourceTool,
      });
      return { status: 'failed', message };
    }
  }

  /**
   * Every dataframe staged for this tenant, newest first, each carrying the
   * canvas's current expiry.
   */
  async describe(ctx: Context): Promise<DataframeEntry[]> {
    using _turn = await this.lockProvenance(ctx);
    const instance = await this.acquireSharedCanvas(ctx);
    const entries = await this.reconcile(ctx, instance);
    return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  private async sourceCoverage(
    ctx: Context,
    sql: string,
    entries: DataframeEntry[] | undefined,
    changed: Set<string> | undefined,
  ): Promise<SourceCoverage> {
    try {
      const sources = await sqlSources(sql, ctx.signal);
      if (!sources.size) return {};
      const names = new Set([...sources].map((name) => name.toLowerCase()));
      const metadata =
        entries ??
        (
          await ctx.state.getMany<DataframeMeta>([...sources].map((name) => META_PREFIX + name))
        ).values();
      const byName = new Map<string, DataframeMeta>();
      for (const meta of metadata) byName.set(meta.tableName.toLowerCase(), meta);
      // State keys preserve case, but DuckDB identifiers are case-insensitive.
      if (!entries && byName.size < names.size) {
        for await (const { meta } of this.iterateMeta(ctx)) {
          const key = meta.tableName.toLowerCase();
          if (names.has(key)) byName.set(key, meta);
          if (byName.size === names.size) break;
        }
      }
      const roots = new Map<string, StagedRange & { name: string }>();
      let unknown = false;
      for (const name of names) {
        const meta = byName.get(name);
        if (!meta || changed?.has(name)) {
          unknown = true;
          continue;
        }
        if (meta.range) {
          if (meta.range.first_row > 1 || meta.range.last_row < meta.range.total) {
            roots.set(meta.tableName, { name: meta.tableName, ...meta.range });
          }
        } else if (meta.sourceTool === 'eia_query_route' || meta.coverageUnknown) {
          unknown = true;
        }
        for (const source of meta.partialSources ?? []) roots.set(source.name, source);
      }
      return {
        ...(unknown && { coverageUnknown: true }),
        ...(roots.size && { partialSources: [...roots.values()] }),
      };
    } catch (error) {
      ctx.signal.throwIfAborted();
      if (error instanceof Error && error.name === 'AbortError') throw error;
      ctx.log.warning('Could not establish SQL source coverage.');
      return { coverageUnknown: true };
    }
  }

  async query(
    ctx: Context,
    sql: string,
    options: BridgeQueryOptions = {},
  ): Promise<
    SourceCoverage & { result: QueryResult; meta?: { tableName: string; expiresAt: string } }
  > {
    if (options.registerAs !== undefined) assertSelectableTableName(ctx, options.registerAs);
    using _turn = options.registerAs === undefined ? undefined : await this.lockProvenance(ctx);
    const instance = await this.acquireSharedCanvas(ctx);
    const ttlMs = getServerConfig().datasetTtlSeconds * 1000;
    // Only the register_as branch writes provenance; a plain SELECT skips the
    // reconciliation pass so the analytical path stays a single canvas round trip.
    const entries =
      options.registerAs === undefined ? undefined : await this.reconcile(ctx, instance);
    using read = entries ? undefined : this.trackRead(ctx.tenantId);

    let result: QueryResult;
    try {
      result = await instance.query(sql, {
        denySystemCatalogs: true,
        ...(options.preview !== undefined && { preview: options.preview }),
        ...(options.rowLimit !== undefined && { rowLimit: options.rowLimit }),
        ...(options.registerAs !== undefined && { registerAs: options.registerAs, ttlMs }),
        signal: ctx.signal,
      });
    } catch (error) {
      throw withContractRecovery(ctx, error);
    }

    const now = Date.now();
    const tableName = options.registerAs && result.tableName;
    try {
      const coverage = await this.sourceCoverage(ctx, sql, entries, read?.changed);
      ctx.signal.throwIfAborted();
      if (!tableName) return { result, ...coverage };
      await this.store(ctx, {
        tableName,
        sourceTool: options.sourceTool ?? 'eia_dataframe_query',
        queryParams: options.queryParams ?? { sql },
        createdAt: new Date(now).toISOString(),
        rowCount: result.rowCount,
        truncated: false,
        maxRows: undefined,
        ...coverage,
      });
      return {
        result,
        ...coverage,
        meta: { tableName, expiresAt: new Date(now + ttlMs).toISOString() },
      };
    } catch (error) {
      if (tableName) await instance.drop(tableName);
      throw error;
    }
  }

  /**
   * Drop a table, then its provenance. The canvas is authoritative on whether
   * anything was removed, so it is asked first: provenance is deleted only once
   * it answers — including for a name it no longer holds, whose provenance is
   * stale — and a canvas that cannot be reached or throws leaves table and
   * provenance exactly as they were, reported as `failed`.
   */
  async drop(ctx: Context, tableName: string): Promise<DropDataframeOutcome> {
    using _turn = await this.lockProvenance(ctx);
    let dropped: boolean;
    try {
      const instance = await this.acquireSharedCanvas(ctx);
      dropped = await instance.drop(tableName);
    } catch (error) {
      if (ctx.signal.aborted) throw error;
      const message = error instanceof Error ? error.message : String(error);
      ctx.log.warning('Canvas drop failed', { tableName, error: message });
      return { status: 'failed', message };
    }
    await ctx.state.delete(`${META_PREFIX}${tableName}`);
    return { status: dropped ? 'dropped' : 'absent' };
  }

  /**
   * Delete provenance for tables the canvas no longer holds — swept at the end
   * of a sliding window, dropped, or lost with a recycled canvas — and return
   * the survivors joined with the canvas's current per-table expiry. Runs on
   * the registration and listing paths: the
   * canvas sweeper removes tables without telling the bridge, so a caller who
   * only stages and queries would otherwise accumulate provenance for tables
   * that stopped existing hours ago.
   *
   * Provenance is read before the canvas listing. Provenance is written only
   * after its table's registration resolves, so every entry read first names a
   * table the later listing holds unless it is really gone; listed the other
   * way round, a table committing during the listing could have its
   * provenance read and deleted while it stays queryable.
   */
  private async reconcile(ctx: Context, instance: CanvasInstance): Promise<DataframeEntry[]> {
    const stored: Array<{ key: string; meta: DataframeMeta }> = [];
    for await (const entry of this.iterateMeta(ctx)) stored.push(entry);
    const live = new Map((await instance.describe()).map((table) => [table.name, table]));

    const entries: DataframeEntry[] = [];
    for (const { key, meta } of stored) {
      const table = live.get(meta.tableName);
      if (!table) {
        await ctx.state.delete(key);
        ctx.log.debug('Dropped provenance for a dataframe the canvas no longer holds', {
          tableName: meta.tableName,
        });
        continue;
      }
      entries.push({ ...meta, columnSchema: table.columns, expiresAt: table.expiresAt });
    }
    return entries;
  }

  private async *iterateMeta(ctx: Context): AsyncGenerator<{ key: string; meta: DataframeMeta }> {
    let cursor: string | undefined;
    do {
      const page = await ctx.state.list(META_PREFIX, {
        ...(cursor !== undefined && { cursor }),
        limit: 100,
      });
      for (const item of page.items) {
        if (item.value) yield { key: item.key, meta: item.value as DataframeMeta };
      }
      cursor = page.cursor;
    } while (cursor);
  }

  /**
   * The tenant's one canvas, through the framework's shared acquire: one
   * resolution per tenant runs at a time, so concurrent first calls converge on
   * the canvas the first one mints. A stored id the canvas no longer knows
   * (idle, swept, or past the absolute cap, where the stored id expires with
   * it) is replaced by a fresh canvas; any other failure propagates with the id
   * kept, since forgetting a live canvas orphans every table on it. A cold
   * describe, query, or drop mints too, keeping its answer (an empty list,
   * `missing_table`, `absent`), and provenance a replaced canvas leaves behind
   * is dropped by the next `reconcile`, so nothing runs on replacement.
   */
  private acquireSharedCanvas(ctx: Context): Promise<CanvasInstance> {
    return this.canvas.acquireShared(ctx, { stateKey: CANVAS_ID_KEY });
  }

  private mintTableName(): string {
    const left = idGenerator.generateRandomString(5, TABLE_NAME_CHARSET);
    const right = idGenerator.generateRandomString(5, TABLE_NAME_CHARSET);
    return `df_${left}_${right}`;
  }
}

let _bridge: CanvasBridge | undefined;

export function initCanvasBridge(canvas: DataCanvas | undefined): void {
  _bridge = canvas ? new CanvasBridge(canvas) : undefined;
}

export function getCanvasBridge(): CanvasBridge | undefined {
  return _bridge;
}

export function _resetCanvasBridge(): void {
  _bridge = undefined;
}
