import type { Plan, PlanNode } from './plan'

export interface Table {
  name: string
  rows: number
  columns: { name: string; type: string }[]
  indexes: { name: string; definition: string; primary: boolean }[]
}

export interface Finding {
  node: number
  title: string
  detail: string
}

export interface Candidate {
  table: string
  columns: string[]
  sql: string
}

const quoted = (name: string) => (/^[a-z_][a-z0-9_$]*$/.test(name) ? name : `"${name.replaceAll('"', '""')}"`)
const number = new Intl.NumberFormat('es-PE')

/** Quita los textos entre comillas simples: su contenido puede parecer una columna. */
const withoutLiterals = (expression: string) => expression.replace(/'(?:[^']|'')*'/g, "''")

export interface Predicates {
  equal: string[]
  range: string[]
  /** Columnas dentro de una función: un índice normal no sirve para ellas. */
  wrapped: string[]
}

/** Separa las columnas de un filtro según cómo se comparan. */
export function readFilter(expression: string, columns: string[]): Predicates {
  const text = withoutLiterals(expression)
  const result: Predicates = { equal: [], range: [], wrapped: [] }
  const add = (list: string[], name: string) => void (list.includes(name) || list.push(name))
  for (const column of columns) {
    const name = quoted(column).replace(/[$"]/g, (c) => `\\${c}`)
    // PostgreSQL escribe la columna como  col,  (col)::text  o  alias.col
    const reference = `(?<![\\w".])(?:[a-z_]\\w*\\.)?${name}(?![\\w"(])`
    if (!new RegExp(reference).test(text)) continue
    const cast = `\\(*${reference}\\)*(?:::[a-z ]+(?:\\(\\d+\\))?\\)*)*`
    if (new RegExp(`(?:[a-z_]\\w*)\\(${cast}[,)]|EXTRACT\\([^)]*FROM ${cast}`).test(text)) add(result.wrapped, column)
    else if (new RegExp(`${cast} = `).test(text)) add(result.equal, column)
    else if (new RegExp(`${cast} (?:<=?|>=?) `).test(text)) add(result.range, column)
  }
  return result
}

const nodesUnder = (node: PlanNode): PlanNode[] => [node, ...node.children.flatMap(nodesUnder)]

/** Propone índices a partir de los filtros, las uniones y los ordenamientos del plan. */
export function candidates(plan: Plan, tables: Table[]): Candidate[] {
  const found = new Map<string, Candidate>()
  const propose = (table: Table | undefined, columns: string[]) => {
    const unique = [...new Set(columns)]
    if (!table || unique.length === 0 || unique.length > 3) return
    const list = unique.map(quoted).join(', ')
    const exists = table.indexes.some((i) => i.definition.slice(i.definition.indexOf('(') + 1).startsWith(list))
    if (!exists) found.set(`${table.name}(${list})`, { table: table.name, columns: unique, sql: `CREATE INDEX ON ${quoted(table.name)} (${list})` })
  }
  const names = (table: Table) => table.columns.map((c) => c.name)
  const joins = plan.nodes.flatMap((n) => [n.raw['Hash Cond'], n.raw['Merge Cond'], n.raw['Join Filter']]).filter((c) => c !== undefined).map(withoutLiterals)

  for (const node of plan.nodes) {
    const { raw } = node
    const table = tables.find((t) => t.name === raw['Relation Name'])
    if (!table) continue
    const filter = raw.Filter ? readFilter(raw.Filter, names(table)) : { equal: [], range: [], wrapped: [] }
    if (raw.Filter) {
      propose(table, [...filter.equal, ...filter.range.slice(0, 1)])
      if (filter.equal.length > 0 && filter.range.length > 0) propose(table, filter.equal)
    }
    const alias = raw.Alias ?? table.name
    for (const join of joins) {
      for (const column of names(table)) {
        if (join.includes(`${quoted(alias)}.${quoted(column)} =`) || join.includes(`= ${quoted(alias)}.${quoted(column)}`)) propose(table, [column, ...filter.equal])
      }
    }
  }
  for (const node of plan.nodes) {
    const keys = node.raw['Sort Key']
    if (!keys) continue
    const scans = nodesUnder(node).filter((n) => n.raw['Relation Name'])
    if (scans.length !== 1) continue
    const table = tables.find((t) => t.name === scans[0].raw['Relation Name'])
    if (!table) continue
    const columns = keys.map((key) => key.replace(/ (ASC|DESC).*$/, '').split('.').at(-1)!)
    const directions = new Set(keys.map((key) => / DESC/.test(key)))
    if (directions.size > 1 || !columns.every((c) => names(table).includes(c))) continue
    const filter = scans[0].raw.Filter ? readFilter(scans[0].raw.Filter, names(table)) : { equal: [] }
    propose(table, [...filter.equal, ...columns])
  }
  return [...found.values()].slice(0, 6)
}

/** Lo que llama la atención del plan, con los números que lo demuestran. */
export function findings(plan: Plan, tables: Table[]): Finding[] {
  const list: (Finding & { weight: number })[] = []
  for (const node of plan.nodes) {
    const { raw } = node
    const share = plan.time ? node.self / plan.time : 0
    const removed = (raw['Rows Removed by Filter'] ?? 0) * node.loops
    const read = node.rows + removed
    const table = tables.find((t) => t.name === raw['Relation Name'])
    if (raw['Node Type'] === 'Seq Scan' && read >= 1000 && removed / read > 0.9) {
      list.push({ node: node.id, weight: share + 1, title: `Lee ${number.format(read)} filas para usar ${number.format(node.rows)}`, detail: `No hay un índice útil para el filtro de “${raw['Relation Name']}”, así que revisa la tabla completa.` })
    }
    const filter = raw.Filter
    if (filter && table) {
      const { wrapped } = readFilter(filter, table.columns.map((c) => c.name))
      if (wrapped.length > 0) list.push({ node: node.id, weight: share + 1.5, title: `“${wrapped[0]}” está dentro de una función`, detail: 'Un índice normal sobre la columna no sirve en este caso. Reescribe la condición para dejar la columna sola, por ejemplo con un rango de fechas.' })
      if (/~~\*? '%/.test(filter)) list.push({ node: node.id, weight: share + 0.8, title: 'La búsqueda empieza con %', detail: 'Un índice normal está ordenado por el inicio del texto, así que no ayuda. Para buscar en medio del texto existe la extensión pg_trgm.' })
    }
    if (/Join|Nested Loop/.test(raw['Node Type'])) {
      const scan = node.children.flatMap((c) => (c.raw['Node Type'] === 'Hash' ? c.children : [c])).find((c) => c.raw['Node Type'] === 'Seq Scan' && !c.raw.Filter && c.rows >= 1000 && node.rows < c.rows * 0.1)
      if (scan) list.push({ node: scan.id, weight: (plan.time ? scan.self / plan.time : 0) + share + 1, title: `Lee ${number.format(scan.rows)} filas de “${scan.raw['Relation Name']}” para unir ${number.format(node.rows)}`, detail: 'Sin un índice en la columna de unión, revisa la tabla completa para encontrar pocas parejas.' })
    }
    if (raw['Sort Space Type'] === 'Disk') list.push({ node: node.id, weight: share + 0.7, title: 'El orden no entró en memoria', detail: `Usó ${number.format(raw['Sort Space Used'] ?? 0)} kB en disco. Conviene ordenar menos filas o aumentar work_mem.` })
    const gap = Math.max(node.expected, 1) / Math.max(node.rows, 1)
    const cut = raw['Node Type'] !== 'Limit' && plan.nodes.some((n) => n.raw['Node Type'] === 'Limit')
    if (node.loops > 0 && !cut && (gap > 20 || gap < 1 / 20) && Math.max(node.expected, node.rows) > 500) {
      list.push({ node: node.id, weight: share + 0.5, title: `Esperaba ${number.format(node.expected)} filas y fueron ${number.format(node.rows)}`, detail: 'Con un cálculo tan lejano puede elegir mal cómo unir las tablas. Ejecutar ANALYZE actualiza las estadísticas.' })
    }
    if (raw['Node Type'].includes('Scan') && node.loops > 1000) list.push({ node: node.id, weight: share + 0.4, title: `Este paso se repite ${number.format(node.loops)} veces`, detail: 'Cada repetición es corta, pero juntas suman. Suele pasar cuando la unión trae más filas de las esperadas.' })
  }
  return list.sort((a, b) => b.weight - a.weight).map(({ weight: _, ...finding }) => finding)
}
