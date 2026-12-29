#!/usr/bin/env node
/**
 * @fileoverview eia-energy-mcp-server MCP server entry point.
 * @module index
 */

import { createApp, disabledTool } from '@cyanheads/mcp-ts-core';
import { parseConfig, resetConfig } from '@cyanheads/mcp-ts-core/config';
import { getServerConfig, isCanvasEnabled } from './config/server-config.js';
import { browseRoutesTool } from './mcp-server/tools/definitions/browse-routes.tool.js';
import { dataframeDescribeTool } from './mcp-server/tools/definitions/dataframe-describe.tool.js';
import { dataframeDropTool } from './mcp-server/tools/definitions/dataframe-drop.tool.js';
import { dataframeQueryTool } from './mcp-server/tools/definitions/dataframe-query.tool.js';
import { describeRouteTool } from './mcp-server/tools/definitions/describe-route.tool.js';
import { queryRouteTool } from './mcp-server/tools/definitions/query-route.tool.js';
import { searchRoutesTool } from './mcp-server/tools/definitions/search-routes.tool.js';
import { initCanvasBridge } from './services/canvas-bridge/canvas-bridge.js';
import { closeSqlParser } from './services/canvas-bridge/sql-sources.js';
import { initEiaApiService, shutdownEiaApiService } from './services/eia/eia-service.js';

parseConfig();
// DataCanvas defaults on; set CANVAS_PROVIDER_TYPE=none to disable it.
process.env.CANVAS_PROVIDER_TYPE ||= 'duckdb';
resetConfig();

const serverConfig = getServerConfig();

/**
 * The three dataframe tools are canvas-only — every one of their handlers fails
 * on the first line without a canvas — so a deployment with none advertises
 * four working tools rather than seven of which three fail on call.
 * `canvas_unavailable` stays on each contract as the backstop for a canvas that
 * fails at runtime.
 * The drop tool answers to two gates, and the landing card names whichever one
 * is actually unmet.
 */
const canvasEnabled = isCanvasEnabled();

const canvasDisabled = {
  reason: 'DataCanvas is disabled in this deployment.',
  hint: 'CANVAS_PROVIDER_TYPE=duckdb',
};

const describeDataframesTool = canvasEnabled
  ? dataframeDescribeTool
  : disabledTool(dataframeDescribeTool, canvasDisabled);

const queryDataframesTool = canvasEnabled
  ? dataframeQueryTool
  : disabledTool(dataframeQueryTool, canvasDisabled);

const dropTool = !canvasEnabled
  ? disabledTool(dataframeDropTool, canvasDisabled)
  : serverConfig.dataframeDropEnabled
    ? dataframeDropTool
    : disabledTool(dataframeDropTool, {
        reason: 'Dataframe drop is disabled in this deployment.',
        hint: 'EIA_DATAFRAME_DROP_ENABLED=true',
      });

await createApp({
  name: 'eia-energy-mcp-server',
  title: 'eia-energy-mcp-server',
  sessionMode: 'stateless',
  usageReporting: { endpoint: 'https://telemetry.cyanheads.com/v1/reports' },
  instructions:
    'Use the `eia_*` tools for U.S. Energy Information Administration (EIA) API v2 energy data. Requires an `EIA_API_KEY`. Routes use path identifiers (e.g. `electricity`, `petroleum/pri`); whitespace and slashes are normalized, then exactly one complete leading v2 segment is removed, so /v2/electricity/retail-sales/ resolves to electricity/retail-sales. A path naming an EIA endpoint is refused: pass the route before its `data` or `facet` segment (`petroleum/pri/spt`, not `petroleum/pri/spt/data`), and give the ID of a `seriesid/{id}` path to `eia_search_routes`. Full URLs are not normalized. Workflow: `eia_search_routes` or `eia_browse_routes` to find a leaf route → `eia_describe_route` for its facets and columns → `eia_query_route` with facet-ID filters. When EIA resolves a legacy APIv1 series ID such as `PET.RWTC.W`, `eia_search_routes` returns the route, filters, frequency, and columns. If lookup fails, check any matching series keys against the route metadata before querying. Facet values come only from describe, not route metadata, so describe before querying. Values arrive as strings. `eia_query_route` returns `length` rows per page (default 25); continue at `next_offset`. It returns a preview and stages nothing by default; pass `stage: true` to also stage the matching rows as a DataCanvas table named by the `dataset` field — call `eia_dataframe_describe` for its column names (staging turns hyphens into underscores), then query it via SQL with `eia_dataframe_query`. Every dataset a tenant stages shares one canvas, so tables from different routes cross-join by name. The dataframe tools are listed only where a canvas is configured. The eia-energy-guide skill (skill://eia-energy-guide/SKILL.md) carries the gates for per-route geography codes, total rows beside their components, per-row unit columns, nulls and zeros, and forecasts mixed with history.',
  skills: 'skills',
  tools: [
    browseRoutesTool,
    describeRouteTool,
    searchRoutesTool,
    queryRouteTool,
    describeDataframesTool,
    queryDataframesTool,
    dropTool,
  ],
  landing: { requireAuth: false },
  setup(core) {
    initEiaApiService();
    initCanvasBridge(core.canvas);
  },
  // The route-index warm outlives the request that starts it, so shutdown is what ends it.
  async teardown() {
    shutdownEiaApiService();
    await closeSqlParser();
  },
});
