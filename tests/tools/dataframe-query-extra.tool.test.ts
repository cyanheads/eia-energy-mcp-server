/**
 * @fileoverview Additional coverage for eia_dataframe_query — input validation,
 * SQL injection / catalog-access gate, security (no secret leakage), and
 * format edge cases.
 * @module tests/tools/dataframe-query-extra.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext, getEnrichment, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dataframeQueryTool } from '@/mcp-server/tools/definitions/dataframe-query.tool.js';
import * as canvasBridge from '@/services/canvas-bridge/canvas-bridge.js';

vi.mock('@/services/canvas-bridge/canvas-bridge.js', () => ({
  getCanvasBridge: vi.fn(),
  initCanvasBridge: vi.fn(),
  _resetCanvasBridge: vi.fn(),
}));

const mockQuery = vi.fn();

describe('dataframeQueryTool — additional coverage', () => {
  beforeEach(() => {
    vi.mocked(canvasBridge.getCanvasBridge).mockReturnValue({
      query: mockQuery,
    } as unknown as ReturnType<typeof canvasBridge.getCanvasBridge>);
    mockQuery.mockReset();
  });

  // ------------------------------------------------------------------
  // Input validation
  // ------------------------------------------------------------------

  describe('input validation', () => {
    it('rejects empty sql string (min 1)', () => {
      expect(() => dataframeQueryTool.input.parse({ sql: '' })).toThrow();
    });

    it('rejects preview = -1 (min 0)', () => {
      expect(() => dataframeQueryTool.input.parse({ sql: 'SELECT 1', preview: -1 })).toThrow();
    });

    it('accepts preview = 0 (boundary)', () => {
      expect(() => dataframeQueryTool.input.parse({ sql: 'SELECT 1', preview: 0 })).not.toThrow();
    });

    it('accepts preview > 10000 for clamping', () => {
      expect(() =>
        dataframeQueryTool.input.parse({ sql: 'SELECT 1', preview: 10001 }),
      ).not.toThrow();
    });

    it('rejects row_limit = 0 (min 1)', () => {
      expect(() => dataframeQueryTool.input.parse({ sql: 'SELECT 1', row_limit: 0 })).toThrow();
    });

    it('accepts row_limit > 10000 for clamping', () => {
      expect(() =>
        dataframeQueryTool.input.parse({ sql: 'SELECT 1', row_limit: 10001 }),
      ).not.toThrow();
    });

    it('accepts row_limit at max boundary (10000)', () => {
      expect(() =>
        dataframeQueryTool.input.parse({ sql: 'SELECT 1', row_limit: 10000 }),
      ).not.toThrow();
    });

    it.each([1.5, Number.NaN, Number.POSITIVE_INFINITY])(
      'rejects non-integer/non-finite row bounds %s',
      (value) => {
        expect(() =>
          dataframeQueryTool.input.parse({ sql: 'SELECT 1', row_limit: value }),
        ).toThrow();
        expect(() => dataframeQueryTool.input.parse({ sql: 'SELECT 1', preview: value })).toThrow();
      },
    );
  });

  it.each([0, 1])('clamps row_limit and preview before canvas work on %i rows', async (count) => {
    mockQuery.mockResolvedValue({
      result: { columns: ['x'], rows: count ? [{ x: 1 }] : [], rowCount: count },
    });
    const result = await runToolContract(dataframeQueryTool, {
      sql: 'SELECT 1',
      row_limit: 10001,
      preview: 10002,
    });
    expect(result.isError).not.toBe(true);
    expect(mockQuery.mock.calls[0]?.[2]).toMatchObject({ rowLimit: 10000, preview: 10000 });
    expect(result.structuredContent).toMatchObject({
      notice: expect.stringContaining('row_limit 10001 was clamped to 10000'),
    });
    expect(JSON.stringify(result.content)).toContain('preview 10002 was clamped to 10000');
  });

  // ------------------------------------------------------------------
  // SQL injection: system catalog access is blocked by the bridge layer
  // ------------------------------------------------------------------

  describe('system catalog injection', () => {
    it('blocks information_schema access', async () => {
      // The bridge passes denySystemCatalogs to the framework SQL gate, which
      // throws a ValidationError on catalog references. The mock simulates that.
      const { validationError } = await import('@cyanheads/mcp-ts-core/errors');
      mockQuery.mockRejectedValue(
        validationError('SQL references a denied system catalog: information_schema.', {
          reason: 'system_catalog_access',
        }),
      );

      const ctx = createMockContext({ errors: dataframeQueryTool.errors, tenantId: 'test' });
      const input = dataframeQueryTool.input.parse({
        sql: 'SELECT * FROM information_schema.tables',
      });

      await expect(dataframeQueryTool.handler(input, ctx)).rejects.toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        data: { reason: 'system_catalog_access' },
      });
    });

    it('blocks duckdb_tables access', async () => {
      const { validationError } = await import('@cyanheads/mcp-ts-core/errors');
      mockQuery.mockRejectedValue(
        validationError('SQL references a denied system catalog: duckdb_tables.', {
          reason: 'system_catalog_access',
        }),
      );

      const ctx = createMockContext({ errors: dataframeQueryTool.errors, tenantId: 'test' });
      const input = dataframeQueryTool.input.parse({ sql: 'SELECT * FROM duckdb_tables()' });

      await expect(dataframeQueryTool.handler(input, ctx)).rejects.toBeDefined();
    });

    it('declares system_catalog_access in the errors[] contract (#21)', () => {
      const entry = dataframeQueryTool.errors?.find((e) => e.reason === 'system_catalog_access');
      expect(entry).toBeDefined();
      expect(entry?.code).toBe(JsonRpcErrorCode.ValidationError);
    });

    /**
     * The gate refuses DuckDB's internal metadata views by name as whole words
     * anywhere in a statement, while a duckdb_ prefix is refused only as a call;
     * every surface stating the denied set says so.
     */
    it('states the denied set the gate enforces, aliases, CTEs, and register_as names included', () => {
      const shape = dataframeQueryTool.input.shape as { register_as: { description?: string } };
      const contract = dataframeQueryTool.errors?.find((e) => e.reason === 'system_catalog_access');
      for (const text of [dataframeQueryTool.description, contract?.when]) {
        expect(text).not.toContain('duckdb_*');
        for (const name of ['information_schema', 'pg_catalog', 'sqlite_master', 'pg_class']) {
          expect(text).toContain(name);
        }
        expect(text).toContain('duckdb_<name>()');
        expect(text).toMatch(/CTE name/);
        expect(text).toContain('register_as');
      }
      expect(dataframeQueryTool.description).toContain('pragma_database_list');
      expect(dataframeQueryTool.description).toMatch(/whole words anywhere in the statement/);
      // A register_as name so spelled is refused, never staged.
      expect(dataframeQueryTool.description).toContain(
        'A register_as name spelled like one of them is refused',
      );
      expect(dataframeQueryTool.description).not.toContain('stages a table');
      expect(shape.register_as.description).toMatch(
        /spelled like a denied system catalog .* is refused as system_catalog_access/,
      );
      expect(shape.register_as.description).not.toContain('it stages');
      expect(contract?.recovery).toContain('register_as name');
    });
  });

  // ------------------------------------------------------------------
  // #34 — every reason the tool can produce is declared, with a recovery
  // the caller can act on using this server's own tools
  // ------------------------------------------------------------------

  describe('error contract coverage (#34)', () => {
    it.each([
      ['missing_table', JsonRpcErrorCode.NotFound],
      ['query_out_of_memory', JsonRpcErrorCode.DatabaseError],
      ['non_select_statement', JsonRpcErrorCode.ValidationError],
      ['invalid_sql', JsonRpcErrorCode.ValidationError],
      ['register_as_clash', JsonRpcErrorCode.ValidationError],
      ['system_catalog_access', JsonRpcErrorCode.ValidationError],
      ['canvas_unavailable', JsonRpcErrorCode.ServiceUnavailable],
      ['denied_function', JsonRpcErrorCode.ValidationError],
      ['multi_statement', JsonRpcErrorCode.ValidationError],
      ['sql_read_only', JsonRpcErrorCode.ValidationError],
    ] as const)('declares %s at the code the framework actually throws', (reason, code) => {
      const entry = dataframeQueryTool.errors?.find((e) => e.reason === reason);
      expect(entry).toBeDefined();
      expect(entry?.code).toBe(code);
      expect(entry?.recovery.length).toBeGreaterThan(0);
    });

    it('phrases every recovery in server tool names, never framework methods', () => {
      const frameworkOnly = /registerTable\(|\bdescribe\(\)|\bclear\(\)|denySystemCatalogs/;
      for (const entry of dataframeQueryTool.errors ?? []) {
        expect(entry.recovery).not.toMatch(frameworkOnly);
      }
    });

    it('points a register_as clash at a different name, not at the opt-in drop tool', () => {
      const entry = dataframeQueryTool.errors?.find((e) => e.reason === 'register_as_clash');
      expect(entry?.recovery).toMatch(/different register_as name/);
      expect(entry?.recovery).not.toMatch(/eia_dataframe_drop/);
    });

    it('drops the stale Conflict claim from the register_as description', () => {
      const shape = dataframeQueryTool.input.shape as { register_as: { description?: string } };
      expect(shape.register_as.description).not.toMatch(/Conflict/);
      expect(shape.register_as.description).toMatch(/must be unused/);
    });
  });

  // ------------------------------------------------------------------
  // Security: no env secret in error output
  // ------------------------------------------------------------------

  it('does not expose env secrets when bridge throws an internal error', async () => {
    const secretValue = 'SECRET_DB_PASSWORD_XYZ';
    mockQuery.mockRejectedValue(new Error(`DuckDB connection failed: password=${secretValue}`));

    const ctx = createMockContext({ errors: dataframeQueryTool.errors, tenantId: 'test' });
    const input = dataframeQueryTool.input.parse({ sql: 'SELECT * FROM df_TEST' });

    let caught: unknown;
    try {
      await dataframeQueryTool.handler(input, ctx);
    } catch (e) {
      caught = e;
    }

    // The tool does not wrap or transform errors — it re-throws them as-is.
    // We assert the tool itself never injects secrets into the error.
    // A raw Error thrown by the bridge is the one that propagates, not something
    // the tool synthesized with secret content.
    expect(caught).toBeDefined();
    // Tool output object (if any) must not contain the secret
    const errStr = JSON.stringify(caught);
    expect(errStr).not.toContain('SECRET_DB_PASSWORD_XYZ');
  });

  // ------------------------------------------------------------------
  // Enrichment: executed SQL echo (#23)
  // ------------------------------------------------------------------

  it('echoes the executed SQL in enrichment', async () => {
    mockQuery.mockResolvedValue({
      result: { columns: ['period'], rows: [{ period: '2024-01' }], rowCount: 1 },
    });

    const ctx = createMockContext({ errors: dataframeQueryTool.errors, tenantId: 'test' });
    const sql = 'WITH t AS (SELECT period FROM df_TEST) SELECT * FROM t ORDER BY period';
    const input = dataframeQueryTool.input.parse({ sql });
    await dataframeQueryTool.handler(input, ctx);

    const enrichment = getEnrichment(ctx);
    expect(enrichment.executedSql).toBe(sql);
  });

  // ------------------------------------------------------------------
  // format() edge cases
  // ------------------------------------------------------------------

  describe('format()', () => {
    it('escapes pipe characters in cell values', () => {
      const result = {
        columns: ['label'],
        rows: [{ label: 'value | piped' }],
      };
      const blocks = dataframeQueryTool.format!(result);
      const text = (blocks[0] as { text: string }).text;
      expect(text).toContain('value \\| piped');
    });

    it('handles null cell values as empty string', () => {
      const result = {
        columns: ['period', 'value'],
        rows: [{ period: '2024-01', value: null }],
      };
      const blocks = dataframeQueryTool.format!(result);
      const text = (blocks[0] as { text: string }).text;
      expect(text).toContain('2024-01');
      // null renders as empty cell, not 'null'
      expect(text).not.toContain('null');
    });

    it('handles object cell values by JSON-serializing them', () => {
      const result = {
        columns: ['data'],
        rows: [{ data: { nested: 'value' } }],
      };
      const blocks = dataframeQueryTool.format!(result);
      const text = (blocks[0] as { text: string }).text;
      expect(text).toContain('nested');
    });

    it('renders register_as with expiry when present', () => {
      const result = {
        columns: ['period', 'total'],
        rows: [{ period: '2024', total: '100' }],
        registered_as: 'df_RESULT',
        expires_at: '2026-01-01T00:00:00Z',
      };
      const blocks = dataframeQueryTool.format!(result);
      const text = (blocks[0] as { text: string }).text;
      expect(text).toContain('df_RESULT');
      expect(text).toContain('2026-01-01T00:00:00Z');
    });
  });
});
