import { PGlite } from '@electric-sql/pglite'
import { analyze, preview, schema, tryIndex, type Database } from '../core/engine'
import { SAMPLE } from '../core/sample'

// La base corre aparte para que la página no se congele durante una consulta larga.
const ready = (async () => {
  const db = new PGlite() as unknown as Database
  await db.exec(SAMPLE)
  return db
})()

const actions = {
  start: async () => schema(await ready),
  analyze: async (sql: string) => analyze(await ready, sql),
  tryIndex: async (sql: string, candidate: Parameters<typeof tryIndex>[2]) => tryIndex(await ready, sql, candidate),
  preview: async (sql: string) => preview(await ready, sql),
  exec: async (sql: string) => {
    const db = await ready
    await db.exec(sql)
    await db.exec('ANALYZE')
    return schema(db)
  },
}
export type Actions = typeof actions

let queue: Promise<unknown> = Promise.resolve()
self.onmessage = ({ data: { id, action, args } }: MessageEvent<{ id: number; action: keyof Actions; args: never[] }>) => {
  queue = queue.then(async () => {
    try {
      postMessage({ id, value: await (actions[action] as (...a: never[]) => Promise<unknown>)(...args) })
    } catch (error) {
      postMessage({ id, error: error instanceof Error ? error.message : String(error) })
    }
  })
}
