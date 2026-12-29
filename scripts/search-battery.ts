/**
 * @fileoverview Labelled query battery for `eia_search_routes`. Each on-target
 * query names the route that should surface for it; each off-target query names
 * nothing, because no route in the EIA taxonomy holds what it asks for.
 *
 * The battery exists because the search mechanism's two failure modes pull
 * against each other: a candidate gate loose enough to reach the route behind a
 * multi-term question also lets an unrelated query find a coincidental word
 * match, and the second failure is worse than the first — a caller can recover
 * from ten flagged wrong answers and cannot recover from one confident one.
 * Measuring both halves at once is the only way to tell a real improvement from
 * a trade. `scripts/eval-search.ts` runs it and reports the separation gap.
 *
 * A query is on-target when a route genuinely carries the data it asks for,
 * verified against the live taxonomy — not when it merely sounds plausible. An
 * expectation names a route and optionally the exact filter it must carry.
 *
 * @module scripts/search-battery
 */

/** A query paired with what the corpus should — or should not — answer with. */
export interface BatteryQuery {
  /** null requires the route itself. Omit to accept any hit on the route. */
  filter?: Record<string, string> | null;
  /** A related measure in first place still gives a wrong answer. */
  first?: true;
  /** Why this query is in the battery. */
  note: string;
  query: string;
  /** Route path a result must carry to count as a hit. Absent on off-target queries. */
  route?: string;
}

/**
 * Queries a route genuinely answers. The first two are the cases issue #37
 * measured directly; the middle group is multi-term questions against routes
 * that expose the matching facets; the last group is the single-concept
 * behavior #36 and the tool's own description promise, plus the named STEO and
 * SEDS series, which a candidate-gate change must leave standing. Then come the
 * four benchmarks the warm-time `series`, `product`, and `respondent` targets
 * index, and a route named by the title words those targets' entries repeat
 * (#78). Other queries reach their route only through what the route-tree text
 * leaves out: three measures named by a data column's alias (#97), a Monthly
 * Energy Review series by name and by ID (#103), two balancing authorities by
 * the ISO/RTO acronym no EIA text carries (#102), and a STEO and a SEDS series
 * by ID (#107).
 */
export const ON_TARGET: readonly BatteryQuery[] = [
  {
    query: 'electricity price residential',
    route: 'electricity/retail-sales',
    note: 'Primary repro — commodity + metric + sector against the route holding residential prices.',
  },
  {
    query: 'electricity generation by fuel type',
    route: 'electricity/electric-power-operational-data',
    note: 'On-target but scored 0.9718 and mislabelled weak by the phrase-only gate.',
  },
  {
    query: 'coal generation industrial sector',
    route: 'coal/consumption-and-quality',
    note: 'Multi-term commodity + sector against the route holding coal use by consuming sector.',
  },
  {
    query: 'natural gas emissions commercial sector',
    route: 'co2-emissions/co2-emissions-aggregates',
    note: 'EIA still serves this deprecated route with separate fuel and sector filters. The equivalent SEDS series (NNCCE) is a different search target.',
  },
  {
    query: 'solar capacity by state',
    route: 'electricity/operating-generator-capacity',
    note: 'Reads like nonsense against the route titles but the generator-capacity route answers it.',
  },
  {
    query: 'gasoline retail prices',
    route: 'petroleum/pri/gnd',
    note: 'Reordered fuel and measure on a weekly route.',
  },
  {
    query: 'electricity retail sales by state',
    route: 'electricity/retail-sales',
    note: "The tool description's own example, and the route-entry half of the calibration.",
  },
  {
    query: 'retail sales',
    route: 'electricity/retail-sales',
    note: 'The route path spelled in words (#73) — the route name carries neither word, and STEO "Retail Sales of Electricity" series read like the query.',
  },
  {
    query: 'natural gas imports',
    route: 'natural-gas/move',
    note: "The tool description's own example — two terms, one of them generic.",
  },
  {
    query: 'wind',
    route: 'electricity/electric-power-operational-data',
    note: 'Single-concept facet value from #36 — resolves through a filter_hint, must not regress.',
  },
  {
    query: 'anthracite coal',
    route: 'coal/shipments/mine-aggregates',
    note: 'Single-concept coal rank from the tool description — must not regress.',
  },
  {
    query: 'crude oil production forecast',
    route: 'steo',
    note: 'A STEO series name — the entry class that crowds out everything else on short queries.',
  },
  ...(
    [
      ['gasoline price forecast', 'MGWHUUS'],
      ['electricity price projection', 'ELWHU_NW'],
      ['solar generation projection', 'SOEPTOT'],
      ['projected solar generation', 'SOEPTOT'],
      ['solar generation outlook', 'SOEPTOT'],
      ['solar generation forecast Texas', 'SOEPGEN_TX'],
      ['wind generation forecast', 'WNCMGEN_US'],
      ['forecast crude oil prices', 'RAIMUUS'],
      ['forecast natural gas prices', 'NGHHMCF'],
      ['projected natural gas prices', 'NGHHMCF'],
      ['forecast wind generation TWh', 'WNCMGEN_US'],
      ['wind generation share forecast', 'WNEPSHR_US'],
      ['solar electricity generation forecast', 'SOEPTOT'],
      ['nuclear electricity generation forecast', 'NUEPTOT'],
      ['projected coal prices', 'CLEUDUS'],
    ] as const
  ).map(([query, seriesId]) => ({
    query,
    route: 'steo',
    filter: { seriesId },
    first: true as const,
    note: 'Check the leading forecast series, including the measure and any region.',
  })),
  ...['electricity demand forecast', 'day-ahead demand forecast'].map((query) => ({
    query,
    route: 'electricity/rto/daily-region-data',
    first: true as const,
    filter: null,
    note: 'RTO routes publish demand forecasts directly.',
  })),
  {
    query: 'motor gasoline total consumption',
    route: 'seds',
    note: 'A SEDS series name (MGTCB) — reachable only through the named-series pass (#57).',
  },
  {
    query: 'electricity total end-use expenditures',
    route: 'seds',
    note: 'A SEDS series name (ESTXV) that matched nothing before SEDS series were indexed (#57).',
  },
  {
    query: 'recoverable reserves',
    route: 'coal/reserves-capacity',
    note: "Verbatim phrase from the route's own description, buried deep enough in it to score badly.",
  },
  {
    query: 'Henry Hub',
    route: 'natural-gas/pri/fut',
    note: 'A benchmark series name (RNGWHHD), indexed before any describe only by the warm-time series targets (#78); STEO forecasts of the same price compete for it.',
  },
  {
    query: 'WTI crude spot price',
    route: 'petroleum/pri/spt',
    note: 'A benchmark product (EPCWTI) on the daily spot-price route (#78); STEO Brent ranked first without it.',
  },
  {
    query: 'Cushing',
    route: 'petroleum/pri/spt',
    note: 'A place named only in series names (RWTC, "Cushing, OK WTI Spot Price FOB") — one term, so the phrase path alone scores it (#78).',
  },
  {
    query: 'Electric Reliability Council of Texas',
    route: 'electricity/rto/region-data',
    note: 'An RTO respondent (ERCO) named in full (#78). Every RTO leaf carries the same entry at the same score, and tied results order by route path, so the expected route ranks fourth of four tied hits.',
  },
  {
    query: 'weekly crude oil stocks',
    route: 'petroleum/stoc/wstk',
    note: 'A route named by its title words ("Weekly Stocks"). Every series and product of a weekly route repeats its title, so `weekly` reads as common unless that inherited text counts once per route (#78).',
  },
  {
    query: 'nameplate capacity',
    route: 'electricity/operating-generator-capacity',
    note: 'A measure named only by a data column\'s alias ("Nameplate Capacity"); the route\'s name and description never say it (#97).',
  },
  {
    query: 'gross generation',
    route: 'electricity/facility-fuel',
    note: 'A data-column alias ("Gross Generation") that a SEDS capacity-factor series out-read before aliases were indexed (#97).',
  },
  {
    query: 'number of ultimate customers',
    route: 'electricity/retail-sales',
    note: 'A data-column alias ("Number of Ultimate Customers"); STEO customer-count series read like it too (#97).',
  },
  {
    query: 'primary energy consumption total',
    route: 'total-energy',
    note: 'A Monthly Energy Review series name (TETCBUS), reachable only through the total-energy msn pass; SEDS annual state series compete for it (#103).',
  },
  {
    query: 'total primary energy consumption monthly',
    route: 'total-energy',
    note: 'The national monthly question SEDS TENEB answered before MER series were indexed (#103).',
  },
  {
    query: 'TETCBUS',
    route: 'total-energy',
    note: 'An MER series ID, which no entry text puts within reach of the phrase path (#103).',
  },
  {
    query: 'ERCOT',
    route: 'electricity/rto/region-data',
    note: 'An ISO acronym (respondent ERCO) that no EIA text carries; "PJM Interconnection" answered it before balancing-authority values carried their acronyms (#102). The four RTO leaves tie, so the expected route ranks fourth.',
  },
  {
    query: 'SPP',
    route: 'electricity/rto/region-data',
    note: 'An RTO acronym naming two balancing authorities (SWPP, SWPW); a retail-sales sector value answered it before (#102). SWPP leads on all four RTO leaves, then SWPW, so the expected route ranks fourth.',
  },
  {
    query: 'PATCPUSX',
    route: 'steo',
    note: 'A STEO series ID ("Total Petroleum and Other Liquids Product Supplied"); MER PATCPUS answered it before STEO entries carried their IDs in terms (#107).',
  },
  {
    query: 'MGTCB',
    route: 'seds',
    note: 'A five-character SEDS series ID ("Motor gasoline total consumption"); MER MGTCBUS answered it before SEDS entries carried their IDs in terms (#107). Short IDs are where an ID term could fuzzy-match an unrelated query, which the off-target battery measures.',
  },
  ...['gasoline retail price', 'diesel retail price', 'retail gasoline prices weekly'].map(
    (query) => ({
      query,
      route: 'petroleum/pri/gnd',
      filter: null,
      note: 'The weekly route itself, ahead of most regional series.',
    }),
  ),
  {
    query: 'Midwest diesel retail price',
    route: 'petroleum/pri/gnd',
    filter: { series: 'EMD_EPD2D_PTE_R20_DPG' },
    note: 'Specific region and fuel.',
  },
  ...['LNG exports by point of exit', 'natural gas exports by point of exit'].map((query) => ({
    query,
    route: 'natural-gas/move/poe2',
    filter: null,
    note: 'Exit and exports distinguish this from imports.',
  })),
  ...['U.S. crude oil production', 'US crude oil production', 'crude oil production U.S.'].map(
    (query) => ({
      query,
      route: 'steo',
      filter: { seriesId: 'COPRPUS' },
      note: 'Country abbreviation and term order.',
    }),
  ),
  ...(
    [
      ['RWTC', 'petroleum/pri/spt'],
      ['RNGWHHD', 'natural-gas/pri/fut'],
      ['EMM_EPMR_PTE_NUS_DPG', 'petroleum/pri/gnd'],
      ['W_EPC0_SAX_YCUOK_MBBL', 'petroleum/sum/sndw'],
      ['W_EPC0_SAX_YCUOK_MBBL', 'petroleum/stoc/wstk'],
    ] as const
  ).map(([query, route]) => ({
    query,
    route,
    filter: { series: query },
    note: `Bare series key on ${route}`,
  })),
];

/**
 * Queries no route answers. Longer ones are where the phrase gate is already
 * safe — nothing in the corpus reads like them, so they return nothing at all
 * and score 1.0000. The short ones at the end are where the weak-match label
 * actually earns its keep, and where a loosened candidate gate does its damage:
 * two or three words are enough for one coincidental term match to look like an
 * answer. A battery of long nonsense alone would flatter any mechanism.
 */
export const OFF_TARGET: readonly BatteryQuery[] = [
  { query: 'weather forecast', note: 'Forecast wording alone carries no energy measure.' },
  { query: 'ticket prices forecast', note: 'Outlook context cannot supply a missing subject.' },
  {
    query: 'airline ticket prices',
    note: 'Near-miss — "prices" is everywhere in the corpus, the subject is not in it at all.',
  },
  {
    query: 'employee stock options vesting',
    note: 'Near-miss — "employment" and "stocks" are both EIA vocabulary in another sense.',
  },
  {
    query: 'how many cats live in seattle',
    note: 'Nonsense carried almost entirely by connector words.',
  },
  {
    query: 'solar eclipse viewing times',
    note: 'Near-miss — "solar" is an indexed facet value, the question is not about energy.',
  },
  {
    query: 'oil painting restoration techniques',
    note: 'Near-miss — "oil" leads half the petroleum taxonomy.',
  },
  {
    query: 'quarterly earnings per share guidance',
    note: 'Finance vocabulary that overlaps EIA reporting periods without naming any data.',
  },
  {
    query: 'hotel occupancy rates by city',
    note: 'Shares the "X rates by geography" shape of many real routes with none of the subject.',
  },
  {
    query: 'favorite pizza toppings ranked',
    note: 'Nonsense with no corpus vocabulary at all — the floor case.',
  },
  {
    query: 'cat food',
    note: 'Two short terms whose one-edit neighbourhoods both reach the corpus (`cat` near `capability`, `food` near `Wood`) — the verbatim rule for short terms exists for this.',
  },
  {
    query: 'freight rail',
    note: 'Two terms both present in the corpus, on entries that answer neither.',
  },
  {
    query: 'stock options',
    note: 'Two finance terms with EIA homographs ("stocks" as inventory).',
  },
  {
    query: 'movie tickets',
    note: 'Two terms, neither in the corpus, both short enough to fuzzy-match fragments.',
  },
  {
    query: 'ticket prices',
    note: 'One absent term beside one of the most common words in the corpus.',
  },
];
