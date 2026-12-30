import { candidates, findings, type Candidate, type Finding, type Table } from './advice'
import { readPlan, type Plan } from './plan'

interface Runner {
  query<T>(sql: string): Promise<{ rows: T[]; fields: { name: string }[] }>
  exec(sql: string): Promise<unknown>
}
export interface Database extends Runner {
  transaction<T>(work: (tx: Runner & { rollback(): Promise<void> }) => Promise<T>): Promise<T | undefined>
}

export interface Analysis {
  sql: string
  plan: Plan
  findings: Finding[]
  candidates: Candidate[]
}

export interface Trial extends Candidate {
  plan: Plan
  used: boolean
  bytes: number
}

const clean = (sql: string) => sql.trim().replace(/;\s*$/, '')

async function explain(db: Runner, sql: string): Promise<Plan> {
  const { rows } = await db.query<{ 'QUERY PLAN': Parameters<typeof readPlan>[0][] | string }>(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${clean(sql)}`)
  const value = rows[0]['QUERY PLAN']
  return readPlan((typeof value === 'string' ? JSON.parse(value) : value)[0])
}

/** Todo se deshace al terminar: analizar un UPDATE no cambia los datos. */
async function discarding<T>(db: Database, work: (tx: Runner) => Promise<T>): Promise<T> {
  let result: { value: T } | undefined
  await db.transaction(async (tx) => {
    result = { value: await work(tx) }
    await tx.rollback()
  })
  return result!.value
}

/** Se ejecuta tres veces y se conserva la más rápida, para no culpar al plan por una caché vacía. */
async function measure(db: Runner, sql: string): Promise<Plan> {
  if (!/^\s*(select|with|values|table)\b/i.test(sql)) return explain(db, sql)
  let best = await explain(db, sql)
  for (let i = 0; i < 2 && best.time < 1500; i++) {
    const plan = await explain(db, sql)
    if (plan.time < best.time) best = plan
  }
  return best
}

export async function schema(db: Runner): Promise<Table[]> {
  const { rows } = await db.query<Table>(`
    SELECT c.relname AS name, greatest(c.reltuples, 0)::float8 AS rows,
      (SELECT json_agg(json_build_object('name', a.attname, 'type', format_type(a.atttypid, a.atttypmod)) ORDER BY a.attnum)
         FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns,
      coalesce((SELECT json_agg(json_build_object('name', i.relname, 'definition', pg_get_indexdef(x.indexrelid), 'primary', x.indisprimary) ORDER BY NOT x.indisprimary, i.relname)
         FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid WHERE x.indrelid = c.oid), '[]') AS indexes
    FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace ORDER BY c.relname`)
  return rows
}

export async function analyze(db: Database, sql: string): Promise<Analysis> {
  if (!clean(sql)) throw new Error('Escribe una consulta')
  const tables = await schema(db)
  const plan = await discarding(db, (tx) => measure(tx, sql))
  return { sql, plan, findings: findings(plan, tables), candidates: candidates(plan, tables) }
}

/** Crea el índice de verdad, repite la consulta, y deshace todo. */
export async function tryIndex(db: Database, sql: string, candidate: Candidate): Promise<Trial> {
  return discarding(db, async (tx) => {
    const name = 'prueba_explorador'
    await tx.exec(candidate.sql.replace('CREATE INDEX ON', `CREATE INDEX ${name} ON`))
    const plan = await measure(tx, sql)
    const { rows } = await tx.query<{ bytes: number }>(`SELECT pg_relation_size('${name}')::float8 AS bytes`)
    return { ...candidate, plan, used: plan.nodes.some((n) => n.raw['Index Name'] === name), bytes: rows[0].bytes }
  })
}

export async function preview(db: Database, sql: string): Promise<{ columns: string[]; rows: unknown[][] }> {
  return discarding(db, async (tx) => {
    const { rows, fields } = await tx.query<Record<string, unknown>>(clean(sql))
    return { columns: fields.map((f) => f.name), rows: rows.slice(0, 50).map((row) => fields.map((f) => row[f.name])) }
  })
}
