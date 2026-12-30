# Cómo funciona

## Leer el plan

`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` devuelve un árbol. Dos detalles confunden al leerlo a mano:

- El tiempo de un nodo incluye el de sus hijos.
- Si el nodo se repite, el tiempo y las filas son el promedio de cada repetición.

Por eso el tiempo propio es `tiempo × repeticiones - Σ (tiempo × repeticiones de cada hijo)`. Está en `src/core/plan.ts`.

Cada consulta se ejecuta tres veces y se conserva la más rápida. Así no se culpa al plan por datos que aún no estaban en memoria.

## Proponer índices

`src/core/advice.ts` lee los filtros que escribe PostgreSQL y clasifica cada columna:

| Uso en el filtro | Decisión |
|---|---|
| Igualdad, `estado = 'pendiente'` | Va primero en el índice |
| Rango, `fecha >= …` | Va después de las igualdades, y solo una |
| Dentro de una función, `to_char(fecha, …)` | Un índice normal no sirve: se avisa |

También propone las columnas de unión y las de `ORDER BY` cuando la consulta lee una sola tabla.

El orden importa. Un índice B-tree está ordenado por su primera columna: con la igualdad primero, todas las filas buscadas quedan juntas y, dentro de ellas, ordenadas por la segunda.

## Comprobar en lugar de suponer

Una propuesta puede sonar bien y no servir. Por cada candidata, `src/core/engine.ts` abre una transacción, crea el índice, repite la consulta, mide y hace `ROLLBACK`.

Se recomienda solo si aparece en el plan nuevo y baja el costo al menos 10 %. Se usa el costo y no el tiempo porque el costo es igual en cada ejecución.

La misma transacción protege los datos: analizar un `UPDATE` o un `DELETE` lo ejecuta y lo deshace.
