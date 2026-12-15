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
  await refrescarPedidos();
  render();
  // Revisa el estado del pedido cada 5 segundos (el cliente no tiene cuenta, por eso no usa "tiempo real")
  setInterval(async () => {
    if (pedidosActivos().some((p) => p.estado !== 'pagado') || S.pantalla === 'pago' || S.menuMozo) {
      const antes = S.pantalla;
      await refrescarPedidos();
      if (S.pantalla !== antes) { S.sel = null; S.menuMozo = false; render(); window.scrollTo(0, 0); }
      else if (['pedido', 'pago'].includes(S.pantalla) || (S.pantalla === 'carta' && !S.sel && !S.menuMozo)) render();
    }
  }, 5000);
}

async function refrescarPedidos() {
  for (const id of S.pedidos) {
    const antes = S.datosPedidos[id]?.estado;
    const { data, error } = await db.rpc('ver_pedido', { p_pedido_id: id });
    if (error) continue; // sin internet: se mantiene lo último que sabíamos
    if (data) {
      S.datosPedidos[id] = data;
      // El local anuló el pedido (no fue el cliente): se le avisa
      if (antes && antes !== 'cancelado' && data.estado === 'cancelado' && S.cancelando !== id) {
        S.anuladoPorLocal = true;
        S.pantalla = 'cancelado';
      }
    } else if (S.datosPedidos[id] === undefined) S.datosPedidos[id] = null;
  }
  S.pedidos = S.pedidos.filter((id) => S.datosPedidos[id] !== null);
  await refrescarCuentaMesa();
  guardar();
}

const pedidosActivos = () => S.pedidos.map((id) => S.datosPedidos[id]).filter((p) => p && p.estado !== 'cancelado');
const ultimoPedido = () => { const a = pedidosActivos(); return a[a.length - 1] || null; };
const totalMio = () => pedidosActivos().filter((p) => p.estado !== 'pagado').reduce((a, x) => a + Number(x.total), 0);
// Total de la mesa completa (todos los celulares). Si aún no cargó, usamos lo de este celular.
const totalCuenta = () => S.cuentaMesa ? Number(S.cuentaMesa.total) : totalMio();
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
  espiarCategorias();
}

// Al bajar por la carta, se marca la categoría que estás viendo
function espiarCategorias() {
  espiarCategorias.obs?.disconnect();
  const secciones = $$('.seccion');
  if (!secciones.length || !('IntersectionObserver' in window)) return;
  espiarCategorias.obs = new IntersectionObserver((ents) => {
    const vis = ents.filter((x) => x.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (!vis) return;
    S.cat = vis.target.id.slice(4);
    $$('.tab').forEach((t) => {
      const on = t.dataset.id === S.cat;
      t.classList.toggle('activo', on);
      if (on) t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }, { rootMargin: '-140px 0px -55% 0px' });
  secciones.forEach((x) => espiarCategorias.obs.observe(x));
}

function pintar() {
  const p = S.pantalla;
  const html = { carta: vistaCarta, carrito: vistaCarrito, pedido: vistaPedido, pago: vistaPago, resena: vistaResena, cancelado: vistaCancelado }[p]();
  const nuevaPantalla = S.pantallaAntes !== p;
  S.pantallaAntes = p;
  app.innerHTML = barraNav() + html
    + (p === 'carta' ? barraPedido() : '')
    + dock()
    + (S.sel ? fichaPlato() : '')
    + (S.menuMozo ? hojaMozo() : '')
    + (S.confirmarCancelar ? modalCancelar() : '');
  document.body.classList.toggle('sin-scroll', !!(S.sel || S.menuMozo || S.confirmarCancelar));
  document.body.classList.toggle('con-dock', !!$('.dock'));
  document.body.classList.toggle('con-barra', !!$('.barra-abajo'));
  activarArrastre();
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
      ${dock() ? '' : pastillaPedido()}
    </span>
  </div></header>`;
}

// Pastilla de arriba: cuántas cosas hay en el carrito, o cómo va el pedido enviado
function pastillaPedido() {
  const n = cuentaCarrito();
  const ult = ultimoPedido();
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

function vistaCarta() {
  if (!S.platos.length) return `<div class="vacio-total"><h1>La carta está vacía</h1><p>Vuelve en un ratito.</p></div>`;
  return `${portada()}
    <main class="carta contenedor" id="carta">
      ${S.mesa ? '' : `<p class="aviso aviso-mesa">${ICONOS.campana}<span>Estás viendo la carta. <b>Para pedir, escanea el QR de tu mesa.</b></span></p>`}
      <h2 class="titulo-carta">La carta</h2>
      <nav class="tabs" aria-label="Categorías">${S.categorias.map((c) => `<button type="button" class="tab ${S.cat === c.id ? 'activo' : ''}" data-acc="cat" data-id="${c.id}">${esc(c.nombre)}</button>`).join('')}</nav>
      <div class="columnas">${S.categorias.map((c) => `<section class="seccion" id="cat-${c.id}" aria-labelledby="t-${c.id}">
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
    <span class="agarre" aria-hidden="true"></span>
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
  if (ult) {
    const E = ESTADOS[ult.estado];
    return `<div class="barra-abajo"><button class="flotante claro" data-acc="ir" data-p="pedido">
      <span><b>Pedido N° ${numPedido(ult.id)}</b><small>Toca para ver cómo va</small></span><span class="sello ${E.color}">${E.sello}</span></button></div>`;
  }
  return '';
}

// Barra de abajo, como en una app: Carta · Pedido · Mozo · Cuenta
function dock() {
  if (!S.mesa || !['carta', 'carrito', 'pedido', 'pago'].includes(S.pantalla)) return '';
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
      <span class="item-foto chico ${bebida(d) ? 'es-bebida' : ''}">${dibujoPlato(d, S.categorias)}</span>
      <span class="r-cuerpo"><span class="nombre">${nombreLinea(d, c.tamano)}</span>
        ${c.nota ? `<span class="nota">“${esc(c.nota)}”</span>` : ''}
        <span class="controles"><span class="contador chico"><button type="button" data-acc="cmenos" data-i="${i}" aria-label="Quitar uno de ${esc(d.nombre)}">−</button>
          <span>${c.cantidad}</span><button type="button" data-acc="cmas" data-i="${i}" aria-label="Agregar uno de ${esc(d.nombre)}">+</button></span>
          <button type="button" class="btn btn-texto btn-chico" data-acc="quitar" data-i="${i}">Quitar</button></span></span>
      <span class="precio">${soles(c.cantidad * precioDe(d, c.tamano))}</span></li>`;
  }).join('');
  return `<main class="contenedor angosto pagina">
    <h1 class="titulo-pagina">${S.editando ? 'Cambiar mi pedido' : 'Tu pedido'}</h1>
    ${S.editando ? `<p class="aviso">Estás cambiando el pedido N° ${numPedido(S.editando)}. La cocina todavía no lo empezó.</p>` : ''}
    ${cuenta ? `<div class="panel"><ul class="lineas">${renglones}</ul>
        <div class="comanda-total"><span>Total</span><span>${soles(totalCarrito())}</span></div></div>`
      : `<p class="vacio">Todavía no agregaste nada. <a href="#" data-acc="ir" data-p="carta">Ver la carta</a></p>`}
    <a href="#" class="enlace" data-acc="ir" data-p="carta">+ Agregar más</a>
    <label class="campo">Nota para todo el pedido <span class="ayuda">Opcional. Ej: traer las bebidas primero</span>
      <input id="notaPedido" maxlength="500" value="${esc(S.notaPedido)}"></label>
    <button class="btn btn-primario btn-grande" data-acc="enviar" ${cuenta && !S.enviando ? '' : 'disabled'}>
      ${S.enviando ? 'Enviando…' : S.editando ? 'Guardar cambios' : 'Enviar a cocina'}</button>
    <p class="pequeno texto-gris centro">Llega directo a la cocina con tu número de mesa. Pagas al final.</p>
  </main>`;
}

function vistaPedido() {
  const p = ultimoPedido();
  if (!p) return `<div class="vacio-total"><p>No tienes pedidos activos.</p><button class="btn btn-primario" data-acc="ir" data-p="carta">Ver la carta</button></div>`;
  const E = ESTADOS[p.estado];
  const animar = S.selloVisto !== p.id + p.estado;
  S.selloVisto = p.id + p.estado;
  const pasos = ['Recibido', 'En el horno', 'Listo', 'Servido'].map((t, i) => `<li class="${i < E.paso ? 'hecho' : i === E.paso ? 'aqui' : ''}"${i === E.paso ? ' aria-current="step"' : ''}><span>${t}</span></li>`).join('');
  const activos = pedidosActivos();
  const items = activos.flatMap((x) => x.items);
  const total = activos.reduce((a, x) => a + Number(x.total), 0);
  const puedePagar = totalCuenta() > 0;
  return `<main class="contenedor medio pagina"><div class="estado-zona">
    <section class="panel estado-sello" aria-live="polite">
      <p class="meta-pedido">Pedido N° ${numPedido(p.id)} · Mesa ${p.mesa ?? ''} · ${hora(p.created_at)}</p>
      <span class="estado-grande ${E.color} ${animar ? 'nuevo-sello' : ''}">${E.sello}</span>
      <p class="estado-texto">${E.texto}</p>
      <ol class="pasos" aria-label="Avance del pedido">${pasos}</ol>
      ${p.estado === 'nuevo' ? `<div class="fila-botones">
        <button class="btn btn-borde" data-acc="editar" data-id="${p.id}">Cambiar pedido</button>
        <button class="btn btn-peligro" data-acc="pcancelar" data-id="${p.id}">Cancelar</button></div>` : ''}
      ${puedePagar ? `<button class="btn ${p.estado === 'nuevo' ? 'btn-borde' : 'btn-primario'} btn-grande" data-acc="ir" data-p="pago">Pedir la cuenta</button>` : ''}
      ${p.estado === 'pagado' ? `<button class="btn btn-primario btn-grande" data-acc="ir" data-p="resena">Calificar mi visita</button>` : ''}
    </section>
    <section class="panel">
      <div class="panel-cab"><h2>Tu cuenta</h2><span class="pastilla">N° ${numPedido(p.id)}</span></div>
      <ul class="lineas">${items.map((o) => `<li class="renglon simple"><span class="cant">${o.cantidad}</span><span class="r-cuerpo"><span class="nombre">${esc(o.nombre)}</span>${o.nota ? `<span class="nota">“${esc(o.nota)}”</span>` : ''}</span><span class="precio">${soles(o.cantidad * o.precio_unitario)}</span></li>`).join('')}</ul>
      <div class="comanda-total"><span>Total</span><span>${soles(total)}</span></div>
      ${otrosPidieron() ? `<p class="pequeno texto-gris" style="margin-top:8px">Toda la mesa ${S.mesa?.numero ?? ''} lleva ${soles(S.cuentaMesa.total)}.</p>` : ''}
      <a href="#" class="enlace" data-acc="ir" data-p="carta">+ Pedir algo más</a>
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
      ${S.cuentaMesa?.items?.length ? `<details class="detalle-cuenta"><summary>Ver detalle (${S.cuentaMesa.items.reduce((a, i) => a + i.cantidad, 0)} productos)</summary>
        <ul class="lineas">${S.cuentaMesa.items.map((o) => `<li class="renglon simple"><span class="cant">${o.cantidad}</span><span class="r-cuerpo"><span class="nombre">${esc(o.nombre)}</span></span><span class="precio">${soles(o.cantidad * o.precio_unitario)}</span></li>`).join('')}</ul></details>` : ''}
      ${S.cuentaMesa?.en_cocina ? `<p class="aviso" style="margin-top:10px;text-align:left">Todavía hay ${S.cuentaMesa.en_cocina === 1 ? '1 pedido' : S.cuentaMesa.en_cocina + ' pedidos'} en la cocina. Puedes pedir la cuenta igual; se cobra cuando esté todo listo.</p>` : ''}
    </div>
    ${total ? '' : '<p class="aviso">Tu mesa todavía no tiene nada por pagar.</p>'}
    <h2 class="sub-pagina">¿Cómo vas a pagar?</h2>
    <div class="metodos grande">${Object.entries(METODOS).map(([k, t]) => `<button class="metodo ${S.metodo === k ? 'activo' : ''}" data-acc="metodo" data-m="${k}" aria-pressed="${S.metodo === k}">${ICONOS['pago_' + k]}${t}</button>`).join('')}</div>
    ${S.metodo === 'yape' && L.qr_yape_url ? `<div class="panel centro qr-pago"><img src="${esc(L.qr_yape_url)}" alt="Código QR para pagar a ${esc(L.nombre)}"><p>Escanea y paga ${soles(total)}. Luego muestra la constancia al mozo.</p></div>` : ''}
    ${S.metodo === 'yape' && !L.qr_yape_url ? `<p class="aviso">El mozo te acerca el QR de Yape o Plin a la mesa.</p>` : ''}
    ${S.metodo === 'tarjeta' ? `<p class="aviso">El mozo te acerca el POS a la mesa.</p>` : ''}
    ${S.avisos.cuenta ? `<p class="aviso ok">${ICONOS.checkChico} Ya pedimos tu cuenta (${hora(S.avisos.cuenta)}). El mozo viene en un momento.</p>` : ''}
    <button class="btn btn-primario btn-grande" data-acc="llamar" data-t="cuenta" ${S.metodo && total ? '' : 'disabled'}>${S.avisos.cuenta ? 'Avisar otra vez' : 'Pedir la cuenta'}</button>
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
  const lista = destacados();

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
    case 'siguiente': S.destacado = (S.destacado + 1) % lista.length; S.giro += 120; S.cambioPizza = true; break;
    case 'anterior': S.destacado = (S.destacado - 1 + lista.length) % lista.length; S.giro -= 120; S.cambioPizza = true; break;
    case 'ira': { const n = Number(b.dataset.n); S.giro += (n - S.destacado) * 120; S.destacado = n; S.cambioPizza = true; break; }
    case 'cat': {
      S.cat = b.dataset.id;
      $$('.tab').forEach((t) => t.classList.toggle('activo', t === b));
      document.getElementById('cat-' + S.cat)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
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
      if (ya) ya.cantidad += S.cant; else S.carrito.push({ plato_id: S.sel.id, tamano: S.tamano, cantidad: S.cant, nota });
      guardar();
      toast(`Agregado: ${S.cant} × ${S.sel.nombre}${S.tamano === 'grande' ? ' grande' : ''}`);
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
    case 'metodo': S.metodo = b.dataset.m; break;
    case 'llamar': {
      const tipo = b.dataset.t;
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
  toast(S.editando ? 'Cambios guardados' : '¡Pedido enviado a cocina!');
  S.carrito = []; S.notaPedido = ''; S.editando = null;
  await refrescarPedidos();
  S.pantalla = 'pedido';
  render();
  window.scrollTo(0, 0);
}

iniciar();
