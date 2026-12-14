// =========================================================
// CARTA DEL CLIENTE (pizzería)
// Direcciones que funcionan:
//   /lo-de-moni/7                  (bonita, gracias a netlify.toml)
//   /index.html?local=lo-de-moni&mesa=7
// =========================================================

// ---------- 1. Leer local y mesa de la dirección ----------
const LOCAL_DEMO = 'lo-de-moni';
const MESA_DEMO = 1;

function leerDireccion() {
  const p = new URLSearchParams(location.search);
  let slug = p.get('local');
  let mesa = p.get('mesa');
  // En Netlify: /lo-de-moni/7. Abriendo el archivo en la compu (file://) solo vale ?local=...&mesa=...
  if (!slug && URL_BONITAS) {
    const partes = location.pathname.split('/').filter(Boolean).filter((x) => !x.endsWith('.html'));
    slug = partes[0] || null;
    mesa = partes[1] || mesa;
  }
  // Es una demo: si no hay QR que escanear, entra directo a la Pizzería Demo, mesa 1
  if (!slug) slug = LOCAL_DEMO;
  if (!mesa && slug === LOCAL_DEMO) mesa = MESA_DEMO;
  return { slug, mesaNum: mesa ? parseInt(mesa, 10) : null };
}

const { slug, mesaNum } = leerDireccion();
const app = $('#app');

// ---------- 2. Estado de la app ----------
const S = {
  local: null,
  mesa: null,          // { id, numero } o null si entró sin QR de mesa
  categorias: [],
  platos: [],
  pantalla: 'carta',   // carta | carrito | pedido | pago | resena | cancelado
  destacado: 0,        // pizza que se muestra en la portada
  giro: 0,             // grados que lleva girada la tabla de la portada
  giroAntes: 0,        // para animar el giro desde donde estaba
  cambioPizza: false,
  hojaNueva: false,    // anima la hoja solo cuando se abre, no en cada cambio
  barraVista: '',      // anima la barra de abajo solo cuando aparece o cambia de tipo
  pantallaAntes: '',  // true justo después de pasar a otra pizza (anima el texto)
  cat: null,
  sel: null,           // plato abierto en la ficha
  tamano: 'normal',
  cant: 1,
  nota: '',
  carrito: [],         // [{ plato_id, tamano, cantidad, nota }]
  notaPedido: '',
  editando: null,
  pedidos: [],
  datosPedidos: {},
  confirmarCancelar: null,
  menuMozo: false,     // hoja con "Llamar al mozo / Pedir la cuenta"
  metodo: null,        // efectivo | yape | tarjeta
  avisos: {},          // { mozo: hora, cuenta: hora } para mostrar "ya avisamos"
  estrellas: 0,
  enviando: false,
  selloVisto: ''
};

const CLAVE = () => `cartaqr:${slug}:${S.mesa ? S.mesa.numero : 'x'}`;
// Lo guardado se comparte entre pestañas del mismo celular. Antes, una pestaña vieja guardaba
// su lista encima y borraba el pedido que se hizo en otra pestaña. Ahora siempre se juntan.
function leerGuardado() {
  try {
    const d = JSON.parse(localStorage.getItem(CLAVE()) || 'null');
    if (!d || Date.now() - d.t > 12 * 3600 * 1000) return null;
    return d;
  } catch (_) { return null; }
}
// Junta los pedidos de esta pestaña con los de las otras (sin repetir y sin revivir los que se olvidaron)
function juntarPedidos(d) {
  if (!d) return false;
  const olvidados = new Set([...(S.olvidados || []), ...(d.olvidados || [])]);
  S.olvidados = [...olvidados];
  const antes = S.pedidos.join();
  S.pedidos = [...new Set([...S.pedidos, ...(d.pedidos || [])])].filter((id) => !olvidados.has(id));
  return S.pedidos.join() !== antes;
}
function guardar() {
  const d = leerGuardado();
  juntarPedidos(d);
  // En modo incógnito de algunos celulares localStorage falla: la carta sigue funcionando igual
  try { localStorage.setItem(CLAVE(), JSON.stringify({ carrito: S.carrito, pedidos: S.pedidos, olvidados: (S.olvidados || []).slice(-50), avisos: S.avisos, t: Date.now() })); } catch (_) { /* nada */ }
}
function recuperar() {
  const d = leerGuardado();
  if (!d) { try { localStorage.removeItem(CLAVE()); } catch (_) { /* nada */ } return; }
  S.carrito = (d.carrito || []).map((c) => ({ tamano: 'normal', ...c }));
  S.olvidados = d.olvidados || [];
  S.pedidos = (d.pedidos || []).filter((id) => !S.olvidados.includes(id));
  S.avisos = d.avisos || {};
}
// Si en otra pestaña se hace un pedido, esta se entera al toque
window.addEventListener('storage', async (e) => {
  if (e.key !== CLAVE() || !S.local) return;
  const d = leerGuardado();
  if (d && d.carrito && !S.editando) S.carrito = d.carrito;
  if (juntarPedidos(d)) await refrescarPedidos();
  if (!S.sel && !S.menuMozo && !S.confirmarCancelar && S.pantalla !== 'carrito') render();
});

const platoPorId = (id) => S.platos.find((p) => p.id === id);
const catDe = (p) => S.categorias.find((c) => c.id === p.categoria_id);
const bebida = (p) => esBebida(p, S.categorias);
const precioDe = (p, tamano) => Number(tamano === 'grande' && p.precio_grande ? p.precio_grande : p.precio);
const etiquetas = (txt) => String(txt || '').split(',').map((x) => x.trim()).filter(Boolean);
// Precio corto para la portada: "S/ 32" o "S/ 32.50"
const precioCorto = (n) => 'S/ ' + (Number(n) % 1 ? Number(n).toFixed(2) : Number(n));

// Pizzas para la portada (lo que no es bebida)
const destacados = () => S.platos.filter((p) => !bebida(p)).slice(0, 6);

// ---------- 3. Cargar datos ----------
async function iniciar() {
  try {
    await cargarCarta();
  } catch (err) {
    console.error(err);
    app.innerHTML = `<div class="vacio-total"><h1>No pudimos cargar la carta</h1>
      <p>${esc(mensajeError(err))}</p>
      <button class="btn btn-primario" onclick="location.reload()">Intentar de nuevo</button></div>`;
  }
}

async function cargarCarta() {
  if (!slug) {
    app.innerHTML = `<div class="vacio-total"><h1>Carta digital</h1>
      <p>Escanea el código QR de tu mesa para ver la carta.</p>
      ${location.protocol === 'file:' ? '<a class="btn btn-primario" href="index.html?local=lo-de-moni&mesa=1">Probar la carta demo (mesa 1)</a>' : ''}</div>`;
    return;
  }
  const { data: local, error } = await db.from('locales').select('*').eq('slug', slug).maybeSingle();
  if (error) throw error;
  if (!local) {
    app.innerHTML = `<div class="vacio-total"><h1>No encontramos este local</h1><p>Revisa el código QR o pregunta al mozo.</p></div>`;
    return;
  }
  S.local = local;
  document.title = local.nombre + ' · Carta';

  const [cats, platos, mesa] = await Promise.all([
    db.from('categorias').select('*').eq('local_id', local.id).order('orden').order('nombre'),
    // Los agotados (disponible = false) no llegan al cliente: las reglas de Supabase los ocultan
    db.from('platos').select('*').eq('local_id', local.id).order('orden').order('nombre'),
    mesaNum ? db.from('mesas').select('id, numero').eq('local_id', local.id).eq('numero', mesaNum).maybeSingle() : Promise.resolve({ data: null })
  ]);
  if (cats.error || platos.error) throw cats.error || platos.error;
  S.categorias = (cats.data || []).filter((c) => (platos.data || []).some((p) => p.categoria_id === c.id));
  S.platos = platos.data || [];
  S.mesa = mesa.data || null;
  S.cat = null;        // null = se ven todas las categorías

  recuperar();
  // Si algo del carrito guardado se agotó o se borró, se saca (si no, el contador no cuadra y el envío falla)
  const antes = S.carrito.length;
  S.carrito = S.carrito.filter((c) => platoPorId(c.plato_id));
  if (S.carrito.length < antes) { guardar(); toast('Algo de tu pedido se agotó y lo quitamos', 4000); }
  await refrescarPedidos();
  render();
  // Revisa el estado del pedido cada 5 segundos (el cliente no tiene cuenta, por eso no usa "tiempo real")
  setInterval(async () => {
    if ((S.mesa || pedidosActivos().length) && !refrescarPedidos.ocupado) {
      const antes = JSON.stringify(pedidosActivos());
      await refrescarPedidos();
      // Solo redibuja si el pedido cambió (si no, la pizza que gira saltaba cada 5 segundos)
      if (JSON.stringify(pedidosActivos()) === antes) return;
      if (['pedido', 'pago'].includes(S.pantalla) || (S.pantalla === 'carta' && !S.sel && !S.menuMozo && !S.confirmarCancelar)) render();
    }
  }, 5000);
}

async function refrescarPedidos() {
  refrescarPedidos.ocupado = true;
  juntarPedidos(leerGuardado());
  const borrados = new Set();
  try {
    for (const id of S.pedidos) {
      const { data, error } = await db.rpc('ver_pedido', { p_pedido_id: id });
      if (data) S.datosPedidos[id] = data;
      else if (!error) borrados.add(id); // solo se olvida si Supabase dice que no existe (no por falta de internet)
    }
    // Todos los pedidos abiertos de la mesa, aunque se hayan hecho desde otro celular:
    // así el cliente ve lo mismo que la cocina y la caja
    if (S.mesa && verMesa.hay !== false) await verMesa();
  } catch (_) { /* sin internet: se reintenta en 5 s */ }
  refrescarPedidos.ocupado = false;
  if (borrados.size) S.olvidados = [...(S.olvidados || []), ...borrados];
  S.pedidos = S.pedidos.filter((id) => !borrados.has(id));
  guardar();
}

// Pedidos de la mesa hechos desde OTROS celulares. Llegan sin su código interno (id):
// así nadie puede cambiar ni cancelar el pedido de otro. Solo traen su número visible (igual al de la cocina).
async function verMesa() {
  const { data, error } = await db.rpc('ver_mesa', { p_mesa_id: S.mesa.id, p_mios: S.pedidos });
  if (error) {
    // Si aún no se instaló la función en Supabase, la carta sigue como antes (solo los pedidos de este celular)
    if (/ver_mesa|PGRST202|does not exist|schema cache/i.test(error.message + error.code)) verMesa.hay = false;
    return;
  }
  S.deMesa = (Array.isArray(data) ? data : []).filter((p) => p && !p.id && ESTADOS[p.estado]);
}
// Un pedido es de este celular si tiene su código interno (los de otros celulares llegan sin él)
const esMio = (p) => !!(p && p.id);
const numDe = (p) => p.num ?? numPedido(p.id);
const claveDe = (p) => p.id || 'mesa-' + p.num + '-' + p.created_at;
// Pedidos que todavía no llegan a la mesa (para avisar cuando hay más de uno en camino)
const enCurso = () => pedidosActivos().filter((p) => ['nuevo', 'preparando', 'listo'].includes(p.estado));
// Mi pedido que la cocina todavía NO empezó: lo nuevo se le suma (una sola comanda en cocina).
// Si algún plato de ese pedido ya no está en la carta, no se mezcla (para no perderlo) y va como pedido aparte.
function pedidoParaSumar() {
  const p = pedidosActivos().filter((x) => esMio(x) && x.estado === 'nuevo').pop();
  if (!p || !(p.items || []).length || !p.items.every((i) => i.plato_id && platoPorId(i.plato_id))) return null;
  return p;
}
// Ordenados del más antiguo al más nuevo (como en la cocina)
const pedidosActivos = () => [...S.pedidos.map((id) => S.datosPedidos[id]), ...(S.deMesa || [])].filter((p) => p && p.estado !== 'cancelado' && ESTADOS[p.estado])
  .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
const ultimoPedido = () => { const a = pedidosActivos(); return a[a.length - 1] || null; };
const totalCuenta = () => pedidosActivos().filter((p) => p.estado !== 'pagado').reduce((a, x) => a + Number(x.total), 0);

// ---------- 4. Estados del pedido ----------
const ESTADOS = {
  nuevo: { sello: 'Recibido', color: '', texto: 'La cocina ya tiene tu pedido. Mientras no lo empiecen, puedes cambiarlo o cancelarlo abajo.', paso: 0 },
  preparando: { sello: 'En el horno', color: 'rojo', texto: 'Tu pizza está en el horno. Suele tardar entre 10 y 15 minutos.', paso: 1 },
  listo: { sello: 'Listo', color: 'verde', texto: 'Tu pedido está listo y va camino a tu mesa.', paso: 2 },
  entregado: { sello: 'Servido', color: 'verde', texto: '¡Buen provecho! Cuando termines, pide la cuenta desde aquí.', paso: 3 },
  pagado: { sello: 'Pagado', color: 'verde', texto: '¡Gracias por tu visita! Vuelve pronto.', paso: 3 },
  cancelado: { sello: 'Anulado', color: 'gris', texto: 'Este pedido fue cancelado.', paso: -1 }
};
const METODOS = { efectivo: 'Efectivo', yape: 'Yape o Plin', tarjeta: 'Tarjeta' };

// ---------- 5. Dibujar ----------
function render() {
  const f = document.activeElement;
  const foco = f && f.dataset && f.dataset.acc ? `[data-acc="${f.dataset.acc}"]${f.dataset.id ? `[data-id="${f.dataset.id}"]` : ''}${f.dataset.i ? `[data-i="${f.dataset.i}"]` : ''}${f.dataset.t ? `[data-t="${f.dataset.t}"]` : ''}` : null;
  pintar();
  if (foco) app.querySelector(foco)?.focus({ preventScroll: true });
}

function pintar() {
  const p = S.pantalla;
  const html = { carta: vistaCarta, carrito: vistaCarrito, pedido: vistaPedido, pago: vistaPago, resena: vistaResena, cancelado: vistaCancelado }[p]();
  const nuevaPantalla = S.pantallaAntes !== p;
  S.pantallaAntes = p;
  app.innerHTML = barraNav() + html
    + (p === 'carta' ? barraPedido() : '')
    + (S.mesa && ['carta', 'pedido'].includes(p) ? botonMozo() : '')
    + (S.sel ? fichaPlato() : '')
    + (S.menuMozo ? hojaMozo() : '')
    + (S.confirmarCancelar ? modalCancelar() : '');
  document.body.classList.toggle('sin-scroll', !!(S.sel || S.menuMozo || S.confirmarCancelar));
  // La tabla gira desde donde estaba hasta su nueva posición
  const tabla = $('.pizza-gira');
  if (tabla && S.giroAntes !== S.giro) requestAnimationFrame(() => requestAnimationFrame(() => { tabla.style.transform = `rotate(${S.giro}deg)`; S.giroAntes = S.giro; }));
  S.cambioPizza = false;
  S.hojaNueva = false;
  $('.pagina')?.classList.toggle('entra', nuevaPantalla);
  const barra = $('.flotante');
  const tipo = barra ? barra.className : '';
  if (barra && tipo !== S.barraVista) barra.classList.add('aparece');
  S.barraVista = tipo.replace(' aparece', '');
  // La primera vez, la carta aparece de a poco
  if (!render.yaEntro && p === 'carta') { render.yaEntro = true; document.body.classList.add('entrada'); setTimeout(() => document.body.classList.remove('entrada'), 1600); }
}

const cuentaCarrito = () => S.carrito.reduce((a, c) => a + c.cantidad, 0);

function barraNav() {
  const L = S.local;
  const enCarta = S.pantalla === 'carta';
  return `<header class="nav"><div class="contenedor">
    ${enCarta ? '' : `<button class="btn-icono" data-acc="volver" aria-label="Volver">${ICONOS.atras}</button>`}
    <a class="marca" href="#" data-acc="ir" data-p="carta">
      <span class="marca-logo">${L.logo_url ? `<img src="${esc(L.logo_url)}" alt="">` : ICONOS.pizza}</span>
      <span><b>${esc(L.nombre)}</b><small>Pizza al horno</small></span></a>
    <span class="nav-der">
      ${S.mesa ? `<span class="pastilla pastilla-mesa" aria-label="Estás en la mesa ${S.mesa.numero}">Mesa <b>${S.mesa.numero}</b></span>` : ''}
      ${pastillaPedido()}
    </span>
  </div></header>`;
}

// Pastilla de arriba: cuántas cosas hay en el carrito, o cómo va el pedido enviado
function pastillaPedido() {
  const n = cuentaCarrito();
  const ult = ultimoPedido();
  if (!n && enCurso().length > 1) {
    return `<button class="pastilla pastilla-pedido estado-ambar" data-acc="ir" data-p="pedido"><span class="punto"></span>${enCurso().length} en curso</button>`;
  }
  if (!n && ult && ult.estado !== 'pagado') {
    const E = ESTADOS[ult.estado];
    return `<button class="pastilla pastilla-pedido estado-${E.color || 'ambar'}" data-acc="ir" data-p="pedido"><span class="punto"></span>${E.sello}</button>`;
  }
  if (!n) return '';
  return `<button class="pastilla pastilla-pedido" data-acc="ir" data-p="carrito" aria-label="Ver mi pedido, ${n} productos">Pedido <i>${n}</i></button>`;
}

// Portada: la pizza destacada girando sobre su tabla
function portada() {
  const lista = destacados();
  if (!lista.length) return '';
  const i = S.destacado % lista.length;
  const d = lista[i];
  const anillo = `${S.local.nombre} · horno a leña · masa de 48 horas · `.toUpperCase();
  return `<section class="horno" aria-label="Pizzas destacadas">
    <div class="contenedor horno-grid">
      <div class="horno-texto ${S.cambioPizza ? 'cambia' : ''}" aria-live="polite">
        <p class="kicker"><span>${pad2(i + 1)}</span><i></i><span>${pad2(lista.length)}</span></p>
        <h1 class="horno-nombre">${esc(d.nombre)}</h1>
        ${d.descripcion ? `<p class="horno-desc">${esc(d.descripcion)}</p>` : ''}
        <div class="tags">${etiquetas(d.ingredientes).slice(0, 5).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
        <div class="horno-accion">
          <span class="horno-precio">${precioCorto(d.precio)}${d.precio_grande ? `<small>grande ${precioCorto(d.precio_grande)}</small>` : ''}</span>
          <button class="btn btn-primario" data-acc="abrir" data-id="${d.id}">Ver y pedir</button>
        </div>
        <div class="horno-nav">
          <button class="flecha" data-acc="anterior" aria-label="Pizza anterior">${ICONOS.atras}</button>
          <span class="puntitos">${lista.map((_, k) => `<button data-acc="ira" data-n="${k}" class="${k === i ? 'activo' : ''}" aria-label="Ver pizza ${k + 1}"></button>`).join('')}</span>
          <button class="flecha der" data-acc="siguiente" aria-label="Pizza siguiente">${ICONOS.atras}</button>
        </div>
      </div>
      <div class="tabla-wrap-pizza">
        <div class="tabla">
          <svg class="anillo" viewBox="0 0 400 400" aria-hidden="true"><defs><path id="circ" d="M200,200 m-176,0 a176,176 0 1,1 352,0 a176,176 0 1,1 -352,0"/></defs>
            <text><textPath href="#circ" textLength="1100">${esc(anillo)}</textPath></text></svg>
          <div class="pizza-gira" style="transform:rotate(${S.giroAntes}deg)"><div class="pizza-lenta">${dibujoPlato(d, S.categorias)}</div></div>
        </div>
      </div>
    </div>
  </section>`;
}

function filaPlato(d, k = 0) {
  const lleva = S.carrito.filter((c) => c.plato_id === d.id).reduce((a, c) => a + c.cantidad, 0);
  return `<button type="button" class="item" data-acc="abrir" data-id="${d.id}" style="--i:${k}">
    <span class="item-foto ${bebida(d) ? 'es-bebida' : ''}">${dibujoPlato(d, S.categorias)}</span>
    <span class="item-cuerpo">
      <span class="item-nombre">${esc(d.nombre)}</span>
      ${d.ingredientes ? `<span class="item-ing">${esc(etiquetas(d.ingredientes).join(' · '))}</span>` : d.descripcion ? `<span class="item-ing">${esc(d.descripcion)}</span>` : ''}
    </span>
    <span class="item-precio">${precioCorto(d.precio)}</span>
    <span class="item-mas ${lleva ? 'lleva' : ''}" aria-hidden="true">${lleva ? lleva : ICONOS.mas}</span>
    ${lleva ? `<span class="oculto-visual">, llevas ${lleva}</span>` : ''}
  </button>`;
}

// Filtros de categorías: todos se acomodan en filas (nada se arrastra).
// En el celular se ven 5 + "+N más" para que no ocupen media pantalla.
const FILTROS_VISIBLES = 5;
function filtros() {
  const lista = [{ id: '', nombre: 'Todas' }, ...S.categorias];
  // Si la categoría elegida estaba escondida, toma el último lugar visible (siempre 3 filas)
  const iSel = lista.findIndex((c) => c.id === (S.cat || ''));
  const tope = iSel >= FILTROS_VISIBLES ? FILTROS_VISIBLES - 1 : FILTROS_VISIBLES;
  const extra = (c, i) => i >= tope && i !== iSel;
  const nExtra = lista.filter(extra).length;
  return `<nav class="tabs ${S.verFiltros ? 'abiertas' : ''}" aria-label="Filtrar por categoría">${lista.map((c, i) => `<button type="button" class="tab ${(S.cat || '') === c.id ? 'activo' : ''} ${extra(c, i) ? 'extra' : ''}" data-acc="cat" data-id="${c.id}" aria-pressed="${(S.cat || '') === c.id}">${esc(c.nombre)}</button>`).join('')}${nExtra ? `<button type="button" class="tab tab-mas" data-acc="masfiltros" aria-expanded="${!!S.verFiltros}">${S.verFiltros ? 'Ver menos' : '+' + nExtra + ' más'}</button>` : ''}</nav>`;
}

function vistaCarta() {
  if (!S.platos.length) return `<div class="vacio-total"><h1>La carta está vacía</h1><p>Vuelve en un ratito.</p></div>`;
  return `${portada()}
    <main class="carta contenedor" id="carta">
      ${S.mesa ? '' : mesaNum ? `<p class="aviso aviso-mesa">${ICONOS.alerta}<span>La mesa ${esc(String(mesaNum))} no existe en este local. <b>Pide ayuda al mozo para hacer tu pedido.</b></span></p>` : `<p class="aviso aviso-mesa">${ICONOS.campana}<span>Estás viendo la carta. <b>Para pedir, escanea el QR de tu mesa.</b></span></p>`}
      <h2 class="titulo-carta">La carta</h2>
      ${filtros()}
      <div class="columnas ${S.cat ? 'filtrada' : ''}">${S.categorias.map((c) => `<section class="seccion" id="cat-${c.id}" aria-labelledby="t-${c.id}" ${S.cat && S.cat !== c.id ? 'hidden' : ''}>
        <h3 id="t-${c.id}" class="seccion-titulo">${esc(c.nombre)}<span>${S.platos.filter((p) => p.categoria_id === c.id).length}</span></h3>
        <div class="lista">${S.platos.filter((p) => p.categoria_id === c.id).map((d, k) => filaPlato(d, k)).join('')}</div></section>`).join('')}</div>
    </main>`;
}

// Ficha del plato (hoja que sube desde abajo)
function fichaPlato() {
  const d = S.sel;
  const puedeGrande = !!d.precio_grande;
  const total = precioDe(d, S.tamano) * S.cant;
  return `<div class="hoja-fondo ${S.hojaNueva ? 'abre' : ''}" data-acc="cerrarFicha"><div class="hoja ficha" role="dialog" aria-modal="true" aria-labelledby="t-ficha" data-dentro>
    <button class="cerrar" data-acc="cerrarFicha" aria-label="Cerrar">×</button>
    <div class="ficha-foto ${bebida(d) ? 'es-bebida' : ''}"><div class="tabla mini">${dibujoPlato(d, S.categorias)}</div></div>
    <div class="ficha-info">
      <h2 id="t-ficha">${esc(d.nombre)}</h2>
      ${d.descripcion ? `<p class="ficha-desc">${esc(d.descripcion)}</p>` : ''}
      ${puedeGrande ? `<div class="tamanos" role="radiogroup" aria-label="Elige el tamaño">
        ${[['normal', 'Normal', '30 cm · 2 personas', d.precio], ['grande', 'Grande', '40 cm · 3 a 4 personas', d.precio_grande]].map(([v, t, cm, pr]) => `<button type="button" role="radio" aria-checked="${S.tamano === v}" class="tamano ${S.tamano === v ? 'activo' : ''}" data-acc="tamano" data-t="${v}">
          <span class="tam-circulo ${v}" aria-hidden="true"></span><b>${t}</b><span>${cm}</span><span class="pr">${precioCorto(pr)}</span></button>`).join('')}</div>`
        : `<p class="ficha-precio">${precioCorto(d.precio)}</p>`}
      ${d.ingredientes ? `<p class="ficha-ing"><b>Lleva:</b> ${esc(etiquetas(d.ingredientes).join(', '))}</p>` : ''}
      ${d.alergenos ? `<p class="ficha-alerg">${ICONOS.alerta}<span><b>Alérgenos:</b> ${esc(etiquetas(d.alergenos).join(', '))}</span></p>` : ''}
      <label class="campo">Nota para la cocina <span class="ayuda">Opcional</span>
        <textarea id="nota" rows="2" maxlength="300" placeholder="Ej: sin cebolla, bien cocida">${esc(S.nota)}</textarea></label>
      <div class="ficha-pie">
        <div class="contador"><button type="button" data-acc="menos" aria-label="Quitar uno">−</button>
          <span aria-live="polite">${S.cant}</span><button type="button" data-acc="mas1" aria-label="Agregar uno">+</button></div>
        <button class="btn btn-primario btn-grande" data-acc="agregar" ${S.mesa ? '' : 'disabled'}>
          ${S.mesa ? `Añadir · ${soles(total)}` : 'Escanea el QR de tu mesa para pedir'}</button>
      </div>
    </div>
  </div></div>`;
}

function barraPedido() {
  const cuenta = cuentaCarrito();
  const ult = ultimoPedido();
  if (cuenta > 0) {
    return `<div class="barra-abajo"><button class="flotante" data-acc="ir" data-p="carrito">
      <i>${cuenta}</i><span><b>${S.editando ? 'Volver a mi pedido' : 'Ver mi pedido'}</b><small>${cuenta === 1 ? '1 producto' : cuenta + ' productos'}</small></span>
      <strong>${soles(totalCarrito())}</strong></button></div>`;
  }
  if (enCurso().length > 1) {
    return `<div class="barra-abajo"><button class="flotante claro" data-acc="ir" data-p="pedido">
      <span><b>${enCurso().length} pedidos en camino</b><small>Toca para ver cómo va cada uno</small></span><span class="sello">${enCurso().map((p) => ESTADOS[p.estado].sello).join(' · ')}</span></button></div>`;
  }
  if (ult) {
    const E = ESTADOS[ult.estado];
    return `<div class="barra-abajo"><button class="flotante claro" data-acc="ir" data-p="pedido">
      <span><b>Pedido N° ${numDe(ult)}</b><small>Toca para ver cómo va</small></span><span class="sello ${E.color}">${E.sello}</span></button></div>`;
  }
  return '';
}

// Botón de la campanita (llamar al mozo / pedir la cuenta)
function botonMozo() {
  const hay = S.avisos.mozo || S.avisos.cuenta;
  return `<button class="campana ${hay ? 'avisado' : ''}" data-acc="mozo" aria-label="Llamar al mozo o pedir la cuenta">${ICONOS.campana}</button>`;
}

function hojaMozo() {
  const total = totalCuenta();
  const ok = (t) => S.avisos[t] ? `<span class="ok">${ICONOS.checkChico} Avisamos a las ${hora(S.avisos[t])}</span>` : '';
  return `<div class="hoja-fondo ${S.hojaNueva ? 'abre' : ''}" data-acc="cerrarMozo"><div class="hoja mozo" role="dialog" aria-modal="true" aria-labelledby="t-mozo" data-dentro>
    <button class="cerrar" data-acc="cerrarMozo" aria-label="Cerrar">×</button>
    <p class="kicker rojo">Mesa ${S.mesa.numero}</p>
    <h2 id="t-mozo">¿En qué te ayudamos?</h2>
    <button class="opcion" data-acc="llamar" data-t="mozo">${ICONOS.campana}<span><b>Llamar al mozo</b><small>Se acerca a tu mesa</small></span>${ok('mozo')}</button>
    <button class="opcion" data-acc="ir" data-p="pago" ${total ? '' : 'disabled'}>${ICONOS.recibo}<span><b>Pedir la cuenta</b><small>${total ? `Total ${soles(total)} · eliges cómo pagar` : 'Primero haz tu pedido'}</small></span>${ok('cuenta')}</button>
  </div></div>`;
}

const totalCarrito = () => S.carrito.reduce((a, c) => { const p = platoPorId(c.plato_id); return a + c.cantidad * (p ? precioDe(p, c.tamano) : 0); }, 0);
const nombreLinea = (p, tamano) => esc(p.nombre) + (tamano === 'grande' ? ' <em>grande</em>' : '');

function vistaCarrito() {
  const cuenta = cuentaCarrito();
  const renglones = S.carrito.map((c, i) => {
    const d = platoPorId(c.plato_id);
    if (!d) return '';
    return `<li class="renglon">
      <span class="item-foto chico ${bebida(d) ? 'es-bebida' : ''}">${dibujoPlato(d, S.categorias)}</span>
      <span class="r-cuerpo"><span class="nombre">${nombreLinea(d, c.tamano)}</span>
        ${c.nota ? `<span class="nota">“${esc(c.nota)}”</span>` : ''}
        <span class="controles"><span class="contador chico"><button type="button" data-acc="cmenos" data-i="${i}" aria-label="Quitar uno de ${esc(d.nombre)}">−</button>
          <span>${c.cantidad}</span><button type="button" data-acc="cmas" data-i="${i}" aria-label="Agregar uno de ${esc(d.nombre)}">+</button></span>
          <button type="button" class="btn btn-texto btn-chico" data-acc="quitar" data-i="${i}">Quitar</button></span></span>
      <span class="precio">${soles(c.cantidad * precioDe(d, c.tamano))}</span></li>`;
  }).join('');
  return `<main class="contenedor angosto pagina">
    <p class="kicker rojo">${S.mesa ? 'Mesa ' + S.mesa.numero : 'Tu pedido'}</p>
    <h1 class="titulo-pagina">${S.editando ? 'Cambiar mi pedido' : 'Tu pedido'}</h1>
    ${S.editando ? `<p class="aviso">Estás cambiando el pedido N° ${numPedido(S.editando)}. La cocina todavía no lo empezó.</p>` : ''}
    ${!S.editando && cuenta && pedidoParaSumar() ? `<p class="aviso ok">${ICONOS.checkChico}<span>Tu pedido N° ${numDe(pedidoParaSumar())} aún no entra al horno: esto se le suma y la cocina lo prepara todo junto.</span></p>` : ''}
    ${cuenta ? `<div class="panel"><ul class="lineas">${renglones}</ul>
        <div class="comanda-total"><span>Total</span><span>${soles(totalCarrito())}</span></div></div>`
      : `<p class="vacio">Todavía no agregaste nada. <a href="#" data-acc="ir" data-p="carta">Ver la carta</a></p>`}
    <a href="#" class="enlace" data-acc="ir" data-p="carta">+ Agregar más</a>
    <label class="campo">Nota para todo el pedido <span class="ayuda">Opcional. Ej: traer las bebidas primero</span>
      <input id="notaPedido" maxlength="500" value="${esc(S.notaPedido)}"></label>
    <button class="btn btn-primario btn-grande" data-acc="enviar" ${cuenta && !S.enviando ? '' : 'disabled'}>
      ${S.enviando ? 'Enviando…' : S.editando ? 'Guardar cambios' : pedidoParaSumar() ? 'Sumar a mi pedido N° ' + numDe(pedidoParaSumar()) : 'Enviar a cocina'}</button>
    <p class="pequeno texto-gris centro">Llega directo a la cocina con tu número de mesa. Pagas al final.</p>
  </main>`;
}

function vistaPedido() {
  const p = ultimoPedido();
  if (!p) return `<div class="vacio-total"><p>No tienes pedidos activos.</p><button class="btn btn-primario" data-acc="ir" data-p="carta">Ver la carta</button></div>`;
  const E = ESTADOS[p.estado];
  const animar = S.selloVisto !== claveDe(p) + p.estado;
  S.selloVisto = claveDe(p) + p.estado;
  const pasos = ['Recibido', 'En el horno', 'Listo', 'Servido'].map((t, i) => `<li class="${i < E.paso ? 'hecho' : i === E.paso ? 'aqui' : ''}"${i === E.paso ? ' aria-current="step"' : ''}><span>${t}</span></li>`).join('');
  const activos = pedidosActivos();
  const total = activos.reduce((a, x) => a + Number(x.total), 0);
  const puedePagar = totalCuenta() > 0;
  return `<main class="contenedor medio pagina"><div class="estado-zona">
    <section class="panel estado-sello" aria-live="polite">
      <p class="kicker">Pedido N° ${numDe(p)} · Mesa ${p.mesa ?? ''} · ${hora(p.created_at)}</p>
      <span class="estado-grande ${E.color} ${animar ? 'nuevo-sello' : ''}">${E.sello}</span>
      <p class="estado-texto">${E.texto}</p>
      <ol class="pasos" aria-label="Avance del pedido">${pasos}</ol>
      ${enCurso().length > 1 ? `<div class="en-curso"><b>${enCurso().length} pedidos en camino:</b>${enCurso().map((x) => `<span>N° ${numDe(x)} <span class="sello ${ESTADOS[x.estado].color}">${ESTADOS[x.estado].sello}</span></span>`).join('')}</div>` : ''}
      ${puedePagar ? `<button class="btn ${p.estado === 'nuevo' ? 'btn-borde' : 'btn-primario'} btn-grande" data-acc="ir" data-p="pago">Pedir la cuenta</button>` : ''}
      ${p.estado === 'pagado' ? `<button class="btn btn-primario btn-grande" data-acc="ir" data-p="resena">Calificar mi visita</button>` : ''}
    </section>
    <section class="panel">
      <div class="panel-cab"><h2>Cuenta de la mesa</h2><span class="pastilla">${activos.length === 1 ? '1 pedido' : activos.length + ' pedidos'}</span></div>
      ${activos.map((x) => { const Ex = ESTADOS[x.estado]; return `<div class="grupo-pedido">
        <p class="grupo-cab"><b>Pedido N° ${numDe(x)}</b><span>${hora(x.created_at)}${esMio(x) ? '' : ' · otro celular'}</span><span class="sello ${Ex.color}">${Ex.sello}</span></p>
        <ul class="lineas">${(x.items || []).map((o) => `<li class="renglon simple"><span class="cant">${o.cantidad}</span><span class="r-cuerpo"><span class="nombre">${esc(o.nombre)}</span>${o.nota ? `<span class="nota">“${esc(o.nota)}”</span>` : ''}</span><span class="precio">${soles(o.cantidad * o.precio_unitario)}</span></li>`).join('')}</ul>
        ${x.nota ? `<p class="grupo-nota">Nota: ${esc(x.nota)}</p>` : ''}
        ${x.estado === 'nuevo' && esMio(x) ? `<div class="fila-botones grupo-acc">
          <button class="btn btn-borde btn-chico" data-acc="editar" data-id="${x.id}">Cambiar este pedido</button>
          <button class="btn btn-peligro btn-chico" data-acc="pcancelar" data-id="${x.id}">Cancelar</button></div>` : ''}</div>`; }).join('')}
      <div class="comanda-total"><span>Total</span><span>${soles(total)}</span></div>
      <a href="#" class="enlace" data-acc="ir" data-p="carta">+ Pedir algo más</a>
    </section>
  </div></main>`;
}

function vistaPago() {
  const total = totalCuenta();
  const L = S.local;
  return `<main class="contenedor angosto pagina">
    <p class="kicker rojo">Mesa ${S.mesa?.numero ?? ''}</p>
    <h1 class="titulo-pagina">Pedir la cuenta</h1>
    <div class="panel centro"><p class="kicker">Total a pagar</p><p class="pago-total">${soles(total)}</p></div>
    ${enCurso().length ? `<p class="aviso">${ICONOS.alerta}<span>Ojo: ${enCurso().length === 1 ? 'tienes 1 pedido que todavía no llega' : 'tienes ' + enCurso().length + ' pedidos que todavía no llegan'} a tu mesa. Igual puedes pedir la cuenta.</span></p>` : ''}
    <p class="kicker">¿Cómo vas a pagar?</p>
    <div class="metodos grande">${Object.entries(METODOS).map(([k, t]) => `<button class="metodo ${S.metodo === k ? 'activo' : ''}" data-acc="metodo" data-m="${k}" aria-pressed="${S.metodo === k}">${ICONOS['pago_' + k]}${t}</button>`).join('')}</div>
    ${S.metodo === 'yape' && L.qr_yape_url ? `<div class="panel centro qr-pago"><img src="${esc(L.qr_yape_url)}" alt="Código QR para pagar a ${esc(L.nombre)}"><p>Escanea y paga ${soles(total)}. Luego muestra la constancia al mozo.</p></div>` : ''}
    ${S.metodo === 'yape' && !L.qr_yape_url ? `<p class="aviso">El mozo te acerca el QR de Yape o Plin a la mesa.</p>` : ''}
    ${S.metodo === 'tarjeta' ? `<p class="aviso">El mozo te acerca el POS a la mesa.</p>` : ''}
    ${S.avisos.cuenta ? `<p class="aviso ok">${ICONOS.checkChico} Ya pedimos tu cuenta (${hora(S.avisos.cuenta)}). El mozo viene en un momento.</p>` : ''}
    <button class="btn btn-primario btn-grande" data-acc="llamar" data-t="cuenta" ${S.metodo ? '' : 'disabled'}>${S.avisos.cuenta ? 'Avisar otra vez' : 'Pedir la cuenta'}</button>
    ${S.avisos.cuenta ? `<button class="btn btn-borde btn-grande" data-acc="pague">Ya pagué</button>` : ''}
  </main>`;
}

function vistaResena() {
  const n = S.estrellas;
  const link = S.local.link_resena_google;
  return `<main class="contenedor angosto pagina centro">
    <h1 class="titulo-pagina">¡Gracias! ¿Qué tal estuvo todo?</h1>
    <div class="estrellas" role="group" aria-label="Calificación">
      ${[1, 2, 3, 4, 5].map((i) => `<button type="button" data-acc="estrella" data-n="${i}" aria-label="${i} de 5 estrellas" aria-pressed="${i <= n}">${ICONOS.estrella(i <= n)}</button>`).join('')}
    </div>
    ${n >= 4 && link ? `<p class="texto-gris">¿Nos ayudas contándolo en Google? Te toma un minuto.</p>
      <a class="btn btn-primario btn-grande" href="${esc(link)}" target="_blank" rel="noopener">Dejar reseña en Google</a>` : ''}
    ${n >= 4 && !link ? `<p class="texto-gris">¡Nos alegra mucho! Vuelve pronto.</p>` : ''}
    ${n > 0 && n < 4 ? `<p class="texto-gris">Gracias por decírnoslo. Cuéntale al mozo qué podemos mejorar.</p>` : ''}
    <button class="btn btn-texto" data-acc="terminar">${n ? 'Terminar' : 'Ahora no'}</button>
  </main>`;
}

function vistaCancelado() {
  return `<main class="contenedor angosto pagina centro">
    <span class="estado-grande gris nuevo-sello">Anulado</span>
    <p class="texto-gris">Cancelamos tu pedido y avisamos a la cocina. No se cobra nada.</p>
    <button class="btn btn-primario" data-acc="ir" data-p="carta">Volver a la carta</button></main>`;
}

function modalCancelar() {
  return `<div class="hoja-fondo abre"><div class="hoja chica" role="dialog" aria-modal="true" aria-labelledby="t-cancelar">
    <h2 id="t-cancelar">¿Cancelar tu pedido?</h2>
    <p class="texto-gris">La cocina todavía no lo empezó, así que no se cobra nada.</p>
    <button class="btn btn-rojo btn-grande" data-acc="cancelar">Sí, cancelar pedido</button>
    <button class="btn btn-borde btn-grande" data-acc="mantener">No, mantenerlo</button></div></div>`;
}

// ---------- 6. Acciones ----------
app.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-acc]');
  if (!b) return;
  // Un toque dentro de la hoja no la cierra (solo el fondo o la ×)
  if (['cerrarFicha', 'cerrarMozo'].includes(b.dataset.acc) && b.classList.contains('hoja-fondo') && e.target.closest('[data-dentro]')) return;
  if (b.tagName === 'A') e.preventDefault();
  const acc = b.dataset.acc;
  const i = Number(b.dataset.i);
  const antes = S.pantalla;
  const lista = destacados();

  switch (acc) {
    case 'ir': S.pantalla = b.dataset.p; S.sel = null; S.menuMozo = false; break;
    case 'volver':
      if (S.pantalla === 'pago') S.pantalla = 'pedido';
      else if (S.pantalla === 'carrito' && S.editando) { S.editando = null; S.carrito = S.carritoAparte || []; S.carritoAparte = null; guardar(); S.pantalla = 'pedido'; }
      else S.pantalla = 'carta';
      break;
    case 'siguiente': S.destacado = (S.destacado + 1) % lista.length; S.giro += 120; S.cambioPizza = true; break;
    case 'anterior': S.destacado = (S.destacado - 1 + lista.length) % lista.length; S.giro -= 120; S.cambioPizza = true; break;
    case 'ira': { const n = Number(b.dataset.n); S.giro += (n - S.destacado) * 120; S.destacado = n; S.cambioPizza = true; break; }
    case 'masfiltros': {
      S.verFiltros = !S.verFiltros;
      $('.tabs')?.replaceWith(Object.assign(document.createElement('div'), { innerHTML: filtros() }).firstElementChild);
      $('.tab-mas')?.focus({ preventScroll: true });
      return;
    }
    case 'cat': {
      // Filtra la carta: solo se ve la categoría elegida ("Todas" muestra todo)
      S.cat = b.dataset.id || null;
      S.verFiltros = false;
      $('.tabs')?.replaceWith(Object.assign(document.createElement('div'), { innerHTML: filtros() }).firstElementChild);
      $('.columnas')?.classList.toggle('filtrada', !!S.cat);
      $$('.seccion').forEach((x) => {
        const ver = !S.cat || x.id === 'cat-' + S.cat;
        x.hidden = !ver;
        if (ver) { x.classList.remove('filtro-entra'); void x.offsetWidth; x.classList.add('filtro-entra'); }
      });
      // Si ya bajaste por la carta, vuelve al inicio de la lista para ver el resultado
      const titulo = $('.titulo-carta');
      if (titulo && titulo.getBoundingClientRect().top < 0) {
        window.scrollTo({ top: window.scrollY + titulo.getBoundingClientRect().top - 72, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
      return;
    }
    case 'abrir': S.hojaNueva = true; S.sel = platoPorId(b.dataset.id); S.cant = 1; S.nota = ''; S.tamano = 'normal'; break;
    case 'cerrarFicha': S.sel = null; break;
    case 'tamano': S.tamano = b.dataset.t; break;
    case 'mas1': S.cant = Math.min(99, S.cant + 1); break;
    case 'menos': S.cant = Math.max(1, S.cant - 1); break;
    case 'agregar': {
      const nota = S.nota.trim();
      const ya = S.carrito.find((c) => c.plato_id === S.sel.id && c.tamano === S.tamano && c.nota === nota);
      if (ya) ya.cantidad = Math.min(99, ya.cantidad + S.cant); else S.carrito.push({ plato_id: S.sel.id, tamano: S.tamano, cantidad: S.cant, nota });
      guardar();
      toast(`Agregado: ${S.cant} × ${S.sel.nombre}${S.tamano === 'grande' ? ' grande' : ''}`);
      S.sel = null;
      if (S.editando) S.pantalla = 'carrito';
      break;
    }
    case 'cmas': if (S.carrito[i].cantidad >= 99) { toast('Máximo 99 por producto'); break; } S.carrito[i].cantidad++; guardar(); break;
    case 'cmenos': S.carrito[i].cantidad--; if (S.carrito[i].cantidad < 1) S.carrito.splice(i, 1); guardar(); break;
    case 'quitar': S.carrito.splice(i, 1); guardar(); break;
    case 'enviar': await enviarPedido(); return;
    case 'editar': {
      const p = S.datosPedidos[b.dataset.id];
      if (!p) break;
      // Lo que tenías en el carrito sin enviar se guarda aparte y vuelve al terminar de editar
      if (!S.editando) S.carritoAparte = S.carrito;
      S.editando = p.id;
      S.carrito = p.items.filter((x) => x.plato_id && platoPorId(x.plato_id)).map((x) => ({
        plato_id: x.plato_id, cantidad: x.cantidad, nota: x.nota || '', tamano: / \(grande\)$/.test(x.nombre) ? 'grande' : 'normal' }));
      S.notaPedido = p.nota || '';
      S.pantalla = 'carrito';
      break;
    }
    case 'pcancelar': S.confirmarCancelar = b.dataset.id; break;
    case 'mantener': S.confirmarCancelar = null; break;
    case 'cancelar': {
      const { error } = await db.rpc('cancelar_pedido', { p_pedido_id: S.confirmarCancelar });
      S.confirmarCancelar = null;
      if (error) toast('La cocina ya empezó tu pedido, ya no se puede cancelar. Habla con el mozo.', 4500);
      await refrescarPedidos();
      if (!error) S.pantalla = 'cancelado';
      break;
    }
    case 'mozo': S.hojaNueva = true; S.menuMozo = true; break;
    case 'cerrarMozo': S.menuMozo = false; break;
    case 'metodo': S.metodo = b.dataset.m; break;
    case 'llamar': {
      const tipo = b.dataset.t;
      if (S.avisos[tipo] && Date.now() - new Date(S.avisos[tipo]) < 60000) { toast('Ya avisamos hace un momento. El mozo ya viene 🙌'); return; }
      b.disabled = true;
      const { error } = await db.rpc('llamar', { p_mesa_id: S.mesa.id, p_tipo: tipo, p_metodo: tipo === 'cuenta' ? S.metodo : null });
      if (error) { toast(mensajeError(error), 4000); b.disabled = false; return; }
      S.avisos[tipo] = new Date().toISOString(); guardar();
      toast(tipo === 'mozo' ? 'Listo, el mozo ya viene' : `Pedimos tu cuenta · ${METODOS[S.metodo]}`);
      break;
    }
    case 'pague': S.estrellas = 0; S.pantalla = 'resena'; break;
    case 'estrella': S.estrellas = Number(b.dataset.n); break;
    case 'terminar':
      // Solo olvida lo ya pagado o anulado; lo que falta pagar sigue a la vista
      S.olvidados = [...(S.olvidados || []), ...S.pedidos.filter((id) => ['pagado', 'cancelado'].includes(S.datosPedidos[id]?.estado))];
      S.pedidos = S.pedidos.filter((id) => !['pagado', 'cancelado'].includes(S.datosPedidos[id]?.estado));
      S.carrito = []; S.avisos = {}; S.metodo = null; guardar();
      S.pantalla = 'carta';
      break;
  }
  render();
  if (S.pantalla !== antes) window.scrollTo(0, 0);
});

app.addEventListener('input', (e) => {
  if (e.target.id === 'nota') S.nota = e.target.value;
  if (e.target.id === 'notaPedido') S.notaPedido = e.target.value;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && (S.sel || S.menuMozo || S.confirmarCancelar)) { S.sel = null; S.menuMozo = false; S.confirmarCancelar = null; render(); }
});

// Si el envío falla, se averigua por qué y se arregla lo que se pueda (en vez de solo mostrar un error)
async function revisarFallo(error, editando) {
  try {
    // ¿Se agotó o se borró algo? Se recarga la carta y se quita del carrito
    const { data } = await db.from('platos').select('*').eq('local_id', S.local.id).order('orden').order('nombre');
    if (data) {
      S.platos = data;
      const antes = S.carrito.length;
      S.carrito = S.carrito.filter((c) => platoPorId(c.plato_id));
      S.carrito.forEach((c) => { if (c.tamano === 'grande' && !platoPorId(c.plato_id).precio_grande) c.tamano = 'normal'; });
      guardar();
      if (S.carrito.length < antes) return toast('Algo de tu pedido se agotó y lo quitamos. Revisa y vuelve a enviar.', 5000);
    }
    // ¿La cocina empezó el pedido que estabas cambiando? Ya no se puede cambiar
    if (editando) {
      await refrescarPedidos();
      if (S.datosPedidos[editando]?.estado !== 'nuevo') {
        S.editando = null; S.carrito = S.carritoAparte || []; S.carritoAparte = null; guardar(); S.pantalla = 'pedido';
        return toast('La cocina ya empezó ese pedido, así que ya no se puede cambiar. Pide lo que falte como pedido nuevo.', 5500);
      }
    }
  } catch (_) { /* sin internet */ }
  toast(mensajeError(error) + ' Tu pedido sigue aquí, vuelve a intentar.', 5000);
}

async function enviarPedido() {
  if (!S.mesa || !S.carrito.length || S.enviando) return;
  S.enviando = true; render();
  const items = S.carrito.map((c) => ({ plato_id: c.plato_id, cantidad: c.cantidad, tamano: c.tamano || 'normal', nota: c.nota || null }));
  const nota = S.notaPedido.trim() || null;
  const editando = S.editando;
  let error, sumado = null;
  try {
    if (editando) {
      ({ error } = await db.rpc('actualizar_pedido', { p_pedido_id: editando, p_items: items, p_nota: nota }));
    } else {
      // ¿Tengo un pedido que la cocina aún no empezó? Lo nuevo se le suma (una sola comanda).
      const pend = pedidoParaSumar();
      if (pend) {
        const juntos = [];
        const sumar = (x) => {
          const ya = juntos.find((j) => j.plato_id === x.plato_id && j.tamano === x.tamano && (j.nota || '') === (x.nota || ''));
          if (ya) ya.cantidad += x.cantidad; else juntos.push({ ...x });
        };
        pend.items.forEach((i) => sumar({ plato_id: i.plato_id, cantidad: i.cantidad, tamano: / \(grande\)$/.test(i.nombre) ? 'grande' : 'normal', nota: i.nota || null }));
        items.forEach(sumar);
        const notaJunta = [pend.nota, nota].filter(Boolean).join(' · ') || null;
        const r = await db.rpc('actualizar_pedido', { p_pedido_id: pend.id, p_items: juntos, p_nota: notaJunta });
        if (!r.error) sumado = pend;
        // Si justo la cocina lo empezó (ya no se puede cambiar), va como pedido aparte
      }
      if (!sumado) {
        const r = await db.rpc('crear_pedido', { p_mesa_id: S.mesa.id, p_items: items, p_nota: nota });
        error = r.error;
        if (!error) S.pedidos.push(r.data);
      }
    }
  } catch (err) { error = err; }
  S.enviando = false;
  if (error) { await revisarFallo(error, editando); render(); return; }
  toast(editando ? 'Cambios guardados' : sumado ? `Sumado a tu pedido N° ${numDe(sumado)}` : '¡Pedido enviado a cocina!');
  // Al terminar de editar vuelve lo que tenías en el carrito sin enviar
  S.carrito = editando ? (S.carritoAparte || []) : []; S.carritoAparte = null;
  S.notaPedido = ''; S.editando = null;
  await refrescarPedidos();
  S.pantalla = 'pedido';
  render();
  window.scrollTo(0, 0);
}

iniciar();
