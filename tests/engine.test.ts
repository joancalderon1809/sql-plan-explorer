import { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, test } from 'vitest'
import { readFilter } from '../src/core/advice'
import { analyze, preview, schema, tryIndex, type Database } from '../src/core/engine'
import { readPlan } from '../src/core/plan'
import { EXAMPLES, SAMPLE } from '../src/core/sample'

let db: Database
const example = (name: string) => EXAMPLES.find((e) => e.name === name)!.sql

beforeAll(async () => {
  db = new PGlite() as unknown as Database
  await db.exec(SAMPLE)
})

describe('lectura de filtros', () => {
  const columns = ['correo', 'cliente_id', 'fecha', 'estado', 'id']
  test.each([
    [`(correo = 'a@b.pe'::text)`, { equal: ['correo'], range: [], wrapped: [] }],
    [`((correo)::text = 'x'::text)`, { equal: ['correo'], range: [], wrapped: [] }],
    [`((fecha >= '2026-03-01'::timestamp) AND (estado = 'fecha = id'::text))`, { equal: ['estado'], range: ['fecha'], wrapped: [] }],
    [`(to_char(fecha, 'YYYY-MM'::text) = '2025-08'::text)`, { equal: [], range: [], wrapped: ['fecha'] }],
    [`(lower(correo) = 'a'::text)`, { equal: [], range: [], wrapped: ['correo'] }],
    [`(cliente_id = 5)`, { equal: ['cliente_id'], range: [], wrapped: [] }],
  ])('%s', (filter, expected) => expect(readFilter(filter, columns)).toEqual(expected))
})

test('el tiempo propio descuenta a los hijos y cuenta las repeticiones', () => {
  const leaf = { 'Node Type': 'Index Scan', 'Startup Cost': 0, 'Total Cost': 1, 'Plan Rows': 1, 'Actual Total Time': 0.2, 'Actual Rows': 2, 'Actual Loops': 100 }
  const outer = { ...leaf, 'Actual Total Time': 3, 'Actual Rows': 100, 'Actual Loops': 1 }
  const plan = readPlan({ Plan: { ...leaf, 'Node Type': 'Nested Loop', 'Actual Total Time': 30, 'Actual Rows': 200, 'Actual Loops': 1, Plans: [outer, leaf] }, 'Execution Time': 31 })
  expect(plan.nodes.map((n) => Math.round(n.self))).toEqual([7, 3, 20])
  expect(plan.nodes[2].rows).toBe(200)
})

describe('análisis con PostgreSQL', () => {
  test('detecta que lee toda la tabla y el índice probado lo resuelve', async () => {
    const analysis = await analyze(db, example('Buscar por correo'))
    expect(analysis.findings[0].title).toContain('para usar 1')
    expect(analysis.candidates.map((c) => c.sql)).toEqual(['CREATE INDEX ON clientes (correo)'])
    const trial = await tryIndex(db, analysis.sql, analysis.candidates[0])
    expect(trial.used).toBe(true)
    expect(trial.plan.cost).toBeLessThan(analysis.plan.cost / 5)
  })
  test('pone primero la igualdad y después el orden', async () => {
    const { candidates } = await analyze(db, example('Últimos pedidos de un cliente'))
    expect(candidates.map((c) => c.columns)).toContainEqual(['cliente_id', 'fecha'])
  })
  test('propone índices para las claves de unión', async () => {
    const { candidates, findings } = await analyze(db, example('Qué compró un cliente'))
    expect(findings.some((f) => f.title.startsWith('Lee 150,000 filas de “detalle” para unir'))).toBe(true)
    expect(candidates.map((c) => `${c.table}.${c.columns[0]}`)).toEqual(expect.arrayContaining(['pedidos.cliente_id', 'detalle.pedido_id']))
  })
  test('avisa cuando la columna está dentro de una función', async () => {
    const analysis = await analyze(db, example('Ventas de un mes, mal escrita'))
    expect(analysis.findings[0].title).toContain('dentro de una función')
    expect(analysis.candidates).toEqual([])
  })
  test('un índice que no sirve se reporta como no usado', async () => {
    const trial = await tryIndex(db, 'SELECT count(*) FROM pedidos', { table: 'pedidos', columns: ['total'], sql: 'CREATE INDEX ON pedidos (total)' })
    expect(typeof trial.used).toBe('boolean')
    const other = await tryIndex(db, example('Buscar por correo'), { table: 'pedidos', columns: ['total'], sql: 'CREATE INDEX ON pedidos (total)' })
    expect(other.used).toBe(false)
  })
  test('probar un índice no deja rastro', async () => {
    const before = await schema(db)
    const { sql, candidates } = await analyze(db, example('Buscar por correo'))
    await tryIndex(db, sql, candidates[0])
    expect(await schema(db)).toEqual(before)
  })
  test('analizar un cambio no modifica los datos', async () => {
    await analyze(db, 'DELETE FROM detalle')
    const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM detalle')
    expect(rows[0].n).toBe(150000)
  })
  test('rechaza dos sentencias juntas', async () => {
    await expect(analyze(db, 'SELECT 1; DROP TABLE detalle')).rejects.toThrow()
    expect((await schema(db)).map((t) => t.name)).toContain('detalle')
  })
  test('después de un error se puede seguir usando', async () => {
    await expect(analyze(db, 'SELECT * FROM no_existe')).rejects.toThrow(/no_existe/)
    await expect(analyze(db, '  ;')).rejects.toThrow('Escribe una consulta')
    expect((await analyze(db, 'SELECT 1')).plan.root.rows).toBe(1)
  })
  test('todos los ejemplos funcionan', async () => {
    for (const { sql } of EXAMPLES) {
      const { plan } = await analyze(db, sql)
      expect(plan.nodes.reduce((s, n) => s + n.self, 0)).toBeLessThanOrEqual(plan.time * 1.05)
      expect((await preview(db, sql)).rows.length).toBeGreaterThan(0)
    }
  })
})
