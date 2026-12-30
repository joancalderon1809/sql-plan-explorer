const number = new Intl.NumberFormat('es-PE')
export const count = (n: number) => number.format(Math.round(n))
export const rows = (n: number) => `${count(n)} ${n === 1 ? 'fila' : 'filas'}`
export function ms(value: number): string {
  if (value < 0.1) return 'menos de 0.1 ms'
  const digits = value < 1 ? 2 : value < 100 ? 1 : 0
  return `${value.toLocaleString('es-PE', { maximumFractionDigits: digits })} ms`
}
export const size = (bytes: number) => (bytes < 1024 * 1024 ? `${count(bytes / 1024)} kB` : `${(bytes / 1024 / 1024).toLocaleString('es-PE', { maximumFractionDigits: 1 })} MB`)
