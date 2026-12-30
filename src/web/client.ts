import type { Actions } from './worker'

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
const waiting = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>()
let next = 0

worker.onmessage = ({ data }: MessageEvent<{ id: number; value: never; error?: string }>) => {
  const call = waiting.get(data.id)
  waiting.delete(data.id)
  if (data.error === undefined) call?.resolve(data.value)
  else call?.reject(new Error(data.error))
}
worker.onerror = (event) => {
  for (const call of waiting.values()) call.reject(new Error(event.message || 'No se pudo iniciar la base de datos en este navegador.'))
  waiting.clear()
}

export function run<K extends keyof Actions>(action: K, ...args: Parameters<Actions[K]>): ReturnType<Actions[K]> {
  return new Promise((resolve, reject) => {
    waiting.set(++next, { resolve, reject })
    worker.postMessage({ id: next, action, args })
  }) as ReturnType<Actions[K]>
}
