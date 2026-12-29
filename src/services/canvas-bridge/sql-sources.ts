/**
 * @fileoverview Resolve the route and saved tables a successful canvas SELECT depends on.
 * @module services/canvas-bridge/sql-sources
 */
import { z } from '@cyanheads/mcp-ts-core';
import type { DuckDBConnection } from '@duckdb/node-api';

/**
 * The canvas does not expose its parse tree. DuckDB getTableNames misses JOIN
 * USING and histogram sources, and an optimized plan drops e.g. WHERE FALSE.
 * Share one empty parser across tenants. No caller SQL executes here.
 */
let parser: Promise<DuckDBConnection> | undefined;

async function openParser() {
  const { DuckDBInstance } = await import('@duckdb/node-api');
  const db = await DuckDBInstance.create(':memory:', {
    threads: '1',
    memory_limit: '64MB',
    enable_external_access: 'false',
    autoload_known_extensions: 'false',
    autoinstall_known_extensions: 'false',
  });
  try {
    return await db.connect();
  } catch (error) {
    db.closeSync();
    throw error;
  }
}

/** Release the shared native handle when the server stops. */
export async function closeSqlParser(): Promise<void> {
  const connection = await parser;
  parser = undefined;
  if (connection) {
    connection.closeSync();
    connection.instance.closeSync();
  }
}

const nodeSchema = z.looseObject({ type: z.string() });
const tableSchema = z.object({
  qualified_name: z.object({ path: z.array(z.string()).min(1) }),
});
const treeSchema = z.object({
  error: z.literal(false),
  statements: z.tuple([z.object({ node: nodeSchema })]),
});
const ctesSchema = z.object({
  map: z
    .array(z.object({ key: z.string(), value: z.object({ query_node: nodeSchema }) }))
    .optional(),
});
const callSchema = z.object({
  function_name: z.string(),
  arguments: z
    .array(
      z.object({
        name: z.string().optional(),
        expression: z.object({
          literal: z.object({ text: z.string().optional() }).optional(),
          column_names: z.array(z.string()).optional(),
        }),
      }),
    )
    .optional(),
});

interface Scope {
  definitions: Map<string, { node: z.infer<typeof nodeSchema>; index: number; used: boolean }>;
  parent: Scope | undefined;
  visible: number;
}

/** Read only accepted SQL, including the literal SELECTs in query() calls. */
export async function sqlSources(sql: string, signal: AbortSignal): Promise<Set<string>> {
  parser ??= openParser().catch((error: unknown) => {
    parser = undefined;
    throw error;
  });
  const connection = await parser;
  const names = new Set<string>();
  const statements: { sql: string; scope?: Scope | undefined }[] = [{ sql }];

  function reference(name: string, scope: Scope | undefined) {
    const key = name.toLowerCase();
    for (let env = scope; env; env = env.parent) {
      const cte = env.definitions.get(key);
      if (!cte || cte.index >= env.visible) continue;
      if (cte.used) return;
      cte.used = true;
      // Each definition sees only earlier siblings, plus itself for recursion.
      visit(cte.node, {
        ...env,
        visible: cte.index + Number(cte.node.type === 'RECURSIVE_CTE_NODE'),
      });
      return;
    }
    names.add(name);
  }

  function visit(value: unknown, outer: Scope | undefined): void {
    if (!value || typeof value !== 'object') return;
    let scope = outer;
    if ('cte_map' in value) {
      const definitions = ctesSchema.parse(value.cte_map).map;
      if (definitions) {
        scope = { parent: outer, definitions: new Map(), visible: definitions.length };
        for (const [index, entry] of definitions.entries()) {
          scope.definitions.set(entry.key.toLowerCase(), {
            index,
            node: entry.value.query_node,
            used: false,
          });
        }
      }
    }
    if ('type' in value && value.type === 'BASE_TABLE') {
      const path = tableSchema.parse(value).qualified_name.path;
      reference(z.string().parse(path.at(-1)), path.length === 1 ? scope : undefined);
    }
    if ('type' in value && value.type === 'TABLE_FUNCTION' && 'function' in value) {
      const call = callSchema.parse(value.function);
      const fn = call.function_name.toLowerCase();
      const args = call.arguments ?? [];
      if (fn === 'query') {
        statements.push({ sql: z.string().parse(args[0]?.expression.literal?.text), scope });
      } else if (fn === 'histogram' || fn === 'histogram_values') {
        const source = (
          args.find((a) => a.name?.toLowerCase() === 'source') ?? args.find((a) => !a.name)
        )?.expression;
        // The gate admits only static sources. The macro drops the main qualifier
        // before resolving the name, so even main.t can refer to a CTE here.
        const name =
          source?.column_names?.at(-1) ??
          source?.literal?.text?.split('.').at(-1)?.replaceAll('"', '');
        reference(z.string().parse(name), scope);
      }
    }
    for (const [key, child] of Object.entries(value)) {
      if (key !== 'cte_map') visit(child, scope);
    }
  }

  for (const statement of statements) {
    signal.throwIfAborted();
    const reader = await connection.runAndReadAll(
      'SELECT json_serialize_sql($1::VARCHAR, skip_empty := true, skip_null := true, skip_default := true)',
      [statement.sql],
    );
    signal.throwIfAborted();
    const tree = treeSchema.parse(JSON.parse(z.string().parse(reader.getRows()[0]?.[0])));
    visit(tree.statements[0].node, statement.scope);
  }
  return names;
}
