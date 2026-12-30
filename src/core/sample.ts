export const SAMPLE = `
CREATE TABLE clientes (id int PRIMARY KEY, nombre text NOT NULL, correo text NOT NULL, distrito text NOT NULL, creado date NOT NULL);
CREATE TABLE productos (id int PRIMARY KEY, nombre text NOT NULL, categoria text NOT NULL, precio numeric(8,2) NOT NULL);
CREATE TABLE pedidos (id int PRIMARY KEY, cliente_id int NOT NULL REFERENCES clientes, fecha timestamp NOT NULL, estado text NOT NULL, total numeric(10,2) NOT NULL);
CREATE TABLE detalle (pedido_id int NOT NULL REFERENCES pedidos, producto_id int NOT NULL REFERENCES productos, cantidad int NOT NULL);

SELECT setseed(0.18);
INSERT INTO clientes SELECT n, 'Cliente ' || n, 'cliente' || n || '@ejemplo.pe',
  (ARRAY['Comas','Callao','Surco','Ate','Miraflores','Lince','Ventanilla','Los Olivos'])[1 + floor(random() * 8)::int], date '2023-01-01' + floor(random() * 1300)::int
  FROM generate_series(1, 6000) n;
INSERT INTO productos SELECT n, 'Producto ' || n, (ARRAY['Abarrotes','Bebidas','Limpieza','Lácteos','Snacks'])[1 + n % 5], round((2 + random() * 60)::numeric, 2)
  FROM generate_series(1, 400) n;
INSERT INTO pedidos SELECT n, 1 + floor(power(random(), 2) * 6000)::int, timestamp '2025-01-01' + n * interval '11 minutes',
  CASE WHEN random() < 0.94 THEN 'entregado' WHEN random() < 0.7 THEN 'anulado' ELSE 'pendiente' END, round((10 + random() * 300)::numeric, 2)
  FROM generate_series(1, 60000) n;
INSERT INTO detalle SELECT 1 + (n / 2.5)::int % 60000, 1 + floor(random() * 400)::int, 1 + floor(random() * 5)::int
  FROM generate_series(1, 150000) n;
ANALYZE;
`

export const EXAMPLES = [
  { name: 'Qué compró un cliente', sql: `SELECT pr.nombre, sum(d.cantidad) AS unidades\nFROM pedidos p\nJOIN detalle d ON d.pedido_id = p.id\nJOIN productos pr ON pr.id = d.producto_id\nWHERE p.cliente_id = 1200\nGROUP BY pr.nombre\nORDER BY unidades DESC` },
  { name: 'Buscar por correo', sql: `SELECT id, nombre, distrito\nFROM clientes\nWHERE correo = 'cliente4021@ejemplo.pe'` },
  { name: 'Últimos pedidos de un cliente', sql: `SELECT id, fecha, total\nFROM pedidos\nWHERE cliente_id = 1200\nORDER BY fecha DESC\nLIMIT 10` },
  { name: 'Pedidos pendientes recientes', sql: `SELECT id, cliente_id, total\nFROM pedidos\nWHERE estado = 'pendiente'\n  AND fecha >= '2026-03-01'` },
  { name: 'Ventas de un mes, mal escrita', sql: `SELECT count(*), sum(total)\nFROM pedidos\nWHERE to_char(fecha, 'YYYY-MM') = '2025-08'` },
  { name: 'Ventas por distrito', sql: `SELECT c.distrito, count(*) AS pedidos, sum(p.total) AS ventas\nFROM pedidos p\nJOIN clientes c ON c.id = p.cliente_id\nGROUP BY c.distrito\nORDER BY ventas DESC` },
]
