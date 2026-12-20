/**
 * @fileoverview Tool argument aliases through the production contract parser (#63, #123).
 * @module tests/tools/route-aliases.tool.test
 */
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _resetServerConfig } from '@/config/server-config.js';
import { browseRoutesTool } from '@/mcp-server/tools/definitions/browse-routes.tool.js';
import { dataframeQueryTool } from '@/mcp-server/tools/definitions/dataframe-query.tool.js';
import { describeRouteTool } from '@/mcp-server/tools/definitions/describe-route.tool.js';
import { queryRouteTool } from '@/mcp-server/tools/definitions/query-route.tool.js';
import { searchRoutesTool } from '@/mcp-server/tools/definitions/search-routes.tool.js';
import { _resetCanvasBridge, initCanvasBridge } from '@/services/canvas-bridge/canvas-bridge.js';
import { _resetEiaApiService, initEiaApiService } from '@/services/eia/eia-service.js';
import {
  _resetRouteCache,
  initRouteCache,
  markIndexPassSettled,
} from '@/services/eia/route-cache.js';

const route = 'electricity/retail-sales';
const definitions = [browseRoutesTool, describeRouteTool, queryRouteTool] as const;

/** Call the contract parser with raw wire args (aliases or unknown keys outside the input schema). */
function callWithRawArgs(
  definition: Parameters<typeof runToolContract>[0],
  args: Record<string, unknown>,
) {
  return runToolContract(definition, args as Parameters<typeof runToolContract>[1]);
}

const STATE_FACET_VALUES = Array.from({ length: 6 }, (_, i) => ({
  id: `S${i}`,
  name: `State ${i}`,
}));

const DATA_ROWS = Array.from({ length: 4 }, (_, i) => ({
  period: `2024-0${i + 1}`,
  stateid: 'TX',
  price: String(10 + i),
  'price-units': 'cents per kilowatt-hour',
}));

describe('route aliases', () => {
  beforeEach(() => {
    vi.stubEnv('EIA_API_KEY', 'test-key');
    _resetServerConfig();
    _resetCanvasBridge();
    _resetEiaApiService();
    _resetRouteCache();
    initEiaApiService();
    initRouteCache(
      [
        {
          id: 'electricity',
          name: 'Electricity',
          routes: [
            {
              id: 'retail-sales',
              name: 'Sales',
              frequency: [{ id: 'monthly', description: 'Monthly', query: 'M', format: 'YYYY-MM' }],
              facets: [{ id: 'stateid', description: 'State' }],
              data: {
                price: { alias: 'Price', units: 'cents per kilowatt-hour' },
                sales: { alias: 'Sales', units: 'million kilowatthours' },
              },
            },
            {
              id: 'generation',
              name: 'Generation',
              frequency: [{ id: 'monthly', description: 'Monthly', query: 'M', format: 'YYYY-MM' }],
              facets: [],
              data: { value: { alias: 'Value', units: '' } },
            },
            {
              id: 'capacity',
              name: 'Capacity',
              frequency: [{ id: 'annual', description: 'Annual', query: 'A', format: 'YYYY' }],
              facets: [],
              data: { value: { alias: 'Value', units: '' } },
            },
          ],
        },
      ],
      [],
    );
    markIndexPassSettled('steo_series');
    markIndexPassSettled('seds_series');
    markIndexPassSettled('total_energy_series');
    markIndexPassSettled('facet_values');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = new URL(String(input));
        if (url.pathname.includes('/facet/stateid')) {
          return Response.json({
            response: {
              totalFacets: STATE_FACET_VALUES.length,
              facets: STATE_FACET_VALUES,
            },
          });
        }
        if (url.pathname.includes('/data/')) {
          const offset = Number(url.searchParams.get('offset') ?? '0');
          const length = Number(url.searchParams.get('length') ?? '25');
          return Response.json({
            response: {
              total: String(DATA_ROWS.length),
              data: DATA_ROWS.slice(offset, offset + length),
              frequency: 'monthly',
              dateFormat: 'YYYY-MM',
            },
          });
        }
        return Response.json({
          response: {
            id: 'retail-sales',
            name: 'Sales',
            data: {
              price: { alias: 'Price', units: 'cents per kilowatt-hour' },
              sales: { alias: 'Sales', units: 'million kilowatthours' },
            },
            facets: [{ id: 'stateid', description: 'State' }],
            frequency: [{ id: 'monthly', description: 'Monthly', query: 'M', format: 'YYYY-MM' }],
            startPeriod: '2024-01',
            endPeriod: '2024-04',
            defaultFrequency: 'monthly',
            defaultDateFormat: 'YYYY-MM',
          },
        });
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    _resetServerConfig();
    _resetCanvasBridge();
    _resetEiaApiService();
    _resetRouteCache();
  });

  for (const definition of definitions) {
    const canonical = definition.name === 'eia_browse_routes' ? 'path' : 'route';
    const alias = canonical === 'path' ? 'route' : 'path';
    it(`${definition.name} accepts the alias without changing its schema`, async () => {
      const expected = await runToolContract(definition, { [canonical]: route });
      const actual = await runToolContract(definition, { [alias]: route });
      expect(expected.isError).not.toBe(true);
      expect(actual).toEqual(expected);
      expect(definition.input.shape).toHaveProperty(canonical);
      expect(definition.input.shape).not.toHaveProperty(alias);
    });
    it(`${definition.name} rejects both spellings before upstream I/O`, async () => {
      const result = await runToolContract(definition, { path: route, route: 'steo' });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({
        error: {
          code: -32602,
          data: { reason: 'invalid_arguments', recovery: { hint: expect.any(String) } },
        },
      });
      expect(fetch).not.toHaveBeenCalled();
    });
    it(`${definition.name} rejects a malformed alias with a recovery hint`, async () => {
      const result = await runToolContract(definition, { [alias]: true });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({
        error: { code: -32602, data: { recovery: { hint: expect.any(String) } } },
      });
      expect(result.content).toContainEqual(
        expect.objectContaining({ text: expect.stringContaining('string') }),
      );
      expect(fetch).not.toHaveBeenCalled();
    });
  }

  describe('EIA API and sibling count aliases (#123)', () => {
    it.each([
      {
        label: 'eia_query_route facets -> filters',
        definition: queryRouteTool,
        alias: 'facets',
        canonical: 'filters',
        canonicalArgs: { route, filters: { stateid: ['TX'] } },
        aliasedArgs: { route, facets: { stateid: ['TX'] } },
      },
      {
        label: 'eia_query_route data -> columns',
        definition: queryRouteTool,
        alias: 'data',
        canonical: 'columns',
        canonicalArgs: { route, columns: ['price'] },
        aliasedArgs: { route, data: ['price'] },
      },
      {
        label: 'eia_query_route limit -> length',
        definition: queryRouteTool,
        alias: 'limit',
        canonical: 'length',
        canonicalArgs: { route, length: 2 },
        aliasedArgs: { route, limit: 2 },
      },
      {
        label: 'eia_search_routes length -> limit',
        definition: searchRoutesTool,
        alias: 'length',
        canonical: 'limit',
        canonicalArgs: { query: 'electricity', limit: 2 },
        aliasedArgs: { query: 'electricity', length: 2 },
      },
      {
        label: 'eia_describe_route limit -> values_limit',
        definition: describeRouteTool,
        alias: 'limit',
        canonical: 'values_limit',
        canonicalArgs: { route, values_limit: 2 },
        aliasedArgs: { route, limit: 2 },
      },
    ])(
      '$label matches canonical output on both surfaces and stays absent from input.shape',
      async ({ definition, alias, canonical, canonicalArgs, aliasedArgs }) => {
        const expected = await runToolContract(definition, canonicalArgs);
        const actual = await runToolContract(definition, aliasedArgs);
        expect(expected.isError).not.toBe(true);
        expect(actual).toEqual(expected);
        expect(definition.input.shape).toHaveProperty(canonical);
        expect(definition.input.shape).not.toHaveProperty(alias);
      },
    );

    it('accepts all four aliases together on eia_query_route and preserves blank/space filter rules', async () => {
      const canonical = await runToolContract(queryRouteTool, {
        route,
        filters: { stateid: ['TX', ''], primeMover: ' ' },
        columns: ['price', ''],
        length: 2,
      });
      const aliased = await callWithRawArgs(queryRouteTool, {
        path: route,
        facets: { stateid: ['TX', ''], primeMover: ' ' },
        data: ['price', ''],
        limit: 2,
      });
      expect(canonical.isError).not.toBe(true);
      expect(aliased).toEqual(canonical);
      expect(aliased.structuredContent).toMatchObject({
        returned_count: 2,
        appliedFilters: { stateid: ['TX'], primeMover: ' ' },
        appliedColumns: ['price'],
        appliedLength: 2,
      });
    });

    it.each([
      {
        label: 'eia_query_route facets + filters',
        definition: queryRouteTool,
        args: { route, filters: { stateid: 'TX' }, facets: { stateid: 'CA' } },
        expectedHint: 'facets is an alias of filters',
      },
      {
        label: 'eia_query_route data + columns',
        definition: queryRouteTool,
        args: { route, columns: ['price'], data: ['sales'] },
        expectedHint: 'data is an alias of columns',
      },
      {
        label: 'eia_query_route limit + length',
        definition: queryRouteTool,
        args: { route, length: 5, limit: 2 },
        expectedHint: 'limit is an alias of length',
      },
      {
        label: 'eia_search_routes length + limit',
        definition: searchRoutesTool,
        args: { query: 'electricity', limit: 5, length: 2 },
        expectedHint: 'length is an alias of limit',
      },
      {
        label: 'eia_describe_route limit + values_limit',
        definition: describeRouteTool,
        args: { route, values_limit: 5, limit: 2 },
        expectedHint: 'limit is an alias of values_limit',
      },
    ])(
      '$label rejects alias + canonical together before upstream I/O',
      async ({ definition, args, expectedHint }) => {
        const result = await runToolContract(definition, args);
        expect(result.isError).toBe(true);
        expect(result.structuredContent).toMatchObject({
          error: {
            code: -32602,
            data: {
              reason: 'invalid_arguments',
              recovery: { hint: expect.stringContaining(expectedHint) },
            },
          },
        });
        expect(fetch).not.toHaveBeenCalled();
      },
    );

    it('rejects facets sent as describe output array shape with filters recovery hint before upstream I/O', async () => {
      const result = await callWithRawArgs(queryRouteTool, {
        route,
        facets: [{ id: 'stateid', values: [] }],
      });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({
        error: {
          code: -32602,
          data: {
            reason: 'invalid_arguments',
            recovery: { hint: expect.stringMatching(/filters.*record|expected record/i) },
          },
        },
      });
      expect(result.content).toContainEqual(
        expect.objectContaining({
          text: expect.not.stringContaining('Unrecognized key'),
        }),
      );
      expect(fetch).not.toHaveBeenCalled();
    });

    it.each([
      {
        label: 'eia_query_route non-numeric limit',
        definition: queryRouteTool,
        args: { route, limit: 'many' },
        canonicalField: 'length',
      },
      {
        label: 'eia_search_routes non-numeric length',
        definition: searchRoutesTool,
        args: { query: 'electricity', length: 'many' },
        canonicalField: 'limit',
      },
      {
        label: 'eia_describe_route non-numeric limit',
        definition: describeRouteTool,
        args: { route, limit: 'many' },
        canonicalField: 'values_limit',
      },
    ])(
      '$label fails the count schema before upstream I/O',
      async ({ definition, args, canonicalField }) => {
        const result = await runToolContract(definition, args);
        expect(result.isError).toBe(true);
        expect(result.structuredContent).toMatchObject({
          error: {
            code: -32602,
            data: {
              reason: 'invalid_arguments',
              recovery: {
                hint: expect.stringMatching(
                  new RegExp(`${canonicalField}.*number|number.*${canonicalField}`, 'i'),
                ),
              },
            },
          },
        });
        expect(result.content).toContainEqual(
          expect.objectContaining({
            text: expect.not.stringContaining('Unrecognized key'),
          }),
        );
        expect(fetch).not.toHaveBeenCalled();
      },
    );

    it.each([
      {
        label: 'eia_query_route limit over cap',
        definition: queryRouteTool,
        args: { route, limit: 99999 },
        expectedNotice: 'Requested length 99999 was clamped to 5000.',
      },
      {
        label: 'eia_search_routes length over cap',
        definition: searchRoutesTool,
        args: { query: 'electricity', length: 999 },
        expectedNotice: 'Requested limit 999 was clamped to 30.',
      },
      {
        label: 'eia_describe_route limit over cap',
        definition: describeRouteTool,
        args: { route, limit: 5000 },
        expectedNotice: 'Requested values_limit 5000 was clamped to 1000.',
      },
    ])('$label clamps with notice by default', async ({ definition, args, expectedNotice }) => {
      const clamped = await runToolContract(definition, args);
      expect(clamped.isError).not.toBe(true);
      expect(clamped.structuredContent).toMatchObject({
        notice: expect.stringContaining(expectedNotice),
      });
      expect(clamped.content).toContainEqual(
        expect.objectContaining({ text: expect.stringContaining(expectedNotice) }),
      );
    });

    it('rejects over-cap aliased counts before upstream I/O when EIA_CLAMP_LIMITS=false', {
      timeout: 30_000,
    }, async () => {
      // Reload definitions so countSchema's z.lazy resolves under EIA_CLAMP_LIMITS=false.
      vi.resetModules();
      vi.stubEnv('EIA_CLAMP_LIMITS', 'false');
      const [
        { queryRouteTool: strictQuery },
        { searchRoutesTool: strictSearch },
        { describeRouteTool: strictDescribe },
      ] = await Promise.all([
        import('@/mcp-server/tools/definitions/query-route.tool.js'),
        import('@/mcp-server/tools/definitions/search-routes.tool.js'),
        import('@/mcp-server/tools/definitions/describe-route.tool.js'),
      ]);

      const cases = [
        [strictQuery, { route, limit: 99999 }],
        [strictSearch, { query: 'electricity', length: 999 }],
        [strictDescribe, { route, limit: 5000 }],
      ] as const;

      for (const [definition, args] of cases) {
        const rejected = await runToolContract(definition, args);
        expect(rejected.isError, definition.name).toBe(true);
        expect(rejected.structuredContent, definition.name).toMatchObject({
          error: {
            code: -32602,
            data: { reason: 'invalid_arguments', recovery: { hint: expect.any(String) } },
          },
        });
      }
      expect(fetch).not.toHaveBeenCalled();
    });

    it('does not cap staging when limit is passed with stage: true on eia_query_route', async () => {
      let stagedRowCount = 0;
      const fakeCanvas = {
        acquireShared: vi.fn(async () => ({
          id: 'canvas-1',
          describe: vi.fn(async () => []),
          registerTable: vi.fn(async (tableName: string, rows: unknown[]) => {
            stagedRowCount = rows.length;
            return { tableName, rowCount: rows.length };
          }),
        })),
      };
      initCanvasBridge(fakeCanvas as unknown as Parameters<typeof initCanvasBridge>[0]);

      const result = await callWithRawArgs(queryRouteTool, {
        route,
        limit: 2,
        stage: true,
      });
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toMatchObject({
        returned_count: 2,
        total: DATA_ROWS.length,
        appliedLength: 2,
      });
      expect(stagedRowCount).toBe(DATA_ROWS.length);
    });

    it('keeps eia_dataframe_query free of a limit alias', async () => {
      const result = await callWithRawArgs(dataframeQueryTool, {
        sql: 'SELECT 1',
        limit: 5,
      });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({
        error: { code: -32602, data: { reason: 'invalid_arguments' } },
      });
      expect(dataframeQueryTool.input.shape).not.toHaveProperty('limit');
    });
  });
});
