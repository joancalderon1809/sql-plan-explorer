import { useMemo } from 'react'
import { describe, type Plan, type PlanNode } from '../core/plan'
import { ms, rows } from './format'

const WIDTH = 212
const HEIGHT = 92
const GAP_X = 26
const GAP_Y = 58

interface Placed { node: PlanNode; x: number; y: number }

/** Coloca las hojas de izquierda a derecha y centra cada padre sobre sus hijos. */
export function place(root: PlanNode) {
  const placed: Placed[] = []
  let column = 0
  let depth = 0
  const visit = (node: PlanNode, level: number): number => {
    depth = Math.max(depth, level)
    const xs = node.children.map((child) => visit(child, level + 1))
    const x = xs.length ? (xs[0] + xs.at(-1)!) / 2 : column++ * (WIDTH + GAP_X)
    placed.push({ node, x, y: level * (HEIGHT + GAP_Y) })
    return x
  }
  visit(root, 0)
  return { placed, width: column * (WIDTH + GAP_X) - GAP_X, height: (depth + 1) * (HEIGHT + GAP_Y) - GAP_Y }
}

export function PlanTree({ plan, selected, onSelect }: { plan: Plan; selected: number | null; onSelect: (id: number) => void }) {
  const { placed, width, height } = useMemo(() => place(plan.root), [plan])
  const at = new Map(placed.map((p) => [p.node.id, p]))
  const most = Math.max(...plan.nodes.map((n) => n.rows), 10)
  const total = plan.nodes.reduce((sum, n) => sum + n.self, 0) || 1
  return (
    <div className="tree-scroll">
      <div className="tree" style={{ width, height }}>
        <svg width={width} height={height} aria-hidden="true">
          {placed.flatMap(({ node, x, y }) => node.children.map((child) => {
            const c = at.get(child.id)!
            const thickness = 1.5 + (Math.log10(child.rows + 1) / Math.log10(most + 1)) * 12
            const d = `M${c.x + WIDTH / 2} ${c.y}C${c.x + WIDTH / 2} ${c.y - GAP_Y * 0.55} ${x + WIDTH / 2} ${y + HEIGHT + GAP_Y * 0.55} ${x + WIDTH / 2} ${y + HEIGHT}`
            return (
              <g key={child.id}>
                <path d={d} className="flow" strokeWidth={thickness} />
                {child.rows > 0 && <path d={d} className="flow-dots" strokeWidth={Math.max(1.6, thickness * 0.34)} />}
                <text x={c.x + WIDTH / 2 + thickness / 2 + 7} y={c.y - 9}>{rows(child.rows)}</text>
              </g>
            )
          }))}
        </svg>
        {placed.map(({ node, x, y }) => {
          const share = node.self / total
          const { name } = describe(node.raw)
          return (
            <button key={node.id} className="node" data-hot={share > 0.4 ? 'yes' : share > 0.15 ? 'some' : 'no'} aria-pressed={selected === node.id} style={{ left: x, top: y, width: WIDTH, height: HEIGHT }} onClick={() => onSelect(node.id)}>
              <b>{name}</b>
              <span>{node.raw['Relation Name'] ?? node.raw['Index Name'] ?? ' '}</span>
              <span className="meter"><i style={{ width: `${share * 100}%` }} /></span>
              <span className="numbers"><em>{Math.round(share * 100)} %</em>{ms(node.self)}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function NodeDetail({ node }: { node: PlanNode }) {
  const { raw } = node
  const { name, help } = describe(raw)
  const facts: [string, string | undefined][] = [
    ['Filtro', raw.Filter],
    ['Condición del índice', raw['Index Cond']],
    ['Condición de unión', raw['Hash Cond'] ?? raw['Merge Cond'] ?? raw['Join Filter']],
    ['Orden', raw['Sort Key']?.join(', ')],
    ['Método de orden', raw['Sort Method'] && `${raw['Sort Method']}, ${raw['Sort Space Used']} kB`],
    ['Grupos', raw['Group Key']?.join(', ')],
    ['Índice', raw['Index Name']],
    ['Filas descartadas', raw['Rows Removed by Filter'] ? rows(raw['Rows Removed by Filter'] * node.loops) : undefined],
    ['Filas esperadas', rows(node.expected)],
    ['Filas reales', rows(node.rows)],
    ['Repeticiones', node.loops > 1 ? String(node.loops) : undefined],
    ['Páginas leídas', node.blocks ? String(node.blocks) : undefined],
    ['En PostgreSQL', raw['Node Type']],
  ]
  return (
    <div className="detail">
      <p><b>{name}</b>. {help}</p>
      <dl>{facts.filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    </div>
  )
}
