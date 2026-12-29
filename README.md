<div align="center">
  <h1>@cyanheads/eia-energy-mcp-server</h1>
  <p><b>Browse and query the U.S. Energy Information Administration API v2 — electricity, petroleum, natural gas, coal, forecasts, and more via MCP. STDIO or Streamable HTTP.</b>
  <div>4 core tools + 3 DataCanvas tools</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.7.0-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/eia-energy-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.6.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/@cyanheads/eia-energy-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/eia-energy-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.5.0%2B-blueviolet.svg?style=flat-square)](https://bun.sh/)

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/eia-energy-mcp-server/releases/latest/download/eia-energy-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22eia-energy-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Feia-energy-mcp-server%22%5D%2C%22env%22%3A%7B%22EIA_API_KEY%22%3A%22your-api-key%22%7D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

<div align="center">

**Public Hosted Server:** [https://eia-energy.caseyjhand.com/mcp](https://eia-energy.caseyjhand.com/mcp)

</div>

---

## Overview

US energy data from the Energy Information Administration (EIA): electricity, petroleum, natural gas, coal, and forecasts. Find datasets in plain language, query time series with facet filters, and run SQL over large results.

### Tools

| Tool | Description |
|:-----|:------------|
| `eia_browse_routes` | Lists child routes under a path in the EIA dataset taxonomy; omit `path` for the 14 top-level categories. |
| `eia_describe_route` | Returns a leaf route's facets, valid values, data columns, frequencies, and date range. |
| `eia_search_routes` | Fuzzy text search across route names, descriptions, data-column names, STEO, SEDS, and Monthly Energy Review series names and IDs, and facet values — including benchmark series such as Henry Hub, WTI, and Cushing. Resolves legacy APIv1 series IDs (`PET.RWTC.W`) to their route and filters. |
| `eia_query_route` | Fetches data from a leaf route with facet filters, date range, and column selection; optionally stages results for SQL. |
| `eia_dataframe_describe` | Lists active DataCanvas tables staged by `eia_query_route` or saved with `register_as`, with schema and provenance. |
| `eia_dataframe_query` | Runs a read-only SQL SELECT against staged DataCanvas dataframes. |
| `eia_dataframe_drop` | Drops a DataCanvas dataframe, freeing its memory. |

The three `eia_dataframe_*` tools need DataCanvas, which is on by default; `eia_dataframe_drop` additionally requires `EIA_DATAFRAME_DROP_ENABLED=true`. With `CANVAS_PROVIDER_TYPE=none`, which the Claude Desktop bundle sets, they are neither callable nor listed by MCP. Disabled definitions remain in the server manifest with their enable hints. A default deployment lists the first six tools.

## Capability reference

Browse accepts `route` as an alias for `path`; describe and query accept `path` as an alias for `route`. Supplying both spellings is rejected. Whitespace and slashes are normalized, then exactly one complete leading `v2` segment is removed: `/v2/electricity/retail-sales/` resolves to `electricity/retail-sales`, and `/v2/` browses root. Full URLs, interior `v2`, and case remain unchanged. A path naming an EIA endpoint instead of a route is refused as `route_not_found` before any request: for a `data` or `facet` segment (`petroleum/pri/spt/data`, `petroleum/pri/spt/facet/series`) the hint names the route before it (`petroleum/pri/spt`) and, for a facet path, `eia_describe_route` with `facet`; for a leading `seriesid` segment it names `eia_search_routes`, which resolves the series ID.

All four route tools distinguish retryable upstream failures: `rate_limited` for HTTP 429 or `OVER_RATE_LIMIT`, `upstream_unreachable` for transport failures, `upstream_unavailable` for HTTP service outages, `upstream_invalid_response` for unusable bodies or missing envelopes, and `upstream_timeout` when EIA does not answer in time — each attempt is cut at 45 s, and a call's attempts, backoffs, and chained requests share one 56 s deadline, inside the 60 s timeout MCP clients apply. Recovery hints reach both response surfaces. HTTP 501 remains definitive, 504 remains a timeout, and caller cancellation stays cancellation.

If EIA rejects the API key, the route tools report `api_key_rejected`. Contact the operator of a hosted server. For a local installation, check `EIA_API_KEY` at [EIA Open Data](https://www.eia.gov/opendata/) and restart with a valid key.

### `eia_browse_routes` <sub>tool</sub>

- Omit `path` for the 14 top-level categories; pass a path to browse its children.
- Describe and query leaves (`isLeaf: true`). Browse categories further. If browse or search marks a route `[unknown]` (`unresolved: true`), its metadata was unavailable. Browse that path directly to retry.
- A missing path returns `route_not_found`; EIA rate-limiting, being unreachable, or not answering in time returns retryable `rate_limited`, `upstream_unreachable`, or `upstream_timeout`.

---

### `eia_describe_route` <sub>tool</sub>

- Pass a leaf `route` for facets, data columns, frequencies, and date range. `values_limit` sets the page size per facet up to 1,000. Omit it to use `EIA_FACET_VALUE_CAP` (default 50). With an explicit limit, pass `next_offset` as `values_offset` to continue any truncated facet with the same query and limit.
- To find a value by name in a large facet (plant, entity, and mine IDs run to thousands), pass `values_query`: each facet keeps the values whose `id`, `name`, or `alias` contains it, and `values_offset` pages the matches. Both `values_query` and route search ignore differences in case, accents, curly quotes, repeated spaces, and `U.S.` versus `US`. Copy the returned IDs exactly. `values_query: "palo verde"` on `electricity/facility-fuel`'s `plantCode` returns `6008` and `57773` in one call. On the balancing-authority facets of electricity routes (`respondent`, `fromba`, `toba`, `parent`, `balancing_authority_code`), a value also matches by its ISO/RTO acronym: `ERCOT` returns `ERCO`, `SPP` returns `SWPP` and `SWPW`, and `CAISO` on `stateid` matches nothing.
- If a lookup misses in one facet, the notice names other available lists with matching values. Freeport appears in `series` on `natural-gas/move/poe2`. Omit `facet` and start at `values_offset: 0` to see the matches. A standalone ID in the text has an identical name.
- `date_range` is metadata for the default frequency; another frequency may extend outside it. Both response surfaces carry this caveat beside the unchanged start/end values.
- `value_count`, `values_truncated`, and, with `values_query`, `values_matched` describe each window. An empty `facet` or `values_query` acts like omission. A facet whose values EIA did not return is listed in `unavailable_facets`; the next call retries it.
- A data column with `units: ""` has no unit in the route metadata. The notice names the `eia_query_route` row field its unit is in when a row has one (`{col}-units`, or `units` or `unit` on routes whose only column is `value`), since the unit can differ by row; a column whose rows have no such field, like `county` or `latitude` on `electricity/operating-generator-capacity`, has no unit. The notice also names facet lists EIA publishes partial: `international`'s `productId`, `activityId`, and `unit` cover only its monthly and quarterly series.
- `facet_not_found` names the canonical route and its facet IDs. Other errors include `route_not_found`, `route_not_queryable`, and retryable `facet_unavailable`, `rate_limited`, `upstream_unreachable`, `upstream_timeout`.

---

### `eia_search_routes` <sub>tool</sub>

- Search route names, descriptions, the data columns a route publishes (`nameplate capacity` → `electricity/operating-generator-capacity`), STEO's 1,469, SEDS's 968, and the Monthly Energy Review's 984 series by name or ID (`primary energy consumption total` or `TETCBUS` → `total-energy`, `msn: TETCBUS`; `MGTCB` → `seds`, `seriesId: MGTCB`), and facet values. Before any describe, the facet values cover fuel, sector, technology, and coal-rank vocabularies, RTO balancing authorities by name, EIA code, or ISO/RTO acronym (`Electric Reliability Council of Texas`, `ERCO`, or `ERCOT` → `respondent: ERCO`), and the series keys, series names, and product names of the daily and weekly petroleum and natural-gas routes (`Henry Hub` → `natural-gas/pri/fut`, `series: RNGWHHD`); describing a route adds its own. `limit` defaults to 10; a larger value returns at most 30 and says so, even on short or empty results. Only the first 256 characters of `query` are searched, with a notice when it is cut.
- `total_matches` counts the matches for this query. When `truncated` is true, use `next_offset` as `offset` with the same query. Rankings can change as the index warms or describe adds facet values, even after `indexComplete` becomes true.
- Include `forecast`, `projection`, `projected` or `outlook` to find measures in STEO, AEO and IEO. Check the sector and unit before using a series. A wind forecast can cover commercial generators alone, and a share of generation is a percentage.
- Matches carry the same full `score` in text and structured results (0 exact, 1 no match, above 0.72 weak) and may carry a `filter_hint` for `eia_query_route`. Check `indexComplete` and `indexGaps` before trusting a short result set.
- A legacy APIv1 series ID, as EIA's website and Excel add-in write them, is resolved through EIA's `/v2/seriesid` lookup before any text search, in any case: `ELEC.PRICE.TX-RES.M` returns one result, `electricity/retail-sales` with `filter_hint` `{sectorid: "RES", stateid: "TX"}`, `frequency: "monthly"`, and `columns: ["price"]`, ready for `eia_query_route`. A hit needs no index. When EIA's own lookup reports no rows for the mapping it returns (some AEO IDs), the notice says the query will come back empty. If the lookup misses or fails, search checks for an exact indexed series key such as `RWTC` and otherwise searches the original text. A key can belong to several routes. These matches carry no inferred frequency or columns. The notice distinguishes an unrecognized ID from a failed lookup and says when to retry.
- The first search builds the index and normally takes 20–40 s (at most 45 s); later searches answer from the built index. If EIA rate-limits, cannot be reached, or does not answer in time, the call fails with retryable `rate_limited`, `upstream_unreachable`, or `upstream_timeout`.

---

### `eia_query_route` <sub>tool</sub>

- Pass a leaf `route`, with optional facet-ID `filters`, `columns`, `frequency`, `start`/`end`, and `sort`. Empty strings in filters, column lists, frequency, and date bounds are ignored. Spaces in filter values are significant. Page with `offset` and `length` (default 25; a larger value returns at most 5,000 and says so).
- Returns `length` rows per page; continue at `next_offset` (= `offset` + returned count).
- On routes with a `series` facet, the default is newest period first, then series ID ascending. A custom sort keeps its precedence and directions. Missing `period` and `series` keys follow it to break ties. Check `appliedSort` for the order used for paging and staging. If EIA cannot supply the metadata needed for sorting or rejects the longer URI, the query can proceed with just your sort. A notice warns when pages can overlap.
- For 24 hours after describe fetches a complete facet list, query can suggest IDs for unmatched filters. It checks IDs first, then whole names and aliases that identify one code, ignoring case. `Texas` and `(TX) Texas` both suggest `TX`. Suggestions use the full cache without extra requests and leave filters unchanged. A value found on any returned or staged row is never flagged.
- A complete, nonempty result starting at offset zero can also flag requested values absent from all rows. For example, a comparison can include a valid fuel that a plant did not use that year. The check skips incomplete pages and facets missing from any row.
- Use an explicit last period, such as `end: "2022-12"` for a monthly year. A year-only end can stop in January on `electricity/retail-sales` and reach December on `petroleum/pri/gnd`. The notice reports the periods visible on the page.
- For periods still open or in the future, query flags rows without a `history` marker. Counts cover the inline page in `notice` and the staged rows in `canvas_preview_note`. These values may be estimates or forecasts.
- An inverted range (`no_data`) requires zero matches and a `start` later than `end` under a first-period reading of the bounds. `weekly` and `four-week-average` compare dates at day precision. The message names both periods and qualifies that reading for coarse bounds. At `local-hourly` each bound needs its hour and UTC offset (`2024-02-01T02-06`); one without fails as `invalid_period` before any request. So does a bound EIA would not read as written: a month outside 01–12 or an hour that is not two digits at any frequency, and a day its month lacks or an hour past 23 that rolls into another period at the effective frequency — `2024-02-30` at `daily` or `monthly`, `2024-01-31T24` at `monthly`. At `weekly` and `four-week-average` only the day is checked; an hour past 23 is sent, since whether it rolls into another week depends on the route's weekly calendar. EIA reads it as the day plus ⌊hour/24⌋, and when the returned periods show that day stepped over a week-ending date (`start: "2024-02-02T24"` on Friday weeks leaves out 2024-02-02), a notice names the day EIA read, that period date, and the date-only bound to pass; with no rows, it names EIA's reading. A rollover that stays inside the period it names is sent, since EIA answers with that period (`2024-02-30` at `quarterly` is 2024-Q1).
- `total` reports the full match count; values remain strings and units appear per row as `{col}-units`, or as `units` or `unit` on routes whose only column is `value`; a route that puts no unit on its rows states it in describe's `data_columns[].units`. Errors cover invalid route, facet, column, frequency, sort, or period, inverted ranges (`no_data`), a filter list too long for EIA's ~8 KB request URI (`uri_too_long`; split the values across calls), and retryable `rate_limited`, `upstream_unreachable`, and `upstream_timeout`.
- `stage: true` stages up to `EIA_CANVAS_MAX_ROWS` (default 25000) as a `dataset` handle for SQL via `eia_dataframe_describe` and `eia_dataframe_query` (hyphens in column names become underscores). If staging fails, `dataset` is absent and the note says so. Staging that would run past the call deadline stops before the next page, stages the rows already fetched, and the note says time ran out and gives the offset to resume from.

---

### `eia_dataframe_describe` <sub>tool</sub>

- Omit `name` or pass `""` to list active staged dataframes. Pass a handle to inspect one. A miss returns `found: false` with `active_names`.
- Entries carry `source_tool`, `query_params`, `created_at`, `expires_at`, `row_count`, `truncated`/`max_rows`, and `column_schema`. For a staged EIA query, `truncated` means rows remain beyond the staged range. `max_rows` appears only when the row cap stopped staging. For SQL results, `column_schema` reports DuckDB types, including decimal precision and scale. Listing does not extend expiry.
- `staged_range` gives the first and last rows (one-based) and the upstream total. A table starting after row 1 can omit earlier matches even when `truncated` is false. Saved SQL tables retain `partial_sources` and mark `coverage_unknown` when the inputs could not be established.

---

### `eia_dataframe_query` <sub>tool</sub>

- Run one read-only SQL SELECT against staged handles. Inline rows follow `preview` (default 25; a larger value returns at most `row_limit` and says so, and `0` returns none). `row_limit` defaults to 1,000 and returns at most 10,000. Echoes (`executedSql`, `columns`) come back whole. An empty `register_as` runs the SELECT and reports that nothing was registered.
- `truncated: true` means `totalRows` is a cap, not a full count. `register_as` stages the complete result under an unused name with an exact count; the notice gives the `LIMIT/OFFSET` query, with no `ORDER BY`, that pages the rest in the order the preview showed. A result with no rows still lists its columns.
- A separate notice names each partial input and its staged range, including sources inherited through `register_as`. An exact SQL count can still cover only part of an EIA result.
- Cast EIA VARCHAR values for arithmetic. Writes, file reads, and system catalogs are rejected. `information_schema`, `pg_catalog`, and DuckDB's internal metadata views (`duckdb_tables`, `sqlite_master`, `pg_class`, `pg_tables`, and the rest of its `duckdb_`, `sqlite_`, and `pg_` views) are refused as whole words anywhere in a statement outside string literals and comments, column aliases and CTE names included, as is any `duckdb_<name>()` call; a `register_as` name spelled like one is refused too, while a longer name that only contains one (`pg_tables_2024`) works. Declared failures include `missing_table`, `invalid_sql`, `non_select_statement`, `denied_function`, `multi_statement`, `sql_read_only`, `system_catalog_access`, `register_as_clash`, and `query_out_of_memory`.
- `json_serialize_plan` is unavailable. Pass a static table name to `histogram` and `histogram_values`. Use `memory.main.t` as an identifier, or pass `'t'` or `'main.t'` as a string.

---

### `eia_dataframe_drop` <sub>tool</sub>

- Pass `name` to remove a staged dataframe; requires `EIA_DATAFRAME_DROP_ENABLED=true`.
- Returns `dropped: false` when nothing matched; a failed drop returns retryable `canvas_drop_failed` and the dataframe stays staged. Cleanup is optional: dataframes expire after 24 h unused.

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

EIA-specific:

- Covers all 14 top-level dataset categories of EIA API v2, with the route tree cached in process
- Fuzzy search (Fuse.js) over route names/descriptions, data-column names, all 1,469 STEO, 968 SEDS, and 984 Monthly Energy Review series names, and facet values — 1,753 benchmark petroleum and natural-gas series names and keys and the RTO balancing authorities (by name, code, or ISO/RTO acronym) among them, indexed at warm time
- Facet values are fetched and cached per route by `eia_describe_route` for 24 hours, after which the next describe re-fetches the route; a list EIA does not return is reported in `unavailable_facets` and retried on the next call, and a refresh EIA does not answer serves the cached values with a notice naming when they were fetched
- Routes whose metadata could not be fetched are reported through `eia_search_routes` instead of dropped
- DataCanvas (DuckDB) is on by default and staging is opt-in per call; with the canvas off the three dataframe tools are not callable
- Count inputs (`length`, `row_limit`, `preview`, `limit`, `values_limit`) lower an over-cap value to its cap with a notice; `EIA_CLAMP_LIMITS=false` advertises and enforces each cap as a schema maximum instead

Agent skill:

- `eia-energy-guide` carries the gates for answering energy questions with these tools: per-route geography codes, total rows beside their components, per-row unit columns, nulls and zeros, and forecasts mixed with history. MCP clients read it from the server as `skill://eia-energy-guide/SKILL.md`; it also ships in the npm package, the Docker image, and the `.mcpb` bundle, and plugin installs scan it from `skills/`.

Agent-friendly output:

- Provenance — `eia_query_route` echoes the canonical route, and staged dataframes record their `source_tool` and `query_params`
- Paging guidance — facet windows and row previews show how to continue when more results remain
- Typed failures — error `reason` values (e.g. `route_not_queryable`, `invalid_facet`, `missing_table`) carry a `recovery` hint

## Getting started

### Public Hosted Instance

A public instance is available at `https://eia-energy.caseyjhand.com/mcp` — no installation required. Point any MCP client at it via Streamable HTTP:

```json
{
  "mcpServers": {
    "eia-energy-mcp-server": {
      "type": "streamable-http",
      "url": "https://eia-energy.caseyjhand.com/mcp"
    }
  }
}
```

### Self-Hosted / Local

Get a free API key at [api.eia.gov](https://www.eia.gov/opendata/), then add the following to your MCP client configuration file.

```json
{
  "mcpServers": {
    "eia-energy-mcp-server": {
      "type": "stdio",
      "command": "bunx",
      "args": ["@cyanheads/eia-energy-mcp-server@latest"],
      "env": {
        "MCP_TRANSPORT_TYPE": "stdio",
        "MCP_LOG_LEVEL": "info",
        "EIA_API_KEY": "your-api-key"
      }
    }
  }
}
```

Or with npx (no Bun required):

```json
{
  "mcpServers": {
    "eia-energy-mcp-server": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@cyanheads/eia-energy-mcp-server@latest"],
      "env": {
        "MCP_TRANSPORT_TYPE": "stdio",
        "MCP_LOG_LEVEL": "info",
        "EIA_API_KEY": "your-api-key"
      }
    }
  }
}
```

Or with Docker:

```json
{
  "mcpServers": {
    "eia-energy-mcp-server": {
      "type": "stdio",
      "command": "docker",
      "args": [
        "run", "-i", "--rm",
        "-e", "MCP_TRANSPORT_TYPE=stdio",
        "-e", "EIA_API_KEY=your-api-key",
        "ghcr.io/cyanheads/eia-energy-mcp-server:latest"
      ]
    }
  }
}
```

For Streamable HTTP, set the transport and start the server:

```sh
MCP_TRANSPORT_TYPE=http MCP_HTTP_PORT=3010 EIA_API_KEY=your-key bun run start:http
# Server listens at http://localhost:3010/mcp
```

### Prerequisites

- [Bun v1.5.0](https://bun.sh/) or higher (or Node.js v24+).
- A free EIA API key from [api.eia.gov](https://www.eia.gov/opendata/). The `DEMO_KEY` hits rate limits quickly; a real key is required for sustained use.

### Installation

1. **Clone the repository:**

```sh
git clone https://github.com/cyanheads/eia-energy-mcp-server.git
```

2. **Navigate into the directory:**

```sh
cd eia-energy-mcp-server
```

3. **Install dependencies:**

```sh
bun install
```

4. **Configure environment:**

```sh
cp .env.example .env
# edit .env and set required vars (at minimum, EIA_API_KEY)
```

## Configuration

All configuration is validated at startup via Zod schemas in `src/config/server-config.ts`. Key environment variables:

| Variable | Description | Default |
|:---------|:------------|:--------|
| `EIA_API_KEY` | **Required.** Free API key from api.eia.gov — appended as `api_key` on every request. | — |
| `EIA_BASE_URL` | EIA API base URL. | `https://api.eia.gov/v2` |
| `EIA_DATASET_TTL_SECONDS` | Dataframe lifetime in seconds, at most 31,536,000 (365 days); each `eia_dataframe_query` that references a dataframe extends it. | `86400` (24 h) |
| `EIA_DATAFRAME_DROP_ENABLED` | Set to `true` to expose `eia_dataframe_drop` (no effect with `CANVAS_PROVIDER_TYPE=none`). Off by default to avoid accidental canvas cleanup. | `false` |
| `EIA_CANVAS_MAX_ROWS` | Row ceiling for `eia_query_route` staging, at most 250,000. Reaching it costs five more requests: about 8.5 s on narrow routes such as `electricity/retail-sales`, 30–46 s on wide ones such as `electricity/facility-fuel`. Staging that would run past the call deadline stops early and names the offset to resume from. | `25000` |
| `EIA_FACET_VALUE_CAP` | Default page size per facet when `eia_describe_route` omits `values_limit`, at most 1,000. | `50` |
| `EIA_CLAMP_LIMITS` | Lower an over-cap `length`, `row_limit`, `preview`, `limit`, or `values_limit` with a notice. Set `false` to advertise and enforce each cap as a schema maximum. | `true` |
| `CANVAS_PROVIDER_TYPE` | DataCanvas provider. `duckdb` enables `eia_dataframe_describe`, `eia_dataframe_query`, and `stage: true`; drop also needs `EIA_DATAFRAME_DROP_ENABLED=true`. `none` disables DataCanvas. The Claude Desktop bundle sets `none`. | `duckdb` |
| `MCP_TRANSPORT_TYPE` | Transport: `stdio` or `http`. | `stdio` |
| `MCP_HTTP_PORT` | HTTP server port. | `3010` |
| `MCP_HTTP_ENDPOINT_PATH` | HTTP endpoint path. | `/mcp` |
| `MCP_SESSION_MODE` | HTTP sessions: `stateless`, `stateful`, or `auto`. | `stateless` |
| `MCP_PUBLIC_URL` | Public origin override for TLS-terminating reverse-proxy deployments. | — |
| `MCP_AUTH_MODE` | Auth mode: `none`, `jwt`, or `oauth`. | `none` |
| `MCP_LOG_LEVEL` | Log level (RFC 5424). | `info` |
| `LOGS_DIR` | Directory for log files (Node.js only). | `<project-root>/logs` |
| `STORAGE_PROVIDER_TYPE` | Storage backend: `in-memory`, `filesystem`, `supabase`, `cloudflare-kv/r2/d1`. | `in-memory` |
| `OTEL_ENABLED` | Enable OpenTelemetry instrumentation. | `false` |
| `MCP_USAGE_REPORTING` | **Off unless set to `true`.** Opt in to a daily summary of tool-call counts, failure types, and latency, sent to the server's author. Never includes argument values, results, or error messages. Respects `DO_NOT_TRACK`. See [Usage reports](#usage-reports). | unset (off) |

See [`.env.example`](./.env.example) for the full list of optional overrides.

### Usage reports

Usage reports (telemetry) are **off by default**. Nothing is sent unless you set `MCP_USAGE_REPORTING=true`, and `DO_NOT_TRACK` is respected: any value other than `0`, `false`, `no`, or `off` keeps reports off.

When on, the server sends a summary to `https://telemetry.cyanheads.com/v1/reports` once a day and at shutdown: tool-call counts, failure types, latency, the server and runtime versions, OS, and CPU architecture. It identifies the install only by a keyed hash of a random ID and never includes argument values, results, error messages, environment values, or hostnames. Set `MCP_USAGE_REPORTING_ENDPOINT` to use your own receiver. [Full report format](https://github.com/cyanheads/mcp-ts-core/blob/main/framework-skills/api-telemetry/SKILL.md#usage-reports).

## Running the server

### Local development

- **Build and run:**

  ```sh
  # One-time build
  bun run rebuild

  # Run the built server
  bun run start:stdio
  # or
  bun run start:http
  ```

- **Run checks and tests:**

  ```sh
  bun run devcheck   # Lint, format, typecheck, security
  bun run test       # Vitest test suite
  bun run lint:mcp   # Validate MCP definitions against spec
  ```

### Docker

```sh
docker build -t eia-energy-mcp-server .
docker run --rm -e EIA_API_KEY=your-key -p 3010:3010 eia-energy-mcp-server
```

The Dockerfile defaults to HTTP transport, stateless session mode, and logs to `/var/log/eia-energy-mcp-server`. OpenTelemetry peer dependencies are installed by default — build with `--build-arg OTEL_ENABLED=false` to omit them.

## Project structure

| Directory | Purpose |
|:----------|:--------|
| `src/index.ts` | `createApp()` entry point — registers tools and inits services. |
| `src/config` | Server-specific environment variable parsing and validation with Zod. |
| `src/mcp-server/tools` | Tool definitions (`*.tool.ts`) — browse, describe, search, query, and three DataCanvas dataframe tools — plus the shared count-input cap (`count-limit.ts`). |
| `skills/` | Published agent skill (`eia-energy-guide`), served over MCP and shipped in the npm package, Docker image, and `.mcpb` bundle. |
| `src/services/eia` | EIA API v2 service — route tree cache, Fuse.js index, facet fan-out, HTTP client. |
| `src/services/canvas-bridge` | DataCanvas bridge — registers EIA query results as DuckDB dataframes, routes SQL queries. |
| `tests/` | Unit and integration tests mirroring `src/`. |
| `docs/` | Design documents (`design.md`, `idea.md`). |

## Development guide

See [`CLAUDE.md`](./CLAUDE.md) for development guidelines and architectural rules. The short version:

- Handlers throw, framework catches — no `try/catch` in tool logic
- Use `ctx.log` for request-scoped logging, `ctx.state` for tenant-scoped storage
- Always call `eia_describe_route` before `eia_query_route` — facet values require a separate API fan-out and are not embedded in route metadata
- Wrap EIA responses: validate raw → normalize to domain type → return output schema; data values are strings — never coerce silently

## Contributing

Issues are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## License

Apache-2.0 — see [LICENSE](LICENSE) for details.
