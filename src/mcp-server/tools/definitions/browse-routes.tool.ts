/**
 * @fileoverview Tool definition for eia_browse_routes. Lists child routes under
 * a given path in the EIA dataset taxonomy. Start at root (omit path) to see
 * the 14 top-level categories, then drill into subcategories until reaching
 * leaf routes that can be queried with eia_query_route.
 * @module mcp-server/tools/definitions/browse-routes.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { apiKeyRejected } from '@/services/eia/api-key-rejected.js';
import { getEiaApiService } from '@/services/eia/eia-service.js';

export const browseRoutesTool = tool('eia_browse_routes', {
  title: 'Browse EIA Routes',
  description:
    'Lists child routes under a given path in the EIA dataset taxonomy. Start with no path to get the 14 top-level categories (electricity, petroleum, natural-gas, steo, aeo, ieo, seds, etc.), then drill into subcategories. Query leaves and browse categories. An [unknown] child has unresolved: true because its metadata request failed. Browse that path directly to retry. When isLeaf is true on the browsed path itself, switch to eia_describe_route. The first call after server start waits up to 20s for the route tree to warm, then answers from EIA directly.',
  annotations: { readOnlyHint: true, openWorldHint: false },
  inputAliases: { route: 'path' },

  input: z.object({
    path: z
      .string()
      .optional()
      .describe(
        'Route path to browse (e.g. "electricity", "petroleum/pri"). Omit for root. Whitespace and slashes are normalized, then one complete leading v2 segment is removed: "/v2/electricity/retail-sales/" resolves to "electricity/retail-sales", and "/v2/" to root. A path naming an EIA endpoint is refused: pass the route before its data or facet segment ("petroleum/pri/spt", not "petroleum/pri/spt/data" or "petroleum/pri/spt/facet/series"), and give the ID of a seriesid/{id} path to eia_search_routes. Full URLs are not normalized.',
      ),
  }),

  output: z.object({
    path: z.string().describe('The path that was browsed (empty string for root).'),
    children: z
      .array(
        z
          .object({
            id: z.string().describe('Route segment ID.'),
            name: z.string().describe('Human-readable name.'),
            description: z.string().describe('Route description.'),
            route: z
              .string()
              .describe(
                'Full path for browsing, or for eia_describe_route and eia_query_route on a leaf.',
              ),
            isLeaf: z
              .boolean()
              .describe(
                'True for a queryable leaf. False means a category unless unresolved is true.',
              ),
            unresolved: z
              .literal(true)
              .optional()
              .describe('The metadata fetch failed, so the child’s type is unknown.'),
          })
          .describe('A child route entry.'),
      )
      .describe('Child entries under the browsed path.'),
    isLeaf: z
      .boolean()
      .describe(
        'True when the browsed path itself is a leaf route — no children to drill into; use eia_describe_route instead.',
      ),
  }),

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
      when: 'EIA did not answer in time: one attempt passed 45 s, or the call passed its 56 s deadline across retries.',
      recovery:
        'Retry after a short wait — EIA is answering slowly; if it keeps timing out, check api.eia.gov availability.',
    },
    {
      reason: 'route_not_found',
      thrownBy: 'service',
      code: JsonRpcErrorCode.NotFound,
      when: 'Path does not exist in the EIA taxonomy, or names an EIA endpoint rather than a route: a data or facet segment, or a leading seriesid segment.',
      recovery: 'Call eia_browse_routes without a path to see valid top-level categories.',
    },
    {
      reason: 'rate_limited',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ServiceUnavailable,
      retryable: true,
      when: 'EIA rate limit hit (OVER_RATE_LIMIT) while building the route tree on the first call after server start, on the live fetch of the browsed path a cold call falls back to, or while re-fetching a path the warm could not fetch.',
      recovery: 'Back off and retry; use a production EIA API key for higher rate limits.',
    },
    {
      reason: 'upstream_unreachable',
      thrownBy: 'service',
      code: JsonRpcErrorCode.ServiceUnavailable,
      retryable: true,
      when: 'EIA could not be reached (connection refused or reset, DNS failure) while building the route tree on the first call after server start, on the live fetch of the browsed path a cold call falls back to, or while re-fetching a path the warm could not fetch.',
      recovery:
        'Retry after a short wait — EIA could not be reached; if it keeps failing, check api.eia.gov availability.',
    },
  ],

  enrichment: {
    notice: z
      .string()
      .optional()
      .describe('Paths whose metadata could not be fetched and how to retry them.'),
  },

  async handler(input, ctx) {
    ctx.log.info('Executing eia_browse_routes', { path: input.path });
    const result = await getEiaApiService().browse(input.path, ctx);
    const unknown = result.children.filter((child) => child.unresolved).map((child) => child.route);
    if (unknown.length) {
      ctx.enrich.notice(
        `EIA metadata was unavailable for ${unknown.join(', ')}. Call eia_browse_routes with each affected path to retry.`,
      );
    }
    return result;
  },

  format: (result) => {
    const lines: string[] = [];

    if (result.isLeaf && result.children.length === 0) {
      lines.push(
        `**${result.path}** is a leaf route — use eia_describe_route to inspect its facets and columns.`,
      );
    }

    const label = result.path ? `**${result.path}**` : 'root';
    if (result.children.length > 0) {
      lines.push(`Children of ${label} (${result.children.length}):\n`);
    }

    if (result.children.some((c) => c.unresolved)) {
      lines.push(
        'For [unknown] routes, metadata is unresolved. A false isLeaf flag here does not establish a category.',
      );
    }
    for (const c of result.children) {
      const tag = c.unresolved ? '[unknown]' : c.isLeaf ? '[leaf]' : '[cat]';
      lines.push(`${tag} **${c.route}** (${c.id}) — ${c.name}`);
      if (c.description) lines.push(`  ${c.description}`);
    }

    return [{ type: 'text', text: lines.join('\n') }];
  },
});
