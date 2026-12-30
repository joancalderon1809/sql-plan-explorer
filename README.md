# SQL Plan Explorer

Explica por qué una consulta SQL es lenta y comprueba qué índice la mejora.

[Abrir la aplicación](https://joancalderon1809.github.io/sql-plan-explorer/) · [Cómo funciona](docs/metodo.md)

![CI](https://github.com/joancalderon1809/sql-plan-explorer/actions/workflows/ci.yml/badge.svg)

![Plan de una consulta con el paso más lento marcado](docs/images/plan.png)

## Qué hace

- **Ejecuta la consulta en PostgreSQL**, dentro del navegador, sobre 216,000 filas de ejemplo o tus propias tablas.
- **Dibuja el plan:** cada paso con su tiempo y las filas que pasan de uno a otro.
- **Señala el problema** en español: filas leídas de más, columnas dentro de una función, búsquedas que empiezan con `%`, cálculos de filas muy lejanos.
- **Prueba los índices:** crea cada candidato, repite la consulta, mide y lo deshace. Solo recomienda los que PostgreSQL usó y mejoraron el costo.

En el ejemplo de la captura, un índice en `detalle (pedido_id)` baja la consulta de más de 100 ms a menos de 10 ms.

## Cómo ejecutarlo

Con Node 22:

```bash
npm install
npm run dev
```

## Pruebas

```bash
npm test
```

Usan PostgreSQL de verdad, no planes guardados. Comprueban que probar un índice no deja rastro y que analizar un `DELETE` no borra nada.

## Tecnología

TypeScript, React, PGlite (PostgreSQL compilado a WebAssembly) y un Web Worker.

## Limitaciones

- Los tiempos dependen del equipo. Sirven para comparar dos planes, no para estimar un servidor.
- Propone índices B-tree de hasta tres columnas. No propone índices parciales, de expresión ni de texto.
- No mide cuánto más lentas serían las escrituras con el índice nuevo.
- PGlite usa un solo proceso, así que no hay planes en paralelo.

Licencia MIT.
