# Changelog

All notable changes to this project. Each entry links to its full per-version file in [changelog/](changelog/).

## [0.7.0](changelog/0.7.x/0.7.0.md) — 2026-12-28 · ⚠️ Breaking

Page through EIA search results and see when SQL inputs cover only part of an EIA result.

## [0.6.2](changelog/0.6.x/0.6.2.md) — 2026-12-20

Send an identifying User-Agent header to fix HTTP 403 on Node.js, and accept EIA parameter and sibling count aliases across route tools.

## [0.6.1](changelog/0.6.x/0.6.1.md) — 2026-12-20

Find petroleum and natural gas series by key and inspect staged data with accurate SQL types and row coverage.

## [0.6.0](changelog/0.6.x/0.6.0.md) — 2026-11-14 · ⚠️ Breaking

The route tools refuse EIA endpoint paths ({route}/data, {route}/facet, seriesid/{id}) as route_not_found, and eia_dataframe_query refuses system-catalog names as aliases, CTE names, and register_as names. Concurrent first stagings share one canvas per tenant, and STEO and SEDS series IDs are search terms.

## [0.5.1](changelog/0.5.x/0.5.1.md) — 2026-11-03

eia_search_routes finds a route by its data-column alias, a Monthly Energy Review series by name or ID, and a balancing authority by ISO/RTO acronym; eia_query_route refuses an impossible month, day, or hour before any request; eia_describe_route says where a unitless column's unit is.

## [0.5.0](changelog/0.5.x/0.5.0.md) — 2026-10-29 · ⚠️ Breaking

Pages are exactly length rows (default 25) with the 64,000-byte inline cut removed, cached route metadata expires after 24 hours, and an eia-energy-guide skill is published. Breaking: eia_dataframe_query refuses an unqualified current_schema column or alias.

## [0.4.6](changelog/0.4.x/0.4.6.md) — 2026-10-23 · 🛡️ Security

Legacy series IDs and benchmark facet values in route search, facet-value lookup on describe, one time bound per EIA call, impossible-period refusals, and a 256-character search bound.

## [0.4.5](changelog/0.4.x/0.4.5.md) — 2026-10-21

Query diagnostics and recoverable EIA failures, with DataCanvas enabled by default.

## [0.4.4](changelog/0.4.x/0.4.4.md) — 2026-10-12

Improves search recall (SEDS series, whole-phrase route matches), bounds cold-start waits, caps inline row payloads at 64,000 bytes per surface, and reports DataCanvas and upstream failures instead of masking them.

## [0.4.3](changelog/0.4.x/0.4.3.md) — 2026-10-03

Updates framework error handling and input repair, and refreshes Docker and registry packaging.

## [0.4.2](changelog/0.4.x/0.4.2.md) — 2026-09-19 · ⚠️ Breaking · 🛡️ Security

Route aliases accept both EIA path spellings without changing advertised schemas, literal table values retain their text safely, and the server adopts framework validation and recovery updates.

## [0.4.1](changelog/0.4.x/0.4.1.md) — 2026-08-25 · ⚠️ Breaking

@cyanheads/mcp-ts-core ^0.12.3: tool inputs are now strict — an undeclared top-level argument is rejected by name instead of silently dropped; Bun pinned to 1.4.0; Dockerfile gains a HEALTHCHECK and an image version label

## [0.4.0](changelog/0.4.x/0.4.0.md) — 2026-08-05 · ⚠️ Breaking

eia_query_route staging now opt-in via stage: true (was automatic); canvas-only dataframe tools gated at registration when no canvas is configured; route paths normalized across all three route tools

## [0.3.8](changelog/0.3.x/0.3.8.md) — 2026-08-05

eia_query_route fixes: per-column units rendering, sort/date-format error reasons, canvas-off advisory suppression

## [0.3.7](changelog/0.3.x/0.3.7.md) — 2026-08-05

eia_describe_route keeps facet values EIA sends without a name and quotes a blank identifier in format()

## [0.3.6](changelog/0.3.x/0.3.6.md) — 2026-08-05

eia_dataframe_query surfaces row_limit truncation; eia_describe_route handles offset overshoot, unifies content[]/structuredContent facet windows, and drops restating aliases from format()

## [0.3.5](changelog/0.3.x/0.3.5.md) — 2026-08-05

eia_query_route: incomplete-return advisory suppressed when already accounted for, sort now reaches dataframe provenance, canvas_preview_note reports the staged range for offset-bound stages

## [0.3.4](changelog/0.3.x/0.3.4.md) — 2026-07-31

eia_search_routes now reaches the route behind a multi-term query via a tokenized candidate gate; WEAK_MATCH_SCORE re-derived from 0.9 to 0.72

## [0.3.3](changelog/0.3.x/0.3.3.md) — 2026-07-31

eia_search_routes now waits for a complete index and reports indexComplete/indexGaps; buildRouteTree no longer silently drops a subtree on a failed metadata fetch

## [0.3.2](changelog/0.3.x/0.3.2.md) — 2026-07-31

Dataframe TTL now genuinely slides on query access, eia_dataframe_describe distinguishes a lookup miss from an empty canvas, and eia_dataframe_query declares the error reasons callers actually hit

## [0.3.1](changelog/0.3.x/0.3.1.md) — 2026-07-31

Cap eia_describe_route facet values with offset paging, index facet values for eia_search_routes, fix a crash on non-array upstream frequency

## [0.3.0](changelog/0.3.x/0.3.0.md) — 2026-07-31 · ⚠️ Breaking

Fix eia_query_route canvas spillover to stage the full accumulated result set, forward EIA's top-level warnings, and correct error reasons; drop the inert canvas_id parameter; adopt mcp-ts-core ^0.11.0

## [0.2.8](changelog/0.2.x/0.2.8.md) — 2026-06-20

Adopt mcp-ts-core ^0.10.9 (canvas describe/SQL-gate fixes, ctx.content collector); add check-dependency-specifiers + plugin-manifest devcheck guards; refresh dependencies

## [0.2.7](changelog/0.2.x/0.2.7.md) — 2026-06-13

Fix DataCanvas spillover for EIA's {col}-units columns; echo applied query inputs in eia_query_route and the executed SQL in eia_dataframe_query; declare system_catalog_access in the error contract

## [0.2.6](changelog/0.2.x/0.2.6.md) — 2026-06-12

Adopt @cyanheads/mcp-ts-core ^0.10.6; server-level instructions; eia_search_routes truncation fields; canvas-bridge uses the framework system-catalog gate

## [0.2.5](changelog/0.2.x/0.2.5.md) — 2026-06-04

eia_query_route: zero-row results return structured data instead of throwing; total and returned_count added to output

## [0.2.4](changelog/0.2.x/0.2.4.md) — 2026-06-02

@cyanheads/mcp-ts-core ^0.9.16 → ^0.9.21: per-request log context fix, secret-stripped error messages, fail-fast retry on non-retryable errors

## [0.2.3](changelog/0.2.x/0.2.3.md) — 2026-05-30

Enrichment adoption — search/query/dataframe tools surface query echoes, result totals, and empty-result guidance in a typed enrichment block reaching both structuredContent and content[]

## [0.2.2](changelog/0.2.x/0.2.2.md) — 2026-05-28 · 🛡️ Security

@cyanheads/mcp-ts-core ^0.9.6 → ^0.9.13: HTTP transport hardening, session-init gate, quieter error logs, GET /mcp keywords; dep refresh

## [0.2.1](changelog/0.2.x/0.2.1.md) — 2026-05-25

fix: auto-fetch route metadata on cold cache in eia_query_route

## [0.2.0](changelog/0.2.x/0.2.0.md) — 2026-05-24 · ⚠️ Breaking

Repo and package renamed from eia-mcp-server to eia-energy-mcp-server; tool names (eia_*) unchanged.

## [0.1.7](changelog/0.1.x/0.1.7.md) — 2026-05-23

Add @duckdb/node-api ^1.5.3-r.1 — enables DuckDB canvas provider for dataframe tools.

## [0.1.6](changelog/0.1.x/0.1.6.md) — 2026-05-23

Field-test bug fixes: error contracts, schema handling, and UX across eia_describe_route, eia_query_route, and eia_search_routes.

## [0.1.5](changelog/0.1.x/0.1.5.md) — 2026-05-23

Pre-launch polish: code simplification, docs/metadata sync, bunfig.toml, Dockerfile labels, server.json env var coverage.

## [0.1.4](changelog/0.1.x/0.1.4.md) — 2026-05-23

Field-test bug fixes: route tree misclassification, ZodError on value-array columns, 4xx error codes, auto-populate data[] columns, STEO filter_hint, description normalization.

## [0.1.3](changelog/0.1.x/0.1.3.md) — 2026-05-23

mcp-ts-core ^0.9.5 → ^0.9.6, LICENSE file, lint-packaging updates.

## [0.1.2](changelog/0.1.x/0.1.2.md) — 2026-05-23

mcp-ts-core ^0.9.5, error code semantics for domain validation, MCPB bundle support.

## [0.1.1](changelog/0.1.x/0.1.1.md) — 2026-05-21

Full tool surface implementation: EIA API service layer, four domain tools, three DataCanvas dataframe tools, and a complete test suite.

## [0.1.0](changelog/0.1.x/0.1.0.md) — 2026-05-21

Initial scaffold from @cyanheads/mcp-ts-core with tool-surface design for the EIA API v2.
