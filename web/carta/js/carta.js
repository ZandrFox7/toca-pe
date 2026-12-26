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
  pegado: null,        // figurita recién agregada (se anima al pegarse)
  hojaNueva: false,    // anima la hoja solo cuando se abre, no en cada cambio
  barraVista: '',      // anima la barra de abajo solo cuando aparece o cambia de tipo
  pantallaAntes: '',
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
function guardar() {
  localStorage.setItem(CLAVE(), JSON.stringify({ carrito: S.carrito, pedidos: S.pedidos, avisos: S.avisos, t: Date.now() }));
}
function recuperar() {
  try {
    const d = JSON.parse(localStorage.getItem(CLAVE()) || 'null');
    if (!d) return;
    if (Date.now() - d.t > 12 * 3600 * 1000) return localStorage.removeItem(CLAVE());
    S.carrito = (d.carrito || []).map((c) => ({ tamano: 'normal', ...c }));
    S.pedidos = d.pedidos || [];
    S.avisos = d.avisos || {};
  } catch (_) { /* nada */ }
}

const platoPorId = (id) => S.platos.find((p) => p.id === id);
const catDe = (p) => S.categorias.find((c) => c.id === p.categoria_id);
const bebida = (p) => esBebida(p, S.categorias);
const precioDe = (p, tamano) => Number(tamano === 'grande' && p.precio_grande ? p.precio_grande : p.precio);
const etiquetas = (txt) => String(txt || '').split(',').map((x) => x.trim()).filter(Boolean);
// Precio corto: "S/ 32" o "S/ 32.50"
const precioCorto = (n) => 'S/ ' + (Number(n) % 1 ? Number(n).toFixed(2) : Number(n));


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
      ${!URL_BONITAS ? '<a class="btn btn-primario" href="index.html?local=lo-de-moni&mesa=1">Probar la carta demo (mesa 1)</a>' : ''}</div>`;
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
  S.cat = S.categorias[0]?.id || null;

  recuperar();
  // La carta se muestra apenas llegan los platos; el estado de los pedidos se completa enseguida
  render();
  await refrescarPedidos();
  render();
  // Revisa el estado del pedido cada 5 segundos (el cliente no tiene cuenta, por eso no usa "tiempo real")
  setInterval(async () => {
    if (pedidosActivos().some((p) => p.estado !== 'pagado') || S.pantalla === 'pago' || S.menuMozo) {
      const antes = S.pantalla;
      await refrescarPedidos();
      if (S.pantalla !== antes) { S.sel = null; S.menuMozo = false; render(); arriba(); }
      else if (['pedido', 'pago'].includes(S.pantalla) || (S.pantalla === 'carta' && !S.sel && !S.menuMozo)) render();
    }
  }, 5000);
}

async function refrescarPedidos() {
  // Todas las consultas van juntas (no una tras otra) para que el estado llegue rápido
  const estadoAntes = Object.fromEntries(S.pedidos.map((id) => [id, S.datosPedidos[id]?.estado]));
  const [respuestas] = await Promise.all([
    Promise.all(S.pedidos.map((id) => db.rpc('ver_pedido', { p_pedido_id: id }))),
    refrescarCuentaMesa()
  ]);
  S.pedidos.forEach((id, k) => {
    const antes = estadoAntes[id];
    const { data, error } = respuestas[k];
    if (error) return; // sin internet: se mantiene lo último que sabíamos
    if (data) {
      S.datosPedidos[id] = data;
      // El local anuló el pedido (no fue el cliente): se le avisa
      if (antes && antes !== 'cancelado' && data.estado === 'cancelado' && S.cancelando !== id) {
        S.anuladoPorLocal = true;
        S.pantalla = 'cancelado';
      }
    } else if (S.datosPedidos[id] === undefined) S.datosPedidos[id] = null;
  });
  S.pedidos = S.pedidos.filter((id) => S.datosPedidos[id] !== null);
  // El mozo ya cobró todo mientras el cliente esperaba en "Pedir la cuenta": pasa solo al agradecimiento
  const mios = pedidosActivos();
  if (S.pantalla === 'pago' && S.avisos.cuenta && mios.length && mios.every((p) => p.estado === 'pagado') && !Number(S.cuentaMesa?.total)) {
    S.estrellas = 0; S.pantalla = 'resena';
  }
  guardar();
}

const pedidosActivos = () => S.pedidos.map((id) => S.datosPedidos[id]).filter((p) => p && p.estado !== 'cancelado');
const ultimoPedido = () => { const a = pedidosActivos(); return a[a.length - 1] || null; };
const totalMio = () => pedidosActivos().filter((p) => p.estado !== 'pagado').reduce((a, x) => a + Number(x.total), 0);
// Total de la mesa completa (todos los celulares). Si aún no cargó, usamos lo de este celular.
const totalCuenta = () => S.cuentaMesa ? Number(S.cuentaMesa.total) : totalMio();
// Ya llegó todo a la mesa: recién ahí tiene sentido decir "ya pagué"
const todoServido = () => pedidosActivos().every((p) => ['entregado', 'pagado'].includes(p.estado)) && !S.cuentaMesa?.en_cocina;
const otrosPidieron = () => S.cuentaMesa && Number(S.cuentaMesa.total) > totalMio() + 0.001;

// Pide al servidor la cuenta abierta de la mesa (suma lo de todos)
async function refrescarCuentaMesa() {
  if (!S.mesa) return;
  const { data, error } = await db.rpc('cuenta_mesa', { p_mesa_id: S.mesa.id });
  if (!error && data) S.cuentaMesa = data;
}

// ---------- 4. Estados del pedido ----------
const ESTADOS = {
  nuevo: { sello: 'Recibido', color: '', texto: 'La cocina ya tiene tu pedido. Mientras no lo empiecen, puedes cambiarlo o cancelarlo.', paso: 0 },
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

// Al bajar por la carta, se marca la página (categoría) que estás viendo
function espiarCategorias() {
  if (espiarCategorias.listo) return;
  espiarCategorias.listo = true;
  let pendiente = false;
  window.addEventListener('scroll', () => {
    if (pendiente || S.pantalla !== 'carta') return;
    pendiente = true;
    requestAnimationFrame(() => {
      pendiente = false;
      const linea = innerHeight * 0.4;
      const paginas = $$('.pagina-album');
      const vista = paginas.filter((x) => x.getBoundingClientRect().top <= linea).pop() || paginas[0];
      if (!vista || vista.id.slice(4) === S.cat) return;
      S.cat = vista.id.slice(4);
      $$('.tab').forEach((t) => {
        const on = t.dataset.id === S.cat;
        t.classList.toggle('activo', on);
        if (on) t.setAttribute('aria-current', 'true'); else t.removeAttribute('aria-current');
        if (on) t.parentElement.scrollTo({ left: t.offsetLeft - 16, behavior: 'smooth' });
      });
    });
  }, { passive: true });
}

// Actualiza el DOM cambiando solo lo que de verdad cambió (no rearma toda la pantalla).
// Así tocar un botón responde al instante aunque el celular sea lento.
function parchar(viejo, nuevo) {
  const a = viejo.childNodes, b = [...nuevo.childNodes];
  if (a.length !== b.length) { viejo.replaceChildren(...b); return; }
  for (let i = 0; i < b.length; i++) {
    const x = a[i], y = b[i];
    if (x.isEqualNode(y)) continue;
    if (x.nodeType === 3 && y.nodeType === 3) { x.nodeValue = y.nodeValue; continue; }
    const mismosAtributos = x.nodeType === 1 && x.tagName === y.tagName && x.attributes.length === y.attributes.length
      && [...y.attributes].every((at) => x.getAttribute(at.name) === at.value);
    if (mismosAtributos && x.tagName !== 'svg' && x.tagName !== 'TEXTAREA') parchar(x, y);
    else viejo.replaceChild(y, x);
  }
}
const _plantilla = document.createElement('template');
function dibujarEn(el, html) { _plantilla.innerHTML = html; parchar(el, _plantilla.content); }

// Dos capas: la pantalla de abajo (base) y las hojas de encima (capas)
let _base, _capas, _baseHtml = '', _capasHtml = '';
function pintar() {
  const p = S.pantalla;
  if (!_base) {
    app.innerHTML = '<div id="base"></div><div id="capas"></div>';
    _base = $('#base'); _capas = $('#capas');
  }
  const html = { carta: vistaCarta, carrito: vistaCarrito, pedido: vistaPedido, pago: vistaPago, resena: vistaResena, cancelado: vistaCancelado }[p]();
  const nuevaPantalla = S.pantallaAntes !== p;
  S.pantallaAntes = p;
  const base = barraNav() + html + (p === 'carta' ? barraPedido() : '') + dock();
  const capas = (S.sel ? fichaPlato() : '') + (S.menuMozo ? hojaMozo() : '') + (S.confirmarCancelar ? modalCancelar() : '');
  if (base !== _baseHtml) {
    if (nuevaPantalla) _base.innerHTML = base; else dibujarEn(_base, base);
    _baseHtml = base;
    if (nuevaPantalla) $('.pagina')?.classList.add('entra');
    const barra = $('.flotante');
    const tipo = barra ? barra.className.replace(' aparece', '') : '';
    if (barra && tipo !== S.barraVista) barra.classList.add('aparece');
    S.barraVista = tipo;
    // La barra de abajo es fija y aparte: la carta se desplaza solo en el espacio de arriba,
    // así nada pasa por detrás de Carta / Pedido / Mozo / Cuenta.
    const conDock = !!$('.dock');
    document.body.classList.toggle('con-dock', conDock);
    if (conDock) { medirDock(); medirCab(); }
    // Espacio abajo para la barra amarilla del pedido (estilo directo: no recalcula toda la página)
    const abajo = $('.barra-abajo') ? (conDock ? 76 : 90) : 0;
    const pad = abajo ? `calc(${abajo}px + env(safe-area-inset-bottom))` : '';
    if (_base.style.paddingBottom !== pad) _base.style.paddingBottom = pad;
  }
  if (capas !== _capasHtml) {
    if (S.hojaNueva || !capas) _capas.innerHTML = capas; else dibujarEn(_capas, capas);
    _capasHtml = capas;
    activarArrastre();
  }
  const bloqueo = S.sel || S.menuMozo || S.confirmarCancelar ? 'hidden' : '';
  if (document.documentElement.style.overflow !== bloqueo) document.documentElement.style.overflow = bloqueo;
  if (_base.style.overflow !== bloqueo) _base.style.overflow = bloqueo;
  S.pegado = null;
  S.hojaNueva = false;
  // La primera vez, la carta aparece de a poco
  if (!render.yaEntro && p === 'carta') { render.yaEntro = true; document.body.classList.add('entrada'); setTimeout(() => document.body.classList.remove('entrada'), 1600); }
}

// Alto real de la barra de abajo (cambia con el notch o si se sube por un globo del hosting)
let _obsDock;
function medirDock() {
  const d = $('.dock');
  if (!d || d === medirDock.ultimo) return;
  medirDock.ultimo = d;
  _obsDock?.disconnect();
  _obsDock = new ResizeObserver(() => document.documentElement.style.setProperty('--alto-dock', d.offsetHeight + 'px'));
  _obsDock.observe(d);
}
// Alto de la barra de arriba (nombre + categorías): queda fija afuera de lo que se desplaza,
// como en una app; la carta corre solo entre la barra de arriba y la de abajo
let _obsCab;
function medirCab() {
  const nav = $('#base > .nav'), tabs = $('#base > .tabs');
  if (nav === medirCab.nav && tabs === medirCab.tabs) return;
  medirCab.nav = nav; medirCab.tabs = tabs;
  _obsCab?.disconnect();
  const poner = () => {
    const raiz = document.documentElement.style;
    raiz.setProperty('--alto-nav', (nav ? nav.offsetHeight : 0) + 'px');
    raiz.setProperty('--alto-cab', ((nav ? nav.offsetHeight : 0) + (tabs ? tabs.offsetHeight : 0)) + 'px');
  };
  poner();
  _obsCab = new ResizeObserver(poner);
  if (nav) _obsCab.observe(nav);
  if (tabs) _obsCab.observe(tabs);
}
// Sube al inicio de la pantalla (la carta se desplaza dentro de #base cuando hay barra de abajo)
const arriba = () => (document.body.classList.contains('con-dock') && _base ? _base : window).scrollTo(0, 0);

const cuentaCarrito = () => S.carrito.reduce((a, c) => a + c.cantidad, 0);

function barraNav() {
  const L = S.local;
  // La misma barra en todas las pantallas (como una app): para moverse está la barra de abajo
  return `<header class="nav"><div class="contenedor">
    <a class="marca" href="#" data-acc="ir" data-p="carta">
      <span class="marca-logo">${L.logo_url ? `<img src="${esc(L.logo_url)}" alt="">` : ICONOS.pizza}</span>
      <span><b>${esc(L.nombre)}</b><small>Pizza al horno</small></span></a>
    <span class="nav-der">
      ${S.mesa ? `<span class="pastilla pastilla-mesa" aria-label="Estás en la mesa ${S.mesa.numero}">Mesa <b>${S.mesa.numero}</b></span>` : ''}
      ${dock() || ['resena', 'cancelado'].includes(S.pantalla) ? '' : pastillaPedido()}
    </span>
  </div></header>`;
}

// Pastilla de arriba: cuántas cosas hay en el carrito, o cómo va el pedido enviado
function pastillaPedido() {
  const n = cuentaCarrito();
  const ult = ultimoPedido();
  if (!n && ult && ult.estado !== 'pagado') {
    const E = estadoDe(ult);
    return `<button class="pastilla pastilla-pedido estado-${E.color || 'ambar'}" data-acc="ir" data-p="pedido"><span class="punto"></span>${E.sello}</button>`;
  }
  if (!n) return '';
  return `<button class="pastilla pastilla-pedido" data-acc="ir" data-p="carrito" aria-label="Ver mi pedido, ${n === 1 ? '1 producto' : n + ' productos'}">Pedido <i>${n}</i></button>`;
}

// Colores de página del álbum: cada categoría tiene el suyo
const PAGINAS = ['tomate', 'albahaca', 'chicha', 'cobalto', 'zapallo'];
const colorCat = (catId) => PAGINAS[Math.max(0, S.categorias.findIndex((c) => c.id === catId)) % PAGINAS.length];
// Número de figurita: el orden del plato en toda la carta (01, 02, ...)
const numFigurita = (d) => {
  const orden = S.categorias.flatMap((c) => S.platos.filter((p) => p.categoria_id === c.id));
  return String(orden.indexOf(d) + 1).padStart(2, '0');
};
// Los dibujos se arman una sola vez por plato y se reutilizan (son lo más pesado de la pantalla)
const _dibujos = new Map();
function dib(d) {
  const k = d.id + '|' + (d.foto_url || '');
  if (!_dibujos.has(k)) {
    let h = dibujoPlato(d, S.categorias);
    // El dibujo SVG se convierte en una imagen: el navegador lo pinta una vez y lo reutiliza
    // (miles de piezas SVG menos en la página = toques y desplazamiento más rápidos)
    if (h.startsWith('<svg')) {
      const clase = (h.match(/class="([^"]*)"/) || [])[1] || 'dibujo';
      const svg = h.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ').replace(/ class="[^"]*"/, '').replace(/ aria-hidden="true"/, '');
      h = `<img class="${clase}" alt="" decoding="async" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}">`;
    }
    _dibujos.set(k, h);
  }
  return _dibujos.get(k);
}
const llevaDe = (d) => S.carrito.filter((c) => c.plato_id === d.id).reduce((a, c) => a + c.cantidad, 0);

// Figurita: un plato de la carta. Si ya está en tu pedido, brilla.
function figurita(d, k = 0) {
  const lleva = llevaDe(d);
  const giro = [-1.4, 1.1, .7, -.9, 1.3, -.6][(k + d.nombre.length) % 6];
  return `<button type="button" class="figu ${lleva ? 'brilla' : ''} ${S.pegado === d.id ? 'pega' : ''}" data-acc="abrir" data-id="${d.id}" style="--i:${k};--giro:${giro}deg">
    <span class="figu-img ${bebida(d) ? 'es-bebida' : ''}">${dib(d)}</span>
    <span class="figu-num" aria-hidden="true">${numFigurita(d)}</span>
    <span class="figu-mas ${lleva ? 'lleva' : ''}" aria-hidden="true" ${d.precio_grande || !S.mesa ? '' : `data-acc="rapido" data-id="${d.id}"`}>${lleva ? lleva : ICONOS.mas}</span>
    <span class="figu-pie">
      <span class="figu-nombre">${esc(d.nombre)}</span>
      <span class="figu-precio">${d.precio_grande ? '<small>desde</small> ' : ''}${precioCorto(d.precio)}</span>
    </span>
    ${d.ingredientes ? `<span class="figu-ing">${esc(etiquetas(d.ingredientes).join(' · '))}</span>` : ''}
    ${lleva ? `<span class="oculto-visual">, llevas ${lleva}</span>` : ''}
  </button>`;
}

function vistaCarta() {
  if (!S.platos.length) return `<div class="vacio-total"><h1>La carta está vacía</h1><p>Vuelve en un ratito.</p></div>`;
  return `<nav class="tabs" aria-label="Categorías"><div class="contenedor tabs-fila">${S.categorias.map((c) => { const pl = S.platos.filter((p) => p.categoria_id === c.id); return `<button type="button" class="tab pag-${colorCat(c.id)} ${S.cat === c.id ? 'activo' : ''}" data-acc="cat" data-id="${c.id}" ${S.cat === c.id ? 'aria-current="true"' : ''}>
      <span class="tab-mini ${pl[0] && bebida(pl[0]) ? 'es-bebida' : ''}" aria-hidden="true">${pl[0] ? dib(pl[0]) : ''}</span>
      <span class="tab-txt">${esc(c.nombre)}</span></button>`; }).join('')}</div></nav>
    <main class="album" id="carta">
      <h1 class="oculto-visual">Carta de ${esc(S.local.nombre)}</h1>
      ${S.mesa ? '' : `<p class="contenedor aviso aviso-mesa">${ICONOS.campana}<span>Estás viendo la carta. <b>Para pedir, escanea el QR de tu mesa.</b></span></p>`}
      ${S.categorias.filter((c) => c.id === S.cat).map((c) => {
        // Solo se ve la categoría elegida, como una página del álbum a la vez
        const platos = S.platos.filter((p) => p.categoria_id === c.id);
        const n = S.categorias.indexOf(c);
        const sig = S.categorias[n + 1] || (S.categorias.length > 1 ? S.categorias[0] : null);
        return `<section class="pagina-album pag-${colorCat(c.id)}" id="cat-${c.id}" aria-labelledby="t-${c.id}"><div class="contenedor">
          <header class="pag-cab"><h2 id="t-${c.id}">${esc(c.nombre)}</h2>
            ${(() => { const tengo = platos.filter((d) => llevaDe(d)).length; return tengo
              ? `<span class="pag-cuenta tengo">${tengo}/${platos.length}<small>en tu pedido</small></span>`
              : `<span class="pag-cuenta">${platos.length} ${platos.length === 1 ? 'opción' : 'opciones'}<small>${platos.some((d) => d.precio_grande) ? 'Toca para ver tamaños' : 'Toca + para agregar'}</small></span>`; })()}</header>
          <div class="figus">${platos.map((d, k) => figurita(d, k)).join('')}</div>
          ${sig ? `<button type="button" class="pag-siguiente pag-${colorCat(sig.id)}" data-acc="cat" data-id="${sig.id}"><small>${n + 1 < S.categorias.length ? 'Siguiente página' : 'Volver al inicio'}</small><b>${esc(sig.nombre)}</b>${ICONOS.atras}</button>` : ''}
        </div></section>`;
      }).join('')}
    </main>`;
}

// Ficha del plato (hoja que sube desde abajo)
function fichaPlato() {
  const d = S.sel;
  const puedeGrande = !!d.precio_grande;
  const total = precioDe(d, S.tamano) * S.cant;
  return `<div class="hoja-fondo ${S.hojaNueva ? 'abre' : ''}" data-acc="cerrarFicha"><div class="hoja ficha" role="dialog" aria-modal="true" aria-labelledby="t-ficha" data-dentro>
    <span class="agarre" aria-hidden="true"></span>
    <button class="cerrar" data-acc="cerrarFicha" aria-label="Cerrar">×</button>
    <div class="ficha-foto pag-${colorCat(d.categoria_id)}"><div class="figu grande ${llevaDe(d) ? 'brilla' : ''}" aria-hidden="true">
      <span class="figu-img ${bebida(d) ? 'es-bebida' : ''}">${dib(d)}</span><span class="figu-num">${numFigurita(d)}</span></div></div>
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
    return `<div class="barra-abajo ${S.mesa ? '' : 'sin-dock'}"><button class="flotante" data-acc="ir" data-p="carrito">
      <span class="minis" aria-hidden="true">${[...new Set(S.carrito.map((c) => c.plato_id))].slice(-3).map((id) => { const d = platoPorId(id); return d ? `<span class="mini ${bebida(d) ? 'es-bebida' : ''}">${dib(d)}</span>` : ''; }).join('')}</span>
      <span><b>${S.editando ? 'Volver a mi pedido' : 'Ver mi pedido'}</b><small>${cuenta === 1 ? '1 producto' : cuenta + ' productos'}</small></span>
      <strong>${soles(totalCarrito())}</strong></button></div>`;
  }
  if (ult) {
    const E = estadoDe(ult);
    return `<div class="barra-abajo ${S.mesa ? '' : 'sin-dock'}"><button class="flotante claro" data-acc="ir" data-p="pedido">
      <span><b>Pedido N° ${numPedido(ult.id)}</b><small>Toca para ver cómo va</small></span><span class="sello ${E.color}">${E.sello}</span></button></div>`;
  }
  return '';
}

// Barra de abajo, como en una app: Carta · Pedido · Mozo · Cuenta
function dock() {
  if (!S.mesa) return '';
  const n = cuentaCarrito();
  const ult = ultimoPedido();
  const destinoPedido = n || !ult ? 'carrito' : 'pedido';
  const enPedido = ['carrito', 'pedido'].includes(S.pantalla);
  const marca = n ? `<i class="dock-globo">${n}</i>` : ult && ult.estado !== 'pagado' ? `<i class="dock-punto ${ESTADOS[ult.estado]?.color || 'ambar'}"></i>` : '';
  const avisado = S.avisos.mozo || S.avisos.cuenta;
  const item = (acc, p, icono, txt, activo, extra = '') => `<button type="button" class="dock-item ${activo ? 'activo' : ''}" data-acc="${acc}" ${p ? `data-p="${p}"` : ''} ${activo ? 'aria-current="page"' : ''}>
    <span class="dock-icono">${icono}${extra}</span><span>${txt}</span></button>`;
  return `<nav class="dock" aria-label="Menú de la app">
    ${item('ir', 'carta', ICONOS.menu, 'Carta', S.pantalla === 'carta')}
    ${item('ir', destinoPedido, ICONOS.bolsa, 'Pedido', enPedido, marca)}
    ${item('mozo', '', ICONOS.campana, 'Mozo', S.menuMozo, avisado ? '<i class="dock-punto verde"></i>' : '')}
    ${item('ir', 'pago', ICONOS.recibo, 'Cuenta', S.pantalla === 'pago')}
  </nav>`;
}

// Hojas: se cierran arrastrando hacia abajo, como en una app
function activarArrastre() {
  const hoja = $('.hoja');
  if (!hoja || hoja.dataset.arrastre) return;
  hoja.dataset.arrastre = '1';
  let y0 = null, dy = 0;
  hoja.addEventListener('touchstart', (e) => {
    if (hoja.scrollTop > 0 || e.target.closest('textarea, input')) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0; hoja.style.transition = 'none';
  }, { passive: true });
  hoja.addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    if (dy > 0) hoja.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  hoja.addEventListener('touchend', () => {
    if (y0 === null) return;
    y0 = null;
    hoja.style.transition = 'transform .28s cubic-bezier(.16,1,.3,1)';
    if (dy > 110) { hoja.style.transform = 'translateY(100%)'; setTimeout(() => hoja.querySelector('.cerrar')?.click(), 200); }
    else hoja.style.transform = '';
  });
}

function hojaMozo() {
  const total = totalCuenta();
  const ok = (t) => S.avisos[t] ? `<span class="ok">${ICONOS.checkChico} Avisamos a las ${hora(S.avisos[t])}</span>` : '';
  return `<div class="hoja-fondo ${S.hojaNueva ? 'abre' : ''}" data-acc="cerrarMozo"><div class="hoja mozo" role="dialog" aria-modal="true" aria-labelledby="t-mozo" data-dentro>
    <span class="agarre" aria-hidden="true"></span>
    <button class="cerrar" data-acc="cerrarMozo" aria-label="Cerrar">×</button>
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
      <span class="item-foto chico ${bebida(d) ? 'es-bebida' : ''}">${dib(d)}</span>
      <span class="r-cuerpo"><span class="nombre">${nombreLinea(d, c.tamano)}</span>
        ${c.nota ? `<span class="nota">“${esc(c.nota)}”</span>` : ''}
        <span class="controles"><span class="contador chico"><button type="button" data-acc="cmenos" data-i="${i}" aria-label="Quitar uno de ${esc(d.nombre)}">−</button>
          <span>${c.cantidad}</span><button type="button" data-acc="cmas" data-i="${i}" aria-label="Agregar uno de ${esc(d.nombre)}">+</button></span>
          <button type="button" class="btn btn-texto btn-chico" data-acc="quitar" data-i="${i}">Quitar</button></span></span>
      <span class="precio">${soles(c.cantidad * precioDe(d, c.tamano))}</span></li>`;
  }).join('');
  return `<main class="contenedor angosto pagina">
    <h1 class="titulo-pagina">${S.editando ? 'Cambiar mi pedido' : 'Tu pedido'}</h1>
    ${S.editando ? `<p class="aviso"><span>Estás cambiando el pedido N° ${numPedido(S.editando)}. La cocina todavía no lo empezó. <button type="button" class="btn-link" data-acc="volver">Dejarlo como estaba</button></span></p>` : ''}
    ${cuenta ? `<div class="panel"><ul class="lineas">${renglones}</ul>
        <div class="comanda-total"><span>Total</span><span>${soles(totalCarrito())}</span></div></div>`
      : `<p class="vacio">Todavía no agregaste nada. <a href="#" data-acc="ir" data-p="carta">Ver la carta</a></p>`}
    <a href="#" class="enlace" data-acc="ir" data-p="carta">${ICONOS.mas}Agregar más</a>
    <label class="campo">Nota para todo el pedido <span class="ayuda">Opcional. Ej: traer las bebidas primero</span>
      <input id="notaPedido" maxlength="500" value="${esc(S.notaPedido)}"></label>
    <button class="btn btn-primario btn-grande" data-acc="enviar" ${cuenta && !S.enviando ? '' : 'disabled'}>
      ${S.enviando ? 'Enviando…' : S.editando ? 'Guardar cambios' : 'Enviar a cocina'}</button>
    <p class="pequeno texto-gris centro">Llega directo a la cocina con tu número de mesa. Pagas al final.</p>
  </main>`;
}

// Un pedido solo de bebidas no está "en el horno"
const llevaPizza = (p) => !p.items || p.items.some((i) => { const d = platoPorId(i.plato_id); return !d || !bebida(d); });
const estadoDe = (p) => {
  const E = ESTADOS[p.estado];
  if (p.estado === 'preparando' && !llevaPizza(p)) return { ...E, sello: 'Preparando', texto: 'Estamos preparando tus bebidas. Salen en unos minutos.' };
  return E;
};

function vistaPedido() {
  const p = ultimoPedido();
  if (!p) return `<div class="vacio-total"><p>No tienes pedidos activos.</p><button class="btn btn-primario" data-acc="ir" data-p="carta">Ver la carta</button></div>`;
  const E = estadoDe(p);
  const animar = S.selloVisto !== p.id + p.estado;
  S.selloVisto = p.id + p.estado;
  const pasos = ['Recibido', llevaPizza(p) ? 'Horno' : 'Preparando', 'Listo', 'Servido'].map((t, i) => `<li class="${i < E.paso ? 'hecho' : i === E.paso ? 'aqui' : ''}"${i === E.paso ? ' aria-current="step"' : ''}><span>${t}</span></li>`).join('');
  const activos = pedidosActivos();
  const items = activos.flatMap((x) => x.items);
  const total = activos.reduce((a, x) => a + Number(x.total), 0);
  const puedePagar = totalCuenta() > 0;
  return `<main class="contenedor medio pagina"><div class="estado-zona">
    <section class="panel estado-sello" aria-live="polite">
      <p class="meta-pedido">Pedido N° ${numPedido(p.id)} · Mesa ${p.mesa ?? ''} · ${hora(p.created_at)}${['nuevo', 'preparando'].includes(p.estado) ? ` · hace ${Math.max(1, Math.floor((Date.now() - new Date(p.created_at)) / 60000))} min` : ''}</p>
      <span class="estado-grande ${E.color} ${animar ? 'nuevo-sello' : ''}">${E.sello}</span>
      <p class="estado-texto">${E.texto}</p>
      <ol class="pasos" aria-label="Avance del pedido">${pasos}</ol>
      ${p.estado === 'nuevo' ? `<div class="fila-botones">
        <button class="btn btn-borde" data-acc="editar" data-id="${p.id}">Cambiar pedido</button>
        <button class="btn btn-peligro" data-acc="pcancelar" data-id="${p.id}">Cancelar</button></div>` : ''}
      ${puedePagar && ['listo', 'entregado'].includes(p.estado) ? `<button class="btn btn-primario btn-grande" data-acc="ir" data-p="pago">Pedir la cuenta</button>` : ''}
      ${p.estado === 'pagado' ? `<button class="btn btn-primario btn-grande" data-acc="ir" data-p="resena">Calificar mi visita</button>` : ''}
    </section>
    <section class="panel">
      <div class="panel-cab"><h2>Tu cuenta</h2><span class="pastilla">N° ${numPedido(p.id)}</span></div>
      <ul class="lineas">${items.map((o) => `<li class="renglon simple"><span class="cant">${o.cantidad}</span><span class="r-cuerpo"><span class="nombre">${esc(o.nombre)}</span>${o.nota ? `<span class="nota">“${esc(o.nota)}”</span>` : ''}</span><span class="precio">${soles(o.cantidad * o.precio_unitario)}</span></li>`).join('')}</ul>
      <div class="comanda-total"><span>Total</span><span>${soles(total)}</span></div>
      ${otrosPidieron() ? `<p class="pequeno texto-gris" style="margin-top:8px">Toda la mesa ${S.mesa?.numero ?? ''} lleva ${soles(S.cuentaMesa.total)}.</p>` : ''}
      <a href="#" class="enlace" data-acc="ir" data-p="carta">${ICONOS.mas}Pedir algo más</a>
    </section>
  </div></main>`;
}

function vistaPago() {
  const total = totalCuenta();
  const L = S.local;
  return `<main class="contenedor angosto pagina">
    <h1 class="titulo-pagina">Pedir la cuenta</h1>
    <div class="panel centro"><p class="etiqueta-total">Total de la mesa ${S.mesa?.numero ?? ''}</p><p class="pago-total">${soles(total)}</p>
      ${otrosPidieron() ? `<p class="pequeno texto-gris" style="margin-top:6px">Incluye lo que pidieron desde otros celulares de la mesa. Lo tuyo: ${soles(totalMio())}</p>` : ''}
      ${S.cuentaMesa?.items?.length ? `<details class="detalle-cuenta"><summary>${ICONOS.atras}Ver detalle (${((n) => n === 1 ? '1 producto' : n + ' productos')(S.cuentaMesa.items.reduce((a, i) => a + i.cantidad, 0))})</summary>
        <ul class="lineas">${S.cuentaMesa.items.map((o) => `<li class="renglon simple"><span class="cant">${o.cantidad}</span><span class="r-cuerpo"><span class="nombre">${esc(o.nombre)}</span></span><span class="precio">${soles(o.cantidad * o.precio_unitario)}</span></li>`).join('')}</ul></details>` : ''}
      ${S.cuentaMesa?.en_cocina ? `<p class="aviso" style="margin-top:10px;text-align:left">Todavía hay ${S.cuentaMesa.en_cocina === 1 ? '1 pedido' : S.cuentaMesa.en_cocina + ' pedidos'} en la cocina. Puedes pedir la cuenta igual; se cobra cuando esté todo listo.</p>` : ''}
    </div>
    ${total ? '' : `<p class="aviso">Tu mesa todavía no tiene nada por pagar.</p><button class="btn btn-primario btn-grande" data-acc="ir" data-p="carta">Ver la carta</button>`}
    ${total ? `<h2 class="sub-pagina">${S.avisos.cuenta ? 'Pediste la cuenta' : '¿Cómo vas a pagar?'}</h2>
    <p class="pago-ayuda">${S.avisos.cuenta ? `Avisamos al mozo a las ${hora(S.avisos.cuenta)}. Si cambias de idea, toca otro método.` : 'Toca uno y le avisamos al mozo que traiga la cuenta.'}</p>
    <div class="metodos grande">${Object.entries(METODOS).map(([k, t]) => `<button class="metodo ${S.metodo === k && S.avisos.cuenta ? 'activo' : ''}" data-acc="llamar" data-t="cuenta" data-m="${k}" aria-pressed="${S.metodo === k && !!S.avisos.cuenta}">${ICONOS['pago_' + k]}<span>${t}</span>${S.metodo === k && S.avisos.cuenta ? `<small>${ICONOS.checkChico}Pedido</small>` : ''}</button>`).join('')}</div>
    ${S.avisos.cuenta && S.metodo === 'yape' && L.qr_yape_url ? `<div class="panel centro qr-pago"><img src="${esc(L.qr_yape_url)}" alt="Código QR para pagar a ${esc(L.nombre)}"><p>Escanea y paga ${soles(total)}. Luego muestra la constancia al mozo.</p></div>` : ''}
    ${S.avisos.cuenta && S.metodo === 'yape' && !L.qr_yape_url ? `<p class="aviso">El mozo te acerca el QR de Yape o Plin a la mesa.</p>` : ''}
    ${S.avisos.cuenta && S.metodo === 'tarjeta' ? `<p class="aviso">El mozo te acerca el POS a la mesa.</p>` : ''}
    ${S.avisos.cuenta && S.metodo === 'efectivo' ? `<p class="aviso">El mozo viene con tu cuenta y el vuelto.</p>` : ''}
    ${S.avisos.cuenta ? `<button class="btn btn-borde btn-grande" data-acc="llamar" data-t="cuenta" data-m="${S.metodo || 'efectivo'}">Avisar otra vez</button>` : ''}
    ${S.avisos.cuenta && todoServido() ? `<button class="btn btn-texto" data-acc="pague">Ya le pagué al mozo</button>` : ''}` : ''}
  </main>`;
}

function vistaResena() {
  const n = S.estrellas;
  const link = S.local.link_resena_google;
  return `<main class="contenedor angosto pagina centro">
    <h1 class="titulo-pagina">¡Gracias! ¿Qué tal estuvo todo?</h1>
    ${pedidosActivos().length && pedidosActivos().every((p) => p.estado === 'pagado') ? '<p class="texto-gris">Tu cuenta ya quedó pagada.</p>' : ''}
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
    <p class="texto-gris">${S.anuladoPorLocal ? 'El local anuló tu pedido. No se cobra nada. Si fue un error, llama al mozo.' : 'Cancelamos tu pedido y avisamos a la cocina. No se cobra nada.'}</p>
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

  switch (acc) {
    case 'ir':
      S.pantalla = b.dataset.p; S.sel = null; S.menuMozo = false; S.anuladoPorLocal = false;
      if (S.pantalla === 'pago') { render(); await refrescarCuentaMesa(); }
      break;
    case 'volver':
      if (S.pantalla === 'pago') S.pantalla = 'pedido';
      else if (S.pantalla === 'carrito' && S.editando) { S.editando = null; S.carrito = []; S.pantalla = 'pedido'; }
      else S.pantalla = 'carta';
      break;
    case 'cat': {
      if (S.cat === b.dataset.id) return;
      S.cat = b.dataset.id;
      render();
      arriba();
      $('.pagina-album')?.classList.add('cambia');
      // Solo corre la fila de categorías de costado (scrollIntoView en iPhone movía toda la pantalla)
      const t = $('.tab.activo'), fila = t?.parentElement;
      if (fila && fila.scrollWidth > fila.clientWidth) {
        const izq = t.offsetLeft - fila.offsetLeft, der = izq + t.offsetWidth;
        if (izq < fila.scrollLeft) fila.scrollTo({ left: izq - 8, behavior: 'smooth' });
        else if (der > fila.scrollLeft + fila.clientWidth) fila.scrollTo({ left: der - fila.clientWidth + 8, behavior: 'smooth' });
      }
      return;
    }
    case 'abrir': S.hojaNueva = true; S.sel = platoPorId(b.dataset.id); S.cant = 1; S.nota = ''; S.tamano = 'normal'; break;
    case 'rapido': {
      // Bebidas y productos sin tamaño: el + agrega uno al toque, sin abrir la ficha
      const d = platoPorId(b.dataset.id);
      const ya = S.carrito.find((c) => c.plato_id === d.id && c.tamano === 'normal' && !c.nota);
      if (ya) ya.cantidad++; else S.carrito.push({ plato_id: d.id, tamano: 'normal', cantidad: 1, nota: '' });
      guardar();
      toast(`Agregaste ${d.nombre} · llevas ${llevaDe(d)}`, 1800);
      S.pegado = d.id;
      break;
    }
    case 'cerrarFicha': S.sel = null; break;
    case 'tamano': S.tamano = b.dataset.t; break;
    case 'mas1': S.cant = Math.min(99, S.cant + 1); break;
    case 'menos': S.cant = Math.max(1, S.cant - 1); break;
    case 'agregar': {
      const nota = S.nota.trim();
      const ya = S.carrito.find((c) => c.plato_id === S.sel.id && c.tamano === S.tamano && c.nota === nota);
      if (ya) ya.cantidad += S.cant; else S.carrito.push({ plato_id: S.sel.id, tamano: S.tamano, cantidad: S.cant, nota });
      guardar();
      toast(`Agregaste ${S.cant} × ${S.sel.nombre}${S.tamano === 'grande' ? ' grande' : ''}`, 1800);
      S.pegado = S.sel.id;
      S.sel = null;
      if (S.editando) S.pantalla = 'carrito';
      break;
    }
    case 'cmas': S.carrito[i].cantidad++; guardar(); break;
    case 'cmenos': S.carrito[i].cantidad--; if (S.carrito[i].cantidad < 1) S.carrito.splice(i, 1); guardar(); break;
    case 'quitar': S.carrito.splice(i, 1); guardar(); break;
    case 'enviar': await enviarPedido(); return;
    case 'editar': {
      const p = S.datosPedidos[b.dataset.id];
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
      S.cancelando = S.confirmarCancelar;
      const { error } = await db.rpc('cancelar_pedido', { p_pedido_id: S.confirmarCancelar });
      S.confirmarCancelar = null;
      if (error) { toast(mensajeError(error), 4500); S.cancelando = null; }
      await refrescarPedidos();
      if (!error) { S.anuladoPorLocal = false; S.pantalla = 'cancelado'; }
      break;
    }
    case 'mozo': S.hojaNueva = true; S.menuMozo = true; render(); await refrescarCuentaMesa(); break;
    case 'cerrarMozo': S.menuMozo = false; break;
    case 'llamar': {
      const tipo = b.dataset.t;
      if (b.dataset.m) S.metodo = b.dataset.m;
      b.disabled = true;
      const { error } = await db.rpc('llamar', { p_mesa_id: S.mesa.id, p_tipo: tipo, p_metodo: tipo === 'cuenta' ? S.metodo : null });
      if (error) { toast(mensajeError(error), 4000); b.disabled = false; return; }
      S.avisos[tipo] = new Date().toISOString(); guardar();
      if (tipo === 'mozo') toast('Listo, el mozo ya viene', 2000);
      break;
    }
    case 'pague': S.estrellas = 0; S.pantalla = 'resena'; break;
    case 'estrella': S.estrellas = Number(b.dataset.n); break;
    case 'terminar':
      // Solo olvida lo ya pagado o anulado; lo que falta pagar sigue a la vista
      S.pedidos = S.pedidos.filter((id) => !['pagado', 'cancelado'].includes(S.datosPedidos[id]?.estado));
      S.carrito = []; S.avisos = {}; S.metodo = null; guardar();
      S.pantalla = 'carta';
      break;
  }
  render();
  if (S.pantalla !== antes) arriba();
});

app.addEventListener('input', (e) => {
  if (e.target.id === 'nota') S.nota = e.target.value;
  if (e.target.id === 'notaPedido') S.notaPedido = e.target.value;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && (S.sel || S.menuMozo)) { S.sel = null; S.menuMozo = false; render(); }
});

async function enviarPedido() {
  if (!S.mesa || !S.carrito.length) return;
  S.enviando = true; render();
  const items = S.carrito.map((c) => ({ plato_id: c.plato_id, cantidad: c.cantidad, tamano: c.tamano || 'normal', nota: c.nota || null }));
  const nota = S.notaPedido.trim() || null;
  let error;
  if (S.editando) {
    ({ error } = await db.rpc('actualizar_pedido', { p_pedido_id: S.editando, p_items: items, p_nota: nota }));
  } else {
    const r = await db.rpc('crear_pedido', { p_mesa_id: S.mesa.id, p_items: items, p_nota: nota });
    error = r.error;
    if (!error) S.pedidos.push(r.data);
  }
  S.enviando = false;
  if (error) {
    const m = error.message || '';
    if (m.includes('no disponible')) {
      // Algo se agotó mientras elegía: recargamos la carta y lo sacamos del pedido
      const { data } = await db.from('platos').select('*').eq('local_id', S.local.id).order('orden').order('nombre');
      if (data) {
        S.platos = data;
        const fuera = S.carrito.filter((c) => !platoPorId(c.plato_id));
        S.carrito = S.carrito.filter((c) => platoPorId(c.plato_id));
        guardar();
        toast(fuera.length ? `Se agotó y lo quitamos de tu pedido. Revisa y envía de nuevo.` : mensajeError(error), 5000);
        render(); return;
      }
    }
    if (m.includes('ya esta en cocina') && S.editando) {
      // La cocina lo empezó mientras lo cambiaba: se queda como estaba
      S.editando = null; S.carrito = []; guardar();
      await refrescarPedidos();
      S.pantalla = 'pedido';
      toast('La cocina ya empezó tu pedido, así que se queda como estaba. Puedes pedir algo más aparte.', 5500);
      render(); return;
    }
    toast(mensajeError(error), 4500); render(); return;
  }
  if (S.editando) toast('Cambios guardados', 2000);
  S.carrito = []; S.notaPedido = ''; S.editando = null;
  await refrescarPedidos();
  S.pantalla = 'pedido';
  render();
  arriba();
}


// Si el hosting mete un globo flotante abajo (ej. "Powered by Netlify"), la barra de abajo
// se sube para que nada tape Carta / Pedido / Mozo / Cuenta.
(function vigilarGlobos() {
  const nuestros = new Set(['app', 'toast']);
  const revisar = () => {
    const ajeno = [...document.body.children].some((el) => {
      if (nuestros.has(el.id) || ['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT'].includes(el.tagName)) return false;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return (cs.position === 'fixed' || el.shadowRoot || el.tagName.includes('-')) && cs.display !== 'none' && r.bottom > innerHeight - 120 && r.width > 0;
    });
    document.body.classList.toggle('con-globo', ajeno);
  };
  new MutationObserver(revisar).observe(document.body, { childList: true });
  addEventListener('load', () => setTimeout(revisar, 800));
  setTimeout(revisar, 3000);
})();
iniciar();
