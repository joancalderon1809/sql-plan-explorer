/** Nodo tal como lo entrega EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON). */
export interface RawPlan {
  'Node Type': string
  'Relation Name'?: string
  Alias?: string
  'Index Name'?: string
  'Join Type'?: string
  'Startup Cost': number
  'Total Cost': number
  'Plan Rows': number
  'Actual Total Time'?: number
  'Actual Rows'?: number
  'Actual Loops'?: number
  Filter?: string
  'Rows Removed by Filter'?: number
  'Rows Removed by Join Filter'?: number
  'Index Cond'?: string
  'Hash Cond'?: string
  'Merge Cond'?: string
  'Join Filter'?: string
  'Recheck Cond'?: string
  'Sort Key'?: string[]
  'Sort Method'?: string
  'Sort Space Used'?: number
  'Sort Space Type'?: string
  'Group Key'?: string[]
  'Heap Fetches'?: number
  'Shared Hit Blocks'?: number
  'Shared Read Blocks'?: number
  'Parent Relationship'?: string
  'Subplan Name'?: string
  Plans?: RawPlan[]
}

export interface PlanNode {
  id: number
  raw: RawPlan
  children: PlanNode[]
  /** Milisegundos de este paso, sin contar a sus hijos. */
  self: number
  /** Filas totales que entregó, sumando todas las repeticiones. */
  rows: number
  loops: number
  /** Filas que calculó el planificador, con las mismas repeticiones. */
  expected: number
  blocks: number
}

export interface Plan {
  root: PlanNode
  nodes: PlanNode[]
  time: number
  planning: number
  cost: number
}

export function readPlan(json: { Plan: RawPlan; 'Execution Time'?: number; 'Planning Time'?: number }): Plan {
  const nodes: PlanNode[] = []
  const build = (raw: RawPlan): PlanNode => {
    const loops = raw['Actual Loops'] ?? 0
    const node: PlanNode = {
      id: nodes.length,
      raw,
      children: [],
      self: 0,
      loops,
      rows: Math.round((raw['Actual Rows'] ?? 0) * loops),
      expected: Math.round(raw['Plan Rows'] * Math.max(1, loops)),
      blocks: (raw['Shared Hit Blocks'] ?? 0) + (raw['Shared Read Blocks'] ?? 0),
    }
    nodes.push(node)
    node.children = (raw.Plans ?? []).map(build)
    const total = (n: RawPlan) => (n['Actual Total Time'] ?? 0) * (n['Actual Loops'] ?? 0)
    // El tiempo de un nodo incluye el de sus hijos y viene como promedio por repetición.
    node.self = Math.max(0, total(raw) - node.children.reduce((sum, child) => sum + total(child.raw), 0))
    node.blocks = Math.max(0, node.blocks - node.children.reduce((sum, child) => sum + (child.raw['Shared Hit Blocks'] ?? 0) + (child.raw['Shared Read Blocks'] ?? 0), 0))
    return node
  }
  const root = build(json.Plan)
  return { root, nodes, time: json['Execution Time'] ?? 0, planning: json['Planning Time'] ?? 0, cost: json.Plan['Total Cost'] }
}

const NAMES: Record<string, [string, string]> = {
  'Seq Scan': ['Leer toda la tabla', 'Revisa cada fila, una por una.'],
  'Index Scan': ['Buscar con índice', 'Va directo a las filas usando el índice y luego lee la tabla.'],
  'Index Only Scan': ['Responder con el índice', 'El índice ya tiene todos los datos pedidos.'],
  'Bitmap Index Scan': ['Marcar filas en el índice', 'Anota qué páginas de la tabla tienen filas útiles.'],
  'Bitmap Heap Scan': ['Leer las filas marcadas', 'Lee solo las páginas que marcó el índice.'],
  'Nested Loop': ['Unir fila por fila', 'Por cada fila de un lado busca sus parejas en el otro.'],
  'Hash Join': ['Unir con tabla hash', 'Arma una tabla en memoria con un lado y busca en ella cada fila del otro.'],
  'Merge Join': ['Unir listas ordenadas', 'Recorre a la vez dos lados que ya están ordenados.'],
  Hash: ['Armar tabla hash', 'Guarda las filas en memoria para encontrarlas rápido.'],
  Sort: ['Ordenar', 'Ordena todas las filas que recibe.'],
  'Incremental Sort': ['Ordenar por partes', 'Aprovecha que las filas llegan casi ordenadas.'],
  Limit: ['Quedarse con las primeras', 'Se detiene al completar la cantidad pedida.'],
  Materialize: ['Guardar en memoria', 'Conserva el resultado para leerlo varias veces.'],
  Memoize: ['Recordar búsquedas', 'Guarda resultados repetidos para no volver a buscarlos.'],
  Unique: ['Quitar repetidas', 'Descarta filas iguales a la anterior.'],
  Result: ['Calcular', 'Calcula un valor sin leer una tabla.'],
  'Subquery Scan': ['Leer subconsulta', 'Recorre el resultado de una consulta interna.'],
  'CTE Scan': ['Leer consulta WITH', 'Recorre el resultado guardado de un WITH.'],
  WindowAgg: ['Calcular ventana', 'Calcula una función sobre grupos de filas vecinas.'],
  Append: ['Juntar resultados', 'Pone un resultado a continuación de otro.'],
  ModifyTable: ['Modificar la tabla', 'Inserta, cambia o borra filas.'],
}

export function describe(raw: RawPlan): { name: string; help: string } {
  const type = raw['Node Type']
  if (type === 'Aggregate') return raw['Group Key'] ? { name: 'Agrupar', help: 'Junta las filas por grupo y calcula sus totales.' } : { name: 'Calcular total', help: 'Resume todas las filas en un valor.' }
  const [name, help] = NAMES[type] ?? [type, 'Paso interno de PostgreSQL.']
  return { name, help }
}
