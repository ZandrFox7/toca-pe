// =========================================================
// MODO DEMO (solo para mirar el diseño, sin cuenta)
// Se activa con ?demo=1 en admin.html o cocina.html.
// Usa datos inventados guardados en la memoria del navegador:
// NO se conecta a Supabase y nada de lo que hagas se guarda.
// =========================================================
function crearDemo() {
  const L = 'demo-local';
  const ahora = Date.now();
  const hace = (min) => new Date(ahora - min * 60000).toISOString();
  const DB = {
    locales: [{ id: L, slug: 'lo-de-moni', nombre: 'Pizzería Demo', logo_url: null, link_resena_google: null, qr_yape_url: null, dueno_id: 'demo', created_at: hace(9999) }],
    mesas: [1, 2, 3, 4, 5, 6].map((n) => ({ id: 'M' + n, local_id: L, numero: n })),
    categorias: [
      { id: 'C1', local_id: L, nombre: 'Pizzas clásicas', orden: 0 },
      { id: 'C2', local_id: L, nombre: 'Pizzas de la casa', orden: 1 },
      { id: 'C3', local_id: L, nombre: 'Bebidas', orden: 2 }],
    platos: [
      ['P1', 'C1', 'Margarita', 32, 42, 'tomate, mozzarella, albahaca', 'gluten, lácteos'],
      ['P2', 'C1', 'Pepperoni', 36, 46, 'tomate, mozzarella, pepperoni, orégano', 'gluten, lácteos'],
      ['P3', 'C1', 'Cuatro quesos', 40, 50, 'mozzarella, parmesano, queso azul, queso andino', 'gluten, lácteos'],
      ['P4', 'C2', 'Funghi', 38, 48, 'champiñones, mozzarella, ajo, perejil', 'gluten, lácteos'],
      ['P5', 'C2', 'Americana', 39, 49, 'tomate, mozzarella, jamón, aceitunas, pimiento', 'gluten, lácteos'],
      ['P6', 'C2', 'Hawaiana', 37, 47, 'tomate, mozzarella, jamón, piña', 'gluten, lácteos'],
      ['P7', 'C3', 'Chicha morada (jarra)', 12, null, 'maíz morado, piña, canela', null],
      ['P8', 'C3', 'Limonada frozen', 9, null, 'limón, hielo', null],
      ['P9', 'C3', 'Gaseosa 500 ml', 6, null, 'gaseosa', null],
      ['P10', 'C3', 'Cerveza artesanal', 14, null, 'cerveza', null]
    ].map(([id, c, nombre, precio, precio_grande, ingredientes, alergenos], i) => ({ id, local_id: L, categoria_id: c, nombre, precio, precio_grande, ingredientes, alergenos, descripcion: null, foto_url: null, disponible: true, orden: i })),
    pedidos: [
      { id: 'd1a2b3', local_id: L, mesa_id: 'M2', estado: 'nuevo', total: 96, nota: 'Las bebidas primero', created_at: hace(4) },
      { id: 'e4f5a6', local_id: L, mesa_id: 'M4', estado: 'preparando', total: 78, nota: null, created_at: hace(12) },
      { id: 'f7a8b9', local_id: L, mesa_id: 'M5', estado: 'preparando', total: 46, nota: null, created_at: hace(17) },
      { id: 'g1h2i3', local_id: L, mesa_id: 'M3', estado: 'listo', total: 21, nota: null, created_at: hace(22) },
      { id: 'a1c2d3', local_id: L, mesa_id: 'M1', estado: 'entregado', total: 64, nota: null, created_at: hace(30) },
      { id: 'b4c5d6', local_id: L, mesa_id: 'M3', estado: 'pagado', metodo_pago: 'yape', total: 120, nota: null, created_at: hace(40) },
      { id: 'c7d8e9', local_id: L, mesa_id: 'M6', estado: 'pagado', metodo_pago: 'efectivo', total: 58, nota: null, created_at: hace(50) }
    ],
    pedido_items: [
      ['d1a2b3', 'Margarita (grande)', 2, 'sin albahaca'], ['d1a2b3', 'Chicha morada (jarra)', 1],
      ['e4f5a6', 'Funghi', 1], ['e4f5a6', 'Americana', 1],
      ['f7a8b9', 'Pepperoni (grande)', 1],
      ['g1h2i3', 'Chicha morada (jarra)', 1], ['g1h2i3', 'Limonada frozen', 1],
      ['a1c2d3', 'Hawaiana', 1], ['a1c2d3', 'Cerveza artesanal', 2],
      ['b4c5d6', 'Cuatro quesos (grande)', 2], ['b4c5d6', 'Gaseosa 500 ml', 3],
      ['c7d8e9', 'Margarita', 1], ['c7d8e9', 'Limonada frozen', 2]
    ].map(([pedido_id, nombre_plato, cantidad, nota], i) => ({ id: 'i' + i, pedido_id, nombre_plato, cantidad, nota: nota || null, created_at: hace(60 - i) })),
    llamadas: [
      { id: 'l1', local_id: L, mesa_id: 'M1', tipo: 'cuenta', metodo_pago: 'tarjeta', atendida: false, created_at: hace(2) },
      { id: 'l2', local_id: L, mesa_id: 'M4', tipo: 'mozo', metodo_pago: null, atendida: false, created_at: hace(1) }
    ]
  };
  let n = 0;
  const uid = () => 'demo' + (++n) + Math.random().toString(36).slice(2, 6);
  const escuchas = [];
  const escuchasLlamada = [];
  const avisar = () => escuchas.forEach((f) => { try { f({}); } catch (_) { /* nada */ } });

  function tabla(nombre) {
    const filtros = [];
    let op = 'select', datos = null, uno = false;
    const q = {
      select() { return q; },
      eq(c, v) { filtros.push((r) => r[c] === v); return q; },
      in(c, v) { filtros.push((r) => v.includes(r[c])); return q; },
      gte(c, v) { filtros.push((r) => r[c] >= v); return q; },
      order() { return q; },
      maybeSingle() { uno = true; return q; },
      single() { uno = true; return q; },
      insert(d) { op = 'insert'; datos = d; return q; },
      update(d) { op = 'update'; datos = d; return q; },
      delete() { op = 'delete'; return q; },
      then(ok, mal) { return Promise.resolve(correr()).then(ok, mal); }
    };
    function correr() {
      const t = DB[nombre] || [];
      if (op === 'insert') {
        const filas = [].concat(datos).map((x) => ({ id: uid(), created_at: new Date().toISOString(), orden: 0, disponible: true, ...x }));
        t.push(...filas); avisar();
        return { data: uno ? filas[0] : filas, error: null };
      }
      const m = t.filter((r) => filtros.every((f) => f(r)));
      if (op === 'update') { m.forEach((r) => Object.assign(r, datos)); avisar(); return { data: uno ? m[0] : m, error: null }; }
      if (op === 'delete') { DB[nombre] = t.filter((r) => !m.includes(r)); avisar(); return { data: null, error: null }; }
      const out = m.map((r) => {
        const o = { ...r };
        if (nombre === 'pedidos') {
          o.mesas = { numero: DB.mesas.find((x) => x.id === r.mesa_id)?.numero };
          o.pedido_items = DB.pedido_items.filter((i) => i.pedido_id === r.id);
        }
        return o;
      });
      return { data: uno ? out[0] || null : out, error: null };
    }
    return q;
  }

  // Para que se vea "en vivo": a los 20 s llega un pedido nuevo de la mesa 6
  setTimeout(() => {
    DB.pedidos.push({ id: 'n1e2w3', local_id: L, mesa_id: 'M6', estado: 'nuevo', total: 50, nota: null, created_at: new Date().toISOString() });
    DB.pedido_items.push({ id: 'inuevo', pedido_id: 'n1e2w3', nombre_plato: 'Cuatro quesos (grande)', cantidad: 1, nota: null, created_at: new Date().toISOString() });
    avisar();
  }, 20000);

  setTimeout(() => {
    DB.llamadas.push({ id: 'l3', local_id: L, mesa_id: 'M5', tipo: 'mozo', metodo_pago: null, atendida: false, created_at: new Date().toISOString() });
    escuchasLlamada.forEach((f) => { try { f({}); } catch (_) { /* nada */ } });
  }, 12000);

  const usuario = { id: 'demo', email: 'demo@pizzeria.pe' };
  return {
    from: tabla,
    rpc: async () => ({ data: null, error: null }),
    auth: {
      getSession: async () => ({ data: { session: { user: usuario } } }),
      signInWithPassword: async () => ({ data: { user: usuario }, error: null }),
      signUp: async () => ({ data: { session: { user: usuario } }, error: null }),
      signOut: async () => { location.href = location.pathname; return {}; }
    },
    storage: { from: () => ({ upload: async () => ({ error: { message: 'En el modo demo no se suben fotos.' } }), getPublicUrl: () => ({ data: { publicUrl: '' } }) }) },
    channel() {
      const c = { on(_a, filtro, f) { (filtro && filtro.table === 'llamadas' && filtro.event === 'INSERT' ? escuchasLlamada : escuchas).push(f); return c; }, subscribe(cb) { if (cb) setTimeout(() => cb('SUBSCRIBED'), 50); return c; } };
      return c;
    }
  };
}
