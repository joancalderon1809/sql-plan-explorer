import { useEffect, useRef, useState } from 'react'
import type { Table } from '../core/advice'
import type { Analysis, Trial } from '../core/engine'
import { EXAMPLES } from '../core/sample'
import { run } from './client'
import { count, ms, size } from './format'
import { NodeDetail, PlanTree } from './PlanTree'

type Result = { columns: string[]; rows: unknown[][] }

export function App() {
  const [tables, setTables] = useState<Table[] | null>(null)
  const [sql, setSql] = useState(EXAMPLES[0].sql)
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [trials, setTrials] = useState<Trial[]>([])
  const [pending, setPending] = useState(0)
  const [shown, setShown] = useState<string | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const turn = useRef(0)

  const analyze = async (text: string) => {
    const mine = ++turn.current
    setBusy(true)
    setError('')
    try {
      const next = await run('analyze', text)
      if (turn.current !== mine) return
      setAnalysis(next)
      setTrials([])
      setShown(null)
      setResult(null)
      setSelected(next.findings[0]?.node ?? null)
      setPending(next.candidates.length)
      setBusy(false)
      for (const candidate of next.candidates) {
        const trial = await run('tryIndex', text, candidate)
        if (turn.current !== mine) return
        setTrials((all) => [...all, trial].sort((a, b) => a.plan.cost - b.plan.cost))
        setPending((n) => n - 1)
      }
    } catch (e) {
      if (turn.current !== mine) return
      setError((e as Error).message)
      setPending(0)
      setBusy(false)
    }
  }
  useEffect(() => {
    run('start').then((list) => { setTables(list); void analyze(EXAMPLES[0].sql) }, (e: Error) => setError(e.message))
  }, [])

  const apply = async (statement: string) => {
    setBusy(true)
    try { setTables(await run('exec', statement)); await analyze(sql) } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  const showRows = async () => { try { setResult(await run('preview', analysis!.sql)) } catch (e) { setError((e as Error).message) } }

  const useful = analysis ? trials.filter((t) => t.used && t.plan.cost < analysis.plan.cost * 0.9) : []
  const trial = trials.find((t) => t.sql === shown)
  const plan = trial?.plan ?? analysis?.plan
  const node = plan?.nodes.find((n) => n.id === selected)
  return (
    <div className="app">
      <section className="write">
        <h1>SQL Plan Explorer</h1>
        <p className="lead">Escribe una consulta. PostgreSQL la ejecuta aquí mismo y ves en qué paso se va el tiempo.</p>
        <div className="examples">{EXAMPLES.map((e) => <button key={e.name} aria-pressed={sql === e.sql} onClick={() => { setSql(e.sql); if (tables) void analyze(e.sql) }}>{e.name}</button>)}</div>
        <textarea aria-label="Consulta SQL" spellCheck={false} value={sql} rows={Math.min(16, Math.max(6, sql.split('\n').length + 3))} onChange={(e) => setSql(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (tables && !busy) void analyze(sql) } }} />
        <button className="go" disabled={!tables || busy} onClick={() => void analyze(sql)}>{!tables ? 'Preparando la base de datos…' : busy ? 'Analizando…' : 'Analizar consulta'}</button>
        {error && <p role="alert" className="error">{error}</p>}
        {tables && <Schema tables={tables} onRun={apply} />}
      </section>
      <section className="read" aria-busy={busy}>
        {!analysis || !plan ? <p className="empty">{error ? 'No hay un plan que mostrar.' : 'Creando 216,000 filas de ejemplo en tu navegador…'}</p> : (
          <>
            <div className="verdict">
              <div>
                <h2>{analysis.findings[0]?.title ?? 'El plan no muestra problemas'}</h2>
                <p>{analysis.findings[0]?.detail ?? 'Cada paso lee pocas filas o necesita todas las que lee.'}</p>
                {analysis.findings.length > 1 && <ul>{analysis.findings.slice(1, 4).map((f, i) => <li key={i}><button onClick={() => { setShown(null); setSelected(f.node) }}>{f.title}</button></li>)}</ul>}
              </div>
              <div className="total"><strong>{ms(plan.time)}</strong><span>{trial ? `antes ${ms(analysis.plan.time)}` : 'en ejecutarse'}</span></div>
            </div>
            {(useful.length > 0 || pending > 0 || trials.length > 0) && (
              <div className="advice">
                <h3>{useful.length > 0 ? 'Índices que ayudan' : pending > 0 ? 'Probando índices' : 'Ningún índice probado mejora esta consulta'}</h3>
                {useful.length > 0 && <p>Cada uno se creó de verdad, se repitió la consulta y se deshizo.</p>}
                {useful.map((t) => (
                  <div key={t.sql} className="trial" data-open={shown === t.sql}>
                    <code>{t.sql}</code>
                    <span><b>{ms(analysis.plan.time)}</b> a <b className="better">{ms(t.plan.time)}</b></span>
                    <span>Ocupa {size(t.bytes)}</span>
                    <button onClick={() => { setShown(shown === t.sql ? null : t.sql); setSelected(null) }}>{shown === t.sql ? 'Ver el plan actual' : 'Ver con este índice'}</button>
                    <button onClick={() => void apply(t.sql)}>Crear índice</button>
                  </div>
                ))}
                {pending > 0 && <p>{pending === 1 ? 'Falta probar uno…' : `Faltan probar ${pending}…`}</p>}
              </div>
            )}
            <div className="plan-head"><h3>{trial ? 'Plan con el índice' : 'Plan de la consulta'}</h3><p>Los datos suben desde las tablas hasta el resultado. El grosor indica cuántas filas pasan.</p></div>
            <PlanTree plan={plan} selected={selected} onSelect={setSelected} />
            {node ? <NodeDetail node={node} /> : <p className="hint">Elige un paso para ver su detalle.</p>}
            {result ? <Rows result={result} /> : <button className="plain" onClick={() => void showRows()}>Ver las filas del resultado</button>}
          </>
        )}
      </section>
    </div>
  )
}

function Rows({ result }: { result: Result }) {
  const show = (value: unknown) => (value === null ? 'NULL' : value instanceof Date ? value.toISOString().slice(0, 16).replace('T', ' ') : typeof value === 'object' ? JSON.stringify(value) : String(value))
  return (
    <div className="rows">
      <table>
        <thead><tr>{result.columns.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
        <tbody>{result.rows.map((row, i) => <tr key={i}>{row.map((value, j) => <td key={j}>{show(value)}</td>)}</tr>)}</tbody>
      </table>
      {result.rows.length === 0 && <p>La consulta no devolvió filas.</p>}
      {result.rows.length === 50 && <p>Se muestran las primeras 50.</p>}
    </div>
  )
}

function Schema({ tables, onRun }: { tables: Table[]; onRun: (sql: string) => Promise<void> }) {
  const [script, setScript] = useState('')
  return (
    <div className="schema">
      <h2>Tablas</h2>
      {tables.map((t) => (
        <details key={t.name}>
          <summary><b>{t.name}</b><span>{count(t.rows)} filas</span></summary>
          <ul>{t.columns.map((c) => <li key={c.name}><code>{c.name}</code><span>{c.type}</span></li>)}</ul>
          {t.indexes.map((i) => <p key={i.name}><code>{i.definition.replace(/^CREATE (UNIQUE )?INDEX (\S+) ON \S+ USING /, '$2: ')}</code>{!i.primary && <button onClick={() => void onRun(`DROP INDEX "${i.name.replaceAll('"', '""')}"`)}>Borrar</button>}</p>)}
        </details>
      ))}
      <details>
        <summary><b>Usar mis tablas</b></summary>
        <p>Pega tus sentencias CREATE TABLE e INSERT. Se quedan en esta pestaña y se borran al cerrarla.</p>
        <textarea aria-label="Sentencias para crear tablas" rows={6} spellCheck={false} value={script} onChange={(e) => setScript(e.target.value)} placeholder="CREATE TABLE alumnos (id int PRIMARY KEY, nombre text);" />
        <button className="plain" disabled={!script.trim()} onClick={() => void onRun(script)}>Ejecutar</button>
      </details>
    </div>
  )
}
