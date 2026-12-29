/**
 * @fileoverview EIA API v2 domain types — raw API shapes and normalized domain
 * objects used across the service layer and tool definitions.
 * @module services/eia/types
 */

/** A child returned by browse. A failed metadata fetch leaves its type unknown. */
export interface RouteEntry {
  description: string;
  id: string;
  /** True when this route is a leaf (queryable data endpoint). */
  isLeaf: boolean;
  name: string;
  route: string;
  unresolved?: true;
}

/** Full route tree node as returned by the EIA v2 API browse endpoint. */
export interface RawRouteNode {
  /**
   * Present on leaf nodes. Two shapes exist in the wild:
   *   Standard: `{ colId: { alias?, units? }, ... }` — either key can be
   *     absent, and some routes spell the unit key `unit`
   *   Value-array: `{ value: [] }` — time-series routes with a single unnamed column
   */
  data?: Record<string, { alias?: string; unit?: string; units?: string } | unknown[]>;
  defaultDateFormat?: string;
  defaultFrequency?: string;
  description?: string;
  endPeriod?: string;
  /** Present on leaf nodes */
  facets?: RawFacetMeta[];
  /**
   * Present on leaf nodes. Two shapes exist in the wild, mirroring `data`:
   *   Standard: `[{ id, description, query, format }, ...]`
   *   Object-map: `{ monthly: { id: 'monthly', ... }, ... }` — keyed by frequency id
   * Normalized to an array at the service boundary before it reaches
   * `RouteMetadata.frequencies`.
   */
  frequency?: RawFrequency[] | Record<string, RawFrequency>;
  id: string;
  /**
   * Set when the node's own metadata fetch failed during the warm. The node is
   * the stub its parent advertised — its children and leaf status are unknown,
   * so it is neither a leaf nor a category until it is re-fetched.
   */
  incomplete?: boolean;
  name: string;
  routes?: RawRouteNode[];
  startPeriod?: string;
}

export interface RawFrequency {
  description: string;
  format: string;
  id: string;
  query: string;
}

/** Facet metadata from the route metadata endpoint (no values). */
export interface RawFacetMeta {
  description: string;
  id: string;
}

/**
 * Individual facet value from /v2/{route}/facet/{facetId}, modelled as EIA
 * actually answers rather than as the normalized `Facet` value it becomes.
 * `id` arrives null on some values (`international`'s `dataFlagId`,
 * `electricity/operating-generator-capacity`'s `balancing_authority_code`), and
 * `name` is either null or absent on others — every value of
 * `electricity/state-electricity-profiles/meters`'s `technology` facet omits it
 * and carries the label in `alias` instead.
 */
export interface RawFacetValue {
  alias?: string;
  id: string | null;
  name?: string | null;
}

/** Response from /v2/{route}/facet/{facetId}. */
export interface RawFacetResponse {
  facets: RawFacetValue[];
  totalFacets: number;
}

/** Normalized facet with all values populated. */
export interface Facet {
  /**
   * True only when the upstream total proves every filterable value is cached
   * and the list is not one EIA publishes partial (`PARTIAL_FACET_LISTS`).
   */
  complete?: boolean;
  description: string;
  /**
   * When describe fetched this value list (epoch ms). Absent on a list never
   * fetched — one named in `RouteMetadata.unfetchedFacets`. A list whose
   * refresh failed keeps the values and the `fetchedAt` of its last fetch.
   */
  fetchedAt?: number;
  id: string;
  values: Array<{ id: string; name: string; alias?: string }>;
}

/** Normalized data column. */
export interface DataColumn {
  alias: string;
  id: string;
  /**
   * Set on the `value` column built from `{ value: [] }` metadata, which names
   * no column. Its rows carry the unit in a route-level `units` or `unit`
   * field rather than `value-units`; a column the metadata names, `value`
   * included, carries any per-row unit in `{id}-units`.
   */
  synthesized?: true;
  /** Empty when the metadata names no unit for the column. */
  units: string;
}

/** Full normalized route metadata (leaf only). */
export interface RouteMetadata {
  dataColumns: DataColumn[];
  dateRange: { start: string; end: string };
  defaultDateFormat: string;
  defaultFrequency: string;
  description: string;
  /**
   * Every facet the route metadata lists, in EIA's order. An entry named in
   * `unfetchedFacets` carries no values — its list is not in hand, which is not
   * the same as an empty facet.
   */
  facets: Facet[];
  /**
   * When `GET /v2/{route}` answered (epoch ms). The cached entry expires
   * `ROUTE_METADATA_TTL_MS` after it; the next describe then refreshes the
   * route metadata and every facet list.
   */
  fetchedAt: number;
  frequencies: RawFrequency[];
  route: string;
  /**
   * Set only on what `describe()` returns, never on the cached entry: what this
   * describe served as last fetched because EIA did not answer its refresh.
   * `route` is true when the route metadata's refresh failed, so the whole
   * entry is served as it stood (its metadata fetched at `fetchedAt`); `facets`
   * names each value list served from an earlier fetch than the entry's
   * metadata, with when that list was fetched.
   */
  stale?: { route: boolean; facets: Array<{ id: string; fetchedAt: number }> };
  /**
   * IDs of facets whose value lists are not in hand: every facet on an entry a
   * query wrote from the route metadata alone, or the lists a describe could
   * not fetch past their retries. The next describe of the route re-fetches
   * them. Absent when every facet's values were fetched.
   */
  unfetchedFacets?: string[];
}

/** A data row from /v2/{route}/data/. All values are strings per EIA API. */
export type DataRow = Record<string, string | null>;

/**
 * A single EIA advisory. Returned at the TOP LEVEL of the data payload (sibling
 * to `response`), not inside it — `response.warnings` is always null.
 */
export interface EiaWarning {
  description: string;
  warning: string;
}

/**
 * Rows accumulated across offset pages for canvas registration, kept separate
 * from the inline preview so the response payload stays bounded by the caller's
 * `length` while the canvas receives the wider set.
 */
export interface AccumulatedRows {
  /** The cumulative row ceiling that applied (EIA_CANVAS_MAX_ROWS). */
  cap: number;
  /** True when `cap` stopped accumulation short of `total`. */
  capped: boolean;
  rows: DataRow[];
  /**
   * Present when the call's deadline ended accumulation: the next page could
   * not have landed in the time left, or it stalled past the deadline.
   */
  timedOut?: true;
  /** A later page's offset or length pushed the request past EIA's URI limit. */
  uriTooLong?: true;
}

/** Response from /v2/{route}/data/. */
export interface DataResponse {
  /**
   * Present only when accumulation was requested and more rows existed past the
   * inline preview. `rows` starts with the preview rows and extends forward.
   */
  accumulated?: AccumulatedRows;
  /**
   * The caller's column projection as sent in `data[]`, after `period` and the
   * route's facet IDs were dropped from it. Absent when no data column was
   * named, in which case every data column was requested.
   */
  appliedColumns?: string[];
  /** Sort keys sent on every page, including any period and series tiebreakers. */
  appliedSort?: Array<{ column: string; direction: 'asc' | 'desc' }>;
  data: DataRow[];
  dateFormat: string;
  frequency: string;
  /** Query ordering, paging and filter diagnostics. */
  notices?: string[];
  /**
   * The route the query resolved to, in canonical spelling — no leading,
   * trailing, or repeated slashes. Mirrors `RouteMetadata.route` so a tool can
   * echo the path the caller can reuse verbatim rather than the one they typed.
   */
  route: string;
  total: number;
  warnings: EiaWarning[] | undefined;
}

/** Entry in the Fuse.js search index. */
export interface SearchIndexEntry {
  category: string | undefined;
  description: string;
  /**
   * Pre-built filter hint for routes that require a specific facet value to
   * query. Present on named-series entries — STEO and SEDS `{ seriesId }`, MER
   * `{ msn }` — and facet-value entries (`{ <facetId>: <valueId> }`) so callers
   * can pass it straight to eia_query_route without parsing the description
   * string.
   */
  filter_hint?: Record<string, string>;
  isLeaf: boolean;
  name: string;
  route: string;
  /**
   * Short strings the entry is also searched by — the data-column aliases of a
   * leaf's route entry ("Nameplate Capacity"), a named series' ID (STEO and
   * SEDS `seriesId`, MER `msn`), a `series` facet key, and a balancing-authority value's code and
   * ISO/RTO acronyms (`ERCO`, `ERCOT`). Fuse scores each string on its own, so
   * a match is not buried by the position penalty that a code or alias
   * appended to `description` takes, and it is the entry's own match, never
   * text inherited from its route. Absent when there is nothing to add.
   * Search-only: `eia_search_routes` never returns it.
   */
  terms?: string[];
}

/**
 * One `eia_search_routes` result: an index entry, or the resolution of a legacy
 * APIv1 series ID, which also carries the frequency and data columns EIA maps
 * that ID to.
 */
export interface SearchResultEntry extends SearchIndexEntry {
  columns?: string[];
  frequency?: string;
}
