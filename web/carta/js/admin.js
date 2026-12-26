// =========================================================
// PANEL DEL DUEÑO
// Secciones: Resumen · Sala · Caja · Carta · Categorías · Mesas y QR · Mi local
// Todo lo protege Supabase con RLS: solo el dueño puede cambiar su local.
// =========================================================
const app = $('#app');
const modalRaiz = $('#modal');
const A = { usuario: null, local: null, seccion: 'resumen', categorias: [], platos: [], mesas: [], pedidos: [], llamadas: [], sonido: true };

const SECCIONES = [
  ['resumen', 'Hoy', 'hoy', 'servicio'], ['sala', 'Sala', 'sala', 'servicio'], ['cocina', 'Cocina', 'fuego', 'servicio'], ['caja', 'Caja', 'caja', 'servicio'],
  ['platos', 'Carta', 'menu', 'config'], ['categorias', 'Categorías', 'etiqueta', 'config'], ['mesas', 'Mesas y QR', 'qr', 'config'], ['local', 'Mi local', 'tienda', 'config']
];
const METODOS = { efectivo: 'Efectivo', yape: 'Yape o Plin', tarjeta: 'Tarjeta' };

exigirLogin(app, 'Panel del dueño', async (usuario) => {
  A.usuario = usuario;
  const locales = await misLocales(usuario);
  if (!locales.length) return pantallaSinLocal();
  A.local = locales[0];
  await cargarTodo();
  A.llamadas.forEach((l) => _avisadas.set(l.id, l.created_at));
  pintar();
  escucharCambios();
  setInterval(() => { if (['resumen', 'sala', 'cocina'].includes(A.seccion)) refrescarVivo(); }, 30000);
});

// ---------- Si la cuenta no tiene local todavía ----------
function pantallaSinLocal() {
  app.innerHTML = `<div class="login-caja"><form id="form-nuevo-local">
    <span class="marca-toca">Carta digital · Panel del dueño</span>
    <h1>Crea tu local</h1>
    <p class="texto-gris">Tu cuenta (${esc(A.usuario.email)}) aún no tiene un local. Crea uno nuevo aquí.</p>
    <label class="campo">Nombre del local<input name="nombre" required maxlength="80" placeholder="Ej: Pizzería Demo"></label>
    <label class="campo">Dirección web (solo minúsculas, números y guiones)
      <input name="slug" required pattern="[a-z0-9\\-]+" maxlength="40" placeholder="pizzeria-demo"></label>
    <button class="btn btn-primario btn-grande">Crear local</button>
    <button class="btn btn-texto" type="button" onclick="salir()">Salir</button>
  </form></div>`;
  const f = $('#form-nuevo-local');
  f.nombre.oninput = () => { f.slug.value = aSlug(f.nombre.value); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const { error } = await db.from('locales').insert({ nombre: f.nombre.value.trim(), slug: f.slug.value.trim(), dueno_id: A.usuario.id });
    if (error) return toast(error.code === '23505' ? 'Esa dirección ya la usa otro local, prueba otra.' : mensajeError(error), 4000);
    location.reload();
  };
}

function aSlug(t) {
  return t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

// ---------- Datos ----------
async function cargarTodo() {
  const id = A.local.id;
  const [cats, platos, mesas] = await Promise.all([
    db.from('categorias').select('*').eq('local_id', id).order('orden').order('nombre'),
    db.from('platos').select('*').eq('local_id', id).order('orden').order('nombre'),
    db.from('mesas').select('*').eq('local_id', id).order('numero')
  ]);
  A.categorias = cats.data || [];
  A.platos = platos.data || [];
  A.mesas = mesas.data || [];
  await cargarPedidosHoy();
}

// Pedidos de hoy + llamadas sin atender
async function cargarPedidosHoy() {
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const [ped, lla] = await Promise.all([
    db.from('pedidos')
      .select('id, estado, total, nota, metodo_pago, mesa_id, created_at, mesas(numero), pedido_items(nombre_plato, cantidad)')
      .eq('local_id', A.local.id).gte('created_at', hoy.toISOString())
      .order('created_at', { ascending: false }),
    db.from('llamadas').select('id, mesa_id, tipo, metodo_pago, atendida, created_at')
      // Una llamada sin atender de hace más de 12 horas ya no es de este turno: no se muestra
      .eq('local_id', A.local.id).eq('atendida', false).gte('created_at', new Date(Date.now() - 12 * 3600e3).toISOString())
      .order('created_at', { ascending: true })
  ]);
  // Pedidos de antes de medianoche que siguen abiertos (no se pierden al cambiar el día)
  const abiertos = await db.from('pedidos')
    .select('id, estado, total, nota, metodo_pago, mesa_id, created_at, mesas(numero), pedido_items(nombre_plato, cantidad)')
    .eq('local_id', A.local.id).in('estado', ['nuevo', 'preparando', 'listo', 'entregado']);
  const deHoy = ped.data || [];
  const viejos = (abiertos.data || []).filter((p) => !deHoy.some((x) => x.id === p.id));
  A.pedidos = [...deHoy, ...viejos];
  A.llamadas = lla.data || [];
}

// En vivo: si llega un pedido o una llamada, se actualiza solo y suena
let _vivo, _sonarPendiente = false;
function escucharCambios() {
  // Si llegan varios cambios juntos, se recarga una vez; si alguno era una llamada, igual suena
  const alCambiar = (sonar) => () => {
    _sonarPendiente = _sonarPendiente || sonar;
    clearTimeout(_vivo);
    _vivo = setTimeout(() => { _sonarPendiente = false; refrescarVivo(); }, 300);
  };
  db.channel('panel-' + A.local.id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'pedidos', filter: `local_id=eq.${A.local.id}` }, alCambiar(false))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'llamadas', filter: `local_id=eq.${A.local.id}` }, alCambiar(true))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'llamadas', filter: `local_id=eq.${A.local.id}` }, alCambiar(false))
    .subscribe();
}
// Llamadas ya avisadas (id → hora). Si la mesa vuelve a llamar ("Avisar otra vez"), la hora cambia y suena de nuevo
const _avisadas = new Map();
async function refrescarVivo() {
  await cargarPedidosHoy();
  const nuevas = A.llamadas.filter((l) => _avisadas.get(l.id) !== l.created_at);
  A.llamadas.forEach((l) => _avisadas.set(l.id, l.created_at));
  if (nuevas.length && A.sonido) pitido();
  nuevas.forEach(avisoLlamada);
  if (['resumen', 'sala', 'cocina', 'caja'].includes(A.seccion) && !modalRaiz.innerHTML) pintar();
  else pintarPestanas();
}

// Aviso que aparece arriba a la derecha cuando una mesa llama, en cualquier pestaña
function avisoLlamada(l) {
  if (!l) return;
  let caja = $('#avisos-sala');
  if (!caja) { caja = document.createElement('div'); caja.id = 'avisos-sala'; caja.setAttribute('role', 'status'); document.body.appendChild(caja); }
  const el = document.createElement('div');
  el.className = 'aviso-llamada ' + l.tipo;
  el.innerHTML = `<span class="pend-mesa">${numMesa(l.mesa_id)}</span><span class="pend-txt"><b>${l.tipo === 'cuenta' ? 'Pide la cuenta' : 'Llamó al mozo'}</b>
    <small>Mesa ${numMesa(l.mesa_id)}${l.tipo === 'cuenta' && l.metodo_pago ? ' · paga con ' + METODOS[l.metodo_pago] : ' tiene una solicitud pendiente'}</small></span>
    <button class="btn btn-chico btn-primario">Ver sala</button>`;
  el.querySelector('button').onclick = () => { el.remove(); A.seccion = 'sala'; pintar(); };
  caja.prepend(el);
  setTimeout(() => el.remove(), 9000);
}

// En Netlify: https://carta.toca.pe/lo-de-moni/7 · En la compu (file://): index.html?local=...&mesa=...
const urlCarta = (mesa) => !URL_BONITAS
  ? new URL(`index.html?local=${A.local.slug}${mesa ? '&mesa=' + mesa : ''}`, location.href).href
  : `${location.origin}/${A.local.slug}${mesa ? '/' + mesa : ''}`;

const activos = () => A.pedidos.filter((p) => !['pagado', 'cancelado'].includes(p.estado));
const numMesa = (id) => A.mesas.find((m) => m.id === id)?.numero ?? '—';

// ---------- Dibujo general ----------
// Escritorio: menú a la izquierda. Celular: barra de abajo (Hoy · Sala · Cocina · Caja · Más)
function pintar() {
  const L = A.local;
  app.innerHTML = `<div class="admin">
    <aside class="lateral" aria-label="Menú del panel">
      <div class="lat-marca"><span class="marca-logo" aria-hidden="true">${L.logo_url ? `<img src="${esc(L.logo_url)}" alt="">` : ICONOS.pizza}</span>
        <span><b>${esc(L.nombre)}</b><small>Panel del dueño</small></span></div>
      <nav id="pestanas" class="lat-nav"></nav>
      <div class="lat-pie">
        <a class="lat-link" href="${urlCarta()}" target="_blank" rel="noopener">${ICONOS.menu}<span>Ver la carta</span>${ICONOS.externo}</a>
        <a class="lat-link" href="${conDemo('cocina.html')}" target="_blank" rel="noopener">${ICONOS.fuego}<span>Pantalla de cocina</span>${ICONOS.externo}</a>
        <button type="button" class="lat-link" onclick="salir()">${ICONOS.salir}<span>Salir</span></button>
      </div>
    </aside>
    <div class="cuerpo">
      <header class="barra-sup sec-${A.seccion}">
        <span class="marca-logo solo-movil" aria-hidden="true">${L.logo_url ? `<img src="${esc(L.logo_url)}" alt="">` : ICONOS.pizza}</span>
        <b class="ops-nombre solo-movil">${esc(L.nombre)}</b>
        <div class="nav-donde solo-compu"><small>${esc(SECCIONES.find((x) => x[0] === A.seccion)?.[3] === 'config' ? 'Configurar' : 'Servicio')}</small><h1 class="nav-titulo">${esc(SECCIONES.find((x) => x[0] === A.seccion)?.[1] || '')}</h1></div>
        <div class="nav-extra solo-compu" id="nav-extra"></div>
        <a class="btn btn-borde btn-chico solo-compu" href="${urlCarta()}" target="_blank" rel="noopener">${ICONOS.menu}Ver la carta</a>
        <a class="btn btn-borde btn-chico nav-btn-cocina" href="${conDemo('cocina.html')}" target="_blank" rel="noopener">${ICONOS.fuego}Cocina</a>
      </header>
      <main class="admin-main ${pintar.ultima !== A.seccion ? 'entra' : ''}" id="main">${({ resumen, sala, cocina, caja, platos, categorias, mesas, local })[A.seccion]()}</main>
      <footer class="pie-panel">
        <div class="pie-marca"><span class="marca-logo" aria-hidden="true">${L.logo_url ? `<img src="${esc(L.logo_url)}" alt="">` : ICONOS.pizza}</span><b>${esc(L.nombre)}</b><span class="pie-sep" aria-hidden="true"></span><span>Panel del dueño</span></div>
        <nav class="pie-links" aria-label="Atajos">
          <a href="${urlCarta()}" target="_blank" rel="noopener">${ICONOS.menu}<span>Ver la carta</span></a>
          <a href="${conDemo('cocina.html')}" target="_blank" rel="noopener">${ICONOS.fuego}<span>Pantalla de cocina</span></a>
          <button type="button" onclick="salir()">${ICONOS.salir}<span>Salir</span></button>
        </nav>
        <p class="pie-firma">Carta QR por <a href="https://toca.pe" target="_blank" rel="noopener">toca.pe</a></p>
      </footer>
    </div>
    <nav class="tabbar" id="tabbar" aria-label="Secciones"></nav>
    ${A.mas ? hojaMas() : ''}
  </div>`;
  pintar.ultima = A.seccion;
  pintarPestanas();
  if (A.seccion === 'mesas') pintarQRs();
  // En compu, lo que acompaña al título (fecha, avisos, botón principal) sube a la barra de arriba
  const extra = $('#nav-extra');
  if (extra) $('#main > .cab')?.querySelectorAll(':scope > :not(h1)').forEach((el) => extra.append(el.cloneNode(true)));
  if (A.seccion === 'platos') tablaPlatos();
}
function pintarPestanas() {
  const n = A.llamadas.length;
  const globo = (id) => id === 'sala' && n ? `<i class="globo">${n}</i>` : '';
  const boton = ([id, t, ic]) => `<button type="button" data-sec="${id}" class="${A.seccion === id ? 'activo' : ''}" ${A.seccion === id ? 'aria-current="page"' : ''}>${ICONOS[ic]}<span>${t}</span>${globo(id)}</button>`;
  const nav = $('#pestanas');
  if (nav) nav.innerHTML = `<p class="lat-grupo">Servicio</p>${SECCIONES.filter((x) => x[3] === 'servicio').map(boton).join('')}
    <p class="lat-grupo cfg">Configurar</p>${SECCIONES.filter((x) => x[3] === 'config').map(boton).join('')}`;
  const tb = $('#tabbar');
  const enConfig = SECCIONES.find((x) => x[0] === A.seccion)?.[3] === 'config';
  if (tb) tb.innerHTML = SECCIONES.filter((x) => x[3] === 'servicio').map(boton).join('')
    + `<button type="button" data-acc="mas" class="${enConfig || A.mas ? 'activo' : ''}">${ICONOS.mas3}<span>Más</span></button>`;
}
function hojaMas() {
  return `<div class="mas-fondo" data-acc="cerrarMas"><div class="mas-hoja" role="dialog" aria-modal="true" aria-label="Más opciones" data-dentro>
    <span class="agarre" aria-hidden="true"></span>
    <p class="lat-grupo cfg">Configurar</p>
    ${SECCIONES.filter((x) => x[3] === 'config').map(([id, t, ic]) => `<button type="button" class="mas-op ${A.seccion === id ? 'activo' : ''}" data-sec="${id}">${ICONOS[ic]}<span>${t}</span></button>`).join('')}
    <p class="lat-grupo atajos">Atajos</p>
    <a class="mas-op" href="${urlCarta()}" target="_blank" rel="noopener">${ICONOS.menu}<span>Ver la carta</span>${ICONOS.externo}</a>
    <button type="button" class="mas-op" onclick="salir()">${ICONOS.salir}<span>Salir</span></button>
  </div></div>`;
}

app.addEventListener('click', async (e) => {
  const sec = e.target.closest('[data-sec]');
  if (sec) {
    A.mas = false;
    A.seccion = sec.dataset.sec;
    const t = $('#toast'); if (t) t.hidden = true;
    window.scrollTo(0, 0);
    if (['resumen', 'sala', 'cocina', 'caja'].includes(A.seccion)) await cargarPedidosHoy();
    pintar();
    return;
  }
  const b = e.target.closest('[data-acc]');
  if (b?.dataset.acc === 'mas') { A.mas = !A.mas; pintar(); return; }
  if (b?.dataset.acc === 'cerrarMas') { if (!e.target.closest('[data-dentro]')) { A.mas = false; pintar(); } return; }
  if (b) acciones[b.dataset.acc]?.(b.dataset.id, b);
});

// ---------- RESUMEN ----------
const ETIQUETA_ESTADO = { nuevo: ['Nuevo', 'chip-amarilla'], preparando: ['En el horno', 'chip-rosada'], listo: ['Listo', 'chip-verde'], entregado: ['Servido', 'chip-tinta'], pagado: ['Pagado', 'chip-gris'], cancelado: ['Anulado', 'chip-gris'] };

function resumen() {
  const validos = A.pedidos.filter((p) => p.estado !== 'cancelado');
  const ventas = A.pedidos.filter((p) => p.estado === 'pagado').reduce((a, p) => a + Number(p.total), 0);
  const ocupadas = new Set(activos().map((p) => p.mesa_id)).size;
  const col = (titulo, estados, tono) => {
    const lista = A.pedidos.filter((p) => estados.includes(p.estado));
    return `<div class="ops-col"><div class="ops-col-cab"><span class="punto ${tono}"></span><b>${titulo}</b><span class="cuenta">${lista.length}</span></div>
      ${lista.length ? lista.map((p) => `<div class="mini-ticket"><div class="linea"><b>Mesa ${p.mesas?.numero ?? '—'}</b><span class="pequeno texto-gris">${hora(p.created_at)}</span></div>
        <p class="pequeno texto-gris">${(p.pedido_items || []).map((i) => `${i.cantidad}× ${esc(i.nombre_plato)}`).join(' · ')}</p>
        <b class="pequeno">${soles(p.total)}</b></div>`).join('') : '<p class="vacio chico">Nada por aquí</p>'}</div>`;
  };
  const tarde = A.pedidos.filter((p) => ['nuevo', 'preparando'].includes(p.estado) && Date.now() - new Date(p.created_at) > 15 * 60000);
  const pendientes = [
    ...A.llamadas.map((l) => `<div class="pendiente ${l.tipo}"><span class="pend-mesa">${numMesa(l.mesa_id)}</span>
      <span class="pend-txt"><b>${l.tipo === 'cuenta' ? 'Pide la cuenta' : 'Llama al mozo'}</b><small>${l.tipo === 'cuenta' && l.metodo_pago ? 'Paga con ' + METODOS[l.metodo_pago] + ' · ' : ''}desde las ${hora(l.created_at)}</small></span>
      ${l.tipo === 'cuenta' ? `<button class="btn btn-chico btn-cobrar" data-acc="irCaja" data-id="${l.mesa_id}">Cobrar</button>` : `<button class="btn btn-chico btn-borde" data-acc="atender" data-id="${l.mesa_id}">Ya fui</button>`}</div>`),
    ...tarde.map((p) => `<div class="pendiente tarde"><span class="pend-mesa">${p.mesas?.numero ?? '—'}</span>
      <span class="pend-txt"><b>Pedido demorado</b><small>${Math.floor((Date.now() - new Date(p.created_at)) / 60000)} min · ${ETIQUETA_ESTADO[p.estado][0]}</small></span>
      <a class="btn btn-chico btn-borde" href="${conDemo('cocina.html')}" target="_blank" rel="noopener">Ver cocina</a></div>`)
  ];
  const pagados = A.pedidos.filter((p) => p.estado === 'pagado');
  const porMetodo = (k) => pagados.filter((p) => p.metodo_pago === k).reduce((a, p) => a + Number(p.total), 0);
  const fecha = new Date().toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
  return `<div class="cab"><h1>Hoy</h1><span class="fecha"><i class="vivo" aria-hidden="true"></i>En vivo · ${fecha}</span></div>
    <div class="cifras">
      <div class="cifra"><span>Cobrado hoy</span><b>${soles(ventas)}</b></div>
      <div class="cifra"><span>Pedidos en curso</span><b>${activos().length}</b><small>${validos.length} en el día</small></div>
      <div class="cifra"><span>Mesas ocupadas</span><b>${ocupadas}<small> de ${A.mesas.length}</small></b></div>
    </div>
    <div class="consola">
      <div class="consola-izq">
      <section class="ahora ${pendientes.length ? '' : 'tranquilo'}" aria-label="Lo que necesita atención">
        <h2>${pendientes.length ? `Atiende ahora <span>${pendientes.length}</span>` : `${ICONOS.checkChico} Todo en orden`}</h2>
        ${pendientes.length ? `<div class="pendientes">${pendientes.join('')}</div>` : '<p class="texto-gris">Ninguna mesa está esperando. Aquí aparece quien llame al mozo, pida la cuenta o tenga un pedido demorado.</p>'}
      </section>
      <section aria-labelledby="t-curso"><h2 class="sub" id="t-curso">Pedidos en curso</h2>
      <div class="ops-cols">
        ${col('Nuevos', ['nuevo'], 'ambar')}${col('En el horno', ['preparando'], 'rojo')}${col('Listos / servidos', ['listo', 'entregado'], 'verde')}
      </div></section>
      </div>
      <div class="consola-der">
        <section class="hoja-panel" aria-labelledby="t-mesas">
          <div class="hoja-cab"><h2 id="t-mesas">Mesas</h2><button class="btn btn-texto btn-chico" data-sec="sala">Ver sala</button></div>
          ${A.mesas.length ? `<div class="platos-mesa">${A.mesas.slice().sort((a, b) => a.numero - b.numero).map((m) => {
            const ped = activos().filter((p) => p.mesa_id === m.id);
            const lla = A.llamadas.filter((l) => l.mesa_id === m.id);
            const demora = ped.some((p) => ['nuevo', 'preparando'].includes(p.estado) && Date.now() - new Date(p.created_at) > 15 * 60000);
            const [txt, cl] = lla.some((l) => l.tipo === 'cuenta') ? ['Cuenta', 'cuenta'] : lla.length ? ['Mozo', 'mozo'] : demora ? ['Demora', 'tarde'] : ped.length ? [soles(ped.reduce((a, p) => a + Number(p.total), 0)), 'ocupada'] : ['Libre', 'libre'];
            return `<button type="button" class="plato-mesa ${cl}" ${ped.length ? `data-acc="irCaja" data-id="${m.id}"` : 'data-sec="sala"'} ><span class="oculto-visual">Mesa </span><b>${m.numero}</b><span>${txt}</span></button>`;
          }).join('')}</div>
          <p class="leyenda"><span class="ley libre">Libre</span><span class="ley ocupada">Ocupada</span><span class="ley mozo">Llama</span><span class="ley cuenta">Pide cuenta</span><span class="ley tarde">Demora</span></p>`
          : '<p class="vacio chico">Crea tus mesas en "Mesas y QR".</p>'}
        </section>
        <section class="hoja-panel" aria-labelledby="t-caja">
          <div class="hoja-cab"><h2 id="t-caja">Caja de hoy</h2><button class="btn btn-texto btn-chico" data-sec="caja">Ir a caja</button></div>
          <ul class="metodos-hoy">${Object.entries(METODOS).map(([k, t]) => `<li><span>${ICONOS['pago_' + k] || ''}${t}</span><b>${soles(porMetodo(k))}</b></li>`).join('')}
            <li class="total"><span>Total cobrado</span><b>${soles(ventas)}</b></li></ul>
        </section>
      </div>
    </div>
    ${pasosFaltan() ? `<details class="pendiente-config"><summary>Te ${pasosFaltan() === 1 ? 'falta 1 paso' : `faltan ${pasosFaltan()} pasos`} para dejar tu carta lista</summary>
    <div class="tareas">
      ${paso(A.categorias.length > 0, 'Crea tus categorías', 'Ej: Pizzas, Bebidas.', 'categorias')}
      ${paso(A.platos.length > 0, 'Sube tu carta con precios', `${A.platos.length === 1 ? '1 producto cargado' : A.platos.length + ' productos cargados'}.`, 'platos')}
      ${paso(A.mesas.length > 0, 'Crea tus mesas e imprime los QR', `${A.mesas.length} mesas.`, 'mesas')}
      ${paso(!!A.local.qr_yape_url, 'Sube tu QR de Yape o Plin', 'Para que te paguen desde la mesa.', 'local')}
      ${paso(!!A.local.link_resena_google, 'Pega tu link de reseñas de Google', 'Para pedir reseñas a clientes felices.', 'local')}
    </div></details>` : ''}`;
}
const pasosFaltan = () => [A.categorias.length, A.platos.length, A.mesas.length, A.local.qr_yape_url, A.local.link_resena_google].filter((x) => !x).length;
function paso(hecho, titulo, sub, sec) {
  return `<div class="tarea ${hecho ? 'hecha' : ''}">
    <span class="marca-ok" aria-label="${hecho ? 'Hecho' : 'Pendiente'}">${hecho ? ICONOS.checkChico : ''}</span>
    <div style="flex:1;min-width:0"><b>${titulo}</b><div class="pequeno texto-gris">${sub}</div></div>
    <button class="btn ${hecho ? 'btn-texto' : 'btn-borde'} btn-chico" data-sec="${sec}">${hecho ? 'Ver' : 'Hacer'}</button></div>`;
}

// ---------- SALA: cómo está cada mesa ahora ----------
function sala() {
  const tarjetas = A.mesas.map((m) => {
    const ped = activos().filter((p) => p.mesa_id === m.id);
    const lla = A.llamadas.filter((l) => l.mesa_id === m.id);
    const cuenta = lla.find((l) => l.tipo === 'cuenta');
    const mozo = lla.find((l) => l.tipo === 'mozo');
    const total = ped.reduce((a, p) => a + Number(p.total), 0);
    const estado = cuenta ? ['Pide la cuenta', 'cuenta'] : mozo ? ['Llama al mozo', 'mozo'] : ped.length ? ['Ocupada', 'ocupada'] : ['Libre', 'libre'];
    return `<div class="mesa-card ${estado[1]}">
      <div class="linea"><b class="mesa-n">Mesa ${m.numero}</b><span class="estado-mesa">${estado[0]}</span></div>
      ${ped.length ? `<p class="pequeno texto-gris">${ped.length === 1 ? '1 pedido' : ped.length + ' pedidos'} · ${ETIQUETA_ESTADO[ped[0].estado][0]}</p><p class="mesa-total">${soles(total)}</p>` : '<p class="pequeno texto-gris">Sin pedidos</p>'}
      ${cuenta ? `<p class="pequeno">Paga con <b>${METODOS[cuenta.metodo_pago] || '—'}</b> · ${hora(cuenta.created_at)}</p>` : ''}
      ${mozo && !cuenta ? `<p class="pequeno">Desde las ${hora(mozo.created_at)}</p>` : ''}
      <div class="acciones">
        ${lla.length ? `<button class="btn btn-chico btn-borde" data-acc="atender" data-id="${m.id}">Ya fui</button>` : ''}
        ${ped.length ? (ped.some((p) => ['nuevo', 'preparando'].includes(p.estado))
          ? `<button class="btn btn-chico btn-borde" data-acc="irCaja" data-id="${m.id}">Ver cuenta</button>`
          : `<button class="btn btn-chico btn-cobrar" data-acc="irCaja" data-id="${m.id}">Cobrar</button>`) : ''}
      </div></div>`;
  }).join('');
  return `<div class="cab"><h1>Sala</h1><span class="pequeno texto-gris">Se actualiza solo. Suena cuando una mesa te llama.</span></div>
    ${A.mesas.length ? `<div class="grilla-sala">${tarjetas}</div>` : '<p class="vacio">Primero crea tus mesas en "Mesas y QR".</p>'}`;
}

// ---------- COCINA (vista rápida dentro del panel) ----------
function cocina() {
  const col = (titulo, estado, tono, boton, sig) => {
    const lista = A.pedidos.filter((p) => p.estado === estado).slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    return `<div class="ops-col"><div class="ops-col-cab"><span class="punto ${tono}"></span><b>${titulo}</b><span class="cuenta">${lista.length}</span></div>
      ${lista.length ? lista.map((p) => {
        const min = Math.floor((Date.now() - new Date(p.created_at)) / 60000);
        return `<div class="mini-ticket"><div class="linea"><b>Mesa ${p.mesas?.numero ?? '—'}</b><span class="chip ${min >= 15 ? 'chip-rosada' : min >= 10 ? 'chip-amarilla' : ''}">${min} min</span></div>
          <p class="pequeno">${(p.pedido_items || []).map((i) => `${i.cantidad}× ${esc(i.nombre_plato)}`).join('<br>')}</p>
          ${p.nota ? `<p class="pequeno texto-aviso">Nota: ${esc(p.nota)}</p>` : ''}
          <button class="btn btn-chico ${sig === 'entregado' ? 'btn-borde' : 'btn-primario'}" data-acc="mover" data-id="${p.id}" data-a="${sig}">${boton}</button></div>`;
      }).join('') : '<p class="vacio chico">Nada por aquí</p>'}</div>`;
  };
  return `<div class="cab"><h1>Cocina</h1><a class="btn btn-borde" href="${conDemo('cocina.html')}" target="_blank" rel="noopener">Abrir pantalla completa para la tablet</a></div>
    <div class="ops-cols" style="margin-top:0">
      ${col('Nuevos', 'nuevo', 'ambar', 'Meter al horno', 'preparando')}
      ${col('En el horno', 'preparando', 'rojo', 'Ya está listo', 'listo')}
      ${col('Para servir', 'listo', 'verde', 'Ya se sirvió', 'entregado')}
    </div>`;
}

// ---------- CAJA: cobrar y ver ventas por método ----------
function caja() {
  const pagados = A.pedidos.filter((p) => p.estado === 'pagado');
  const porMetodo = (k) => pagados.filter((p) => p.metodo_pago === k).reduce((a, p) => a + Number(p.total), 0);
  const total = pagados.reduce((a, p) => a + Number(p.total), 0);
  const pideCuenta = (mid) => A.llamadas.some((l) => l.mesa_id === mid && l.tipo === 'cuenta');
  const mesasAbiertas = [...new Set(activos().map((p) => p.mesa_id))].sort((a, b) => pideCuenta(b) - pideCuenta(a));
  return `<div class="cab"><h1>Caja</h1></div>
    <div class="cifras">
      <div class="cifra"><span>Cobrado hoy</span><b>${soles(total)}</b></div>
      ${Object.entries(METODOS).map(([k, t]) => `<div class="cifra"><span>${ICONOS['pago_' + k] || ''}${t}</span><b>${soles(porMetodo(k))}</b></div>`).join('')}
    </div>
    <h2 class="sub">Por cobrar</h2>
    ${mesasAbiertas.length ? `<div class="grilla-sala">${mesasAbiertas.map((mid) => {
      const ped = activos().filter((p) => p.mesa_id === mid);
      const pide = A.llamadas.find((l) => l.mesa_id === mid && l.tipo === 'cuenta');
      const t = ped.reduce((a, p) => a + Number(p.total), 0);
      const enCocina = ped.filter((p) => ['nuevo', 'preparando'].includes(p.estado));
      return `<div class="mesa-card ${pide ? 'cuenta' : 'ocupada'}" id="cobro-${mid}">
        <div class="linea"><b class="mesa-n">Mesa ${numMesa(mid)}</b>${pide ? `<span class="estado-mesa">Pide cuenta · ${METODOS[pide.metodo_pago] || ''}</span>` : ''}</div>
        <p class="pequeno texto-gris">${ped.flatMap((p) => p.pedido_items || []).map((i) => `${i.cantidad}× ${esc(i.nombre_plato)}`).join(' · ')}</p>
        <p class="mesa-total">${soles(t)}</p>
        ${enCocina.length ? `<div class="falta-cocina">${ICONOS.fuego}<span><b>Falta servir ${enCocina.length === 1 ? '1 pedido' : enCocina.length + ' pedidos'}</b>${enCocina.map((p) => `${ETIQUETA_ESTADO[p.estado][0]} · ${Math.floor((Date.now() - new Date(p.created_at)) / 60000)} min`).join(', ')}. Se cobra cuando salga todo.</span>
          <a class="btn btn-chico btn-borde" href="${conDemo('cocina.html')}" target="_blank" rel="noopener">Ver cocina</a></div>` : ''}
        ${enCocina.length ? '' : `<p class="kicker">Cobrar con</p>
        <div class="acciones">${Object.entries(METODOS).map(([k, tx]) => `<button class="btn btn-chico ${pide?.metodo_pago === k ? 'btn-cobrar' : 'btn-borde'}" data-acc="cobrar" data-id="${mid}" data-m="${k}">${tx}</button>`).join('')}</div>`}
      </div>`;
    }).join('')}</div>` : '<p class="vacio">No hay mesas por cobrar.</p>'}
    <h2 class="sub">Movimientos de hoy</h2>
    ${A.pedidos.length ? `<div class="tabla-wrap"><table>
      <thead><tr><th>Hora</th><th>Mesa</th><th>Pedido</th><th>Total</th><th>Estado</th><th>Pago</th><th><span class="oculto-visual">Acciones</span></th></tr></thead>
      <tbody>${A.pedidos.map((p) => {
        const [et, cl] = ETIQUETA_ESTADO[p.estado];
        return `<tr><td>${hora(p.created_at)}</td><td><b>${p.mesas?.numero ?? '—'}</b></td>
          <td>${(p.pedido_items || []).map((i) => `${i.cantidad}× ${esc(i.nombre_plato)}`).join('<br>')}</td>
          <td><b>${soles(p.total)}</b></td><td><span class="chip ${cl}">${et}</span></td>
          <td>${METODOS[p.metodo_pago] || '—'}</td>
          <td>${!['pagado', 'cancelado'].includes(p.estado) ? `<button class="btn btn-peligro btn-chico" data-acc="anular" data-id="${p.id}">Anular</button>` : ''}</td></tr>`;
      }).join('')}</tbody></table></div>` : '<p class="vacio">Todavía no hay pedidos hoy.</p>'}`;
}

// ---------- PLATOS ----------
function platos() {
  const nombreCat = (id) => A.categorias.find((c) => c.id === id)?.nombre || '—';
  return `<div class="cab"><h1>Carta</h1>
      <button class="btn btn-primario" data-acc="nuevoPlato" ${A.categorias.length ? '' : 'disabled title="Primero crea una categoría"'}>+ Nuevo producto</button></div>
    ${!A.categorias.length ? '<p class="aviso">Primero crea al menos una categoría.</p>' : ''}
    ${A.platos.length ? `<div class="tabla-wrap tabla-dt"><div class="dt-filtro-cat" id="dt-cats" role="group" aria-label="Filtrar por categoría">
        <button type="button" data-cat="" class="${!A.filtroCat ? 'activo' : ''}">Todas <i>${A.platos.length}</i></button>
        ${A.categorias.map((c) => `<button type="button" data-cat="${esc(c.nombre)}" class="${A.filtroCat === c.nombre ? 'activo' : ''}">${esc(c.nombre)} <i>${A.platos.filter((x) => x.categoria_id === c.id).length}</i></button>`).join('')}
      </div><table id="tabla-platos">
      <thead><tr><th class="c-foto">Foto</th><th>Producto</th><th class="c-cat">Categoría</th><th class="c-precio">Precio</th><th>¿Hay?</th><th><span class="oculto-visual">Acciones</span></th></tr></thead>
      <tbody>${A.platos.map((p) => `<tr class="fila-plato ${p.disponible ? '' : 'agotado'}">
        <td class="c-foto"><div class="miniatura">${dibujoPlato(p, A.categorias)}</div></td>
        <td class="c-nombre" data-order="${esc(p.nombre)}"><b>${esc(p.nombre)}</b><div class="pequeno texto-gris">${esc(nombreCat(p.categoria_id))} · ${soles(p.precio)}${p.precio_grande ? ` / grande ${soles(p.precio_grande)}` : ''}</div></td>
        <td class="c-cat">${esc(nombreCat(p.categoria_id))}</td><td class="c-precio" data-order="${Number(p.precio)}"><b>${soles(p.precio)}</b>${p.precio_grande ? `<div class="pequeno texto-gris">Grande ${soles(p.precio_grande)}</div>` : ''}</td>
        <td class="c-disp" data-order="${p.disponible ? 1 : 0}"><label class="interruptor"><input type="checkbox" role="switch" data-disp="${p.id}" ${p.disponible ? 'checked' : ''}>
          <span class="riel" aria-hidden="true"></span><span class="int-txt">${p.disponible ? 'Hay' : 'Agotado'}</span></label></td>
        <td class="c-acc"><button class="btn btn-borde btn-chico" data-acc="editarPlato" data-id="${p.id}">Editar</button></td>
      </tr>`).join('')}</tbody></table></div><p class="pequeno texto-gris" style="margin-top:10px">Si algo se acabó, apágalo: deja de salir en la carta al instante. Para borrar un producto, entra a Editar.</p>` : '<p class="vacio">Aún no tienes platos.</p>'}`;
}

// Tabla de productos con DataTables: búsqueda, orden, paginador y filtro por categoría
const DT_ES = {
  search: '', searchPlaceholder: 'Buscar producto…', lengthMenu: '_MENU_ por página',
  info: '_START_–_END_ de _TOTAL_ productos', infoEmpty: 'Sin productos', infoFiltered: '(de _MAX_)',
  zeroRecords: 'Ningún producto coincide con la búsqueda.', emptyTable: 'Aún no tienes platos.',
  paginate: { first: '«', last: '»', next: '›', previous: '‹' }, entries: { _: 'productos', 1: 'producto' },
  aria: { orderable: 'Ordenar por esta columna', orderableReverse: 'Invertir orden' }
};
function tablaPlatos() {
  const tabla = $('#tabla-platos');
  if (!tabla || !window.DataTable) return;
  const dt = new DataTable(tabla, {
    language: DT_ES, pageLength: 8, lengthMenu: [8, 15, 30, 50], stateSave: true, stateDuration: -1,
    order: [], autoWidth: false,
    columnDefs: [{ targets: [0, 5], orderable: false, searchable: false }, { targets: 4, searchable: false }],
    layout: { topStart: 'search', topEnd: 'pageLength', bottomStart: 'info', bottomEnd: 'paging' }
  });
  const porCat = () => dt.column(2).search((d) => !A.filtroCat || String(d).trim() === A.filtroCat);
  porCat().draw();
  $('#dt-cats').onclick = (e) => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    A.filtroCat = b.dataset.cat;
    $('#dt-cats').querySelectorAll('button').forEach((x) => x.classList.toggle('activo', x === b));
    porCat().page(0).draw();
  };
}

// Interruptor "Disponible / Agotado"
app.addEventListener('change', async (e) => {
  const id = e.target.dataset.disp;
  if (!id) return;
  const disponible = e.target.checked;
  const { error } = await db.from('platos').update({ disponible }).eq('id', id);
  if (error) { e.target.checked = !disponible; return toast(mensajeError(error)); }
  A.platos.find((p) => p.id === id).disponible = disponible;
  e.target.closest('label').querySelector('.int-txt').textContent = disponible ? 'Hay' : 'Agotado';
  e.target.closest('tr')?.classList.toggle('agotado', !disponible);
  toast(disponible ? 'Plato disponible' : 'Marcado como agotado (ya no sale en la carta)');
});

function formPlato(p = {}) {
  abrirModal(`<form id="f-plato" class="pila">
    <h3 style="font-size:22px">${p.id ? 'Editar plato' : 'Nuevo plato'}</h3>
    <label class="campo">Nombre<input name="nombre" required maxlength="80" value="${esc(p.nombre || '')}"></label>
    <label class="campo">Descripción<textarea name="descripcion" rows="3" maxlength="300">${esc(p.descripcion || '')}</textarea></label>
    <div class="fila" style="gap:12px">
      <label class="campo" style="flex:1 1 140px">Precio (S/)<input name="precio" type="number" min="0" step="0.10" required value="${p.precio ?? ''}"></label>
      <label class="campo" style="flex:1 1 180px">Categoría<select name="categoria_id" required>
        ${A.categorias.map((c) => `<option value="${c.id}" ${c.id === p.categoria_id ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></label>
    </div>
    <label class="campo">Precio tamaño grande (S/) <span class="ayuda">Solo para pizzas. Déjalo vacío si no tiene tamaño grande.</span>
      <input name="precio_grande" type="number" min="0.10" step="0.10" value="${p.precio_grande ?? ''}"></label>
    <label class="campo">Ingredientes <span class="ayuda">Separados por comas. Ej: tomate, mozzarella, albahaca</span>
      <input name="ingredientes" maxlength="300" value="${esc(p.ingredientes || '')}"></label>
    <label class="campo">Alérgenos <span class="ayuda">Separados por comas. Ej: gluten, lácteos</span>
      <input name="alergenos" maxlength="200" value="${esc(p.alergenos || '')}"></label>
    <div style="display:flex;gap:12px;align-items:center">
      <div class="miniatura" style="width:80px;height:80px" id="vista-foto">${p.id ? dibujoPlato(p, A.categorias) : miniFoto(null)}</div>
      <div class="campo" style="flex:1">Foto (JPG o PNG, ideal menos de 1 MB)${subirArchivo('foto', p?.foto_url ? 'Cambiar foto' : 'Subir foto')}</div>
    </div>
    <label class="campo-check"><input type="checkbox" name="disponible" ${p.disponible === false ? '' : 'checked'}> Disponible (desmarca si está agotado)</label>
    <div class="modal-pie">
      ${p.id ? `<button type="button" class="btn btn-peligro" data-acc-modal="borrarPlato">Borrar</button>` : ''}
      <button type="button" class="btn btn-texto" data-cerrar>Cancelar</button>
      <button class="btn btn-primario">Guardar</button>
    </div>
  </form>`);
  const bb = $('[data-acc-modal=borrarPlato]');
  if (bb) bb.onclick = () => acciones.borrarPlato(p.id);
  const f = $('#f-plato');
  f.foto.onchange = () => { const a = f.foto.files[0]; if (a) $('#vista-foto').innerHTML = `<img src="${URL.createObjectURL(a)}" alt="" style="width:100%;height:100%;object-fit:cover">`; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector('.btn-primario'); btn.disabled = true; btn.textContent = 'Guardando…';
    try {
      const datos = {
        nombre: f.nombre.value.trim(), descripcion: f.descripcion.value.trim() || null,
        precio: Number(f.precio.value), categoria_id: f.categoria_id.value,
        precio_grande: f.precio_grande.value ? Number(f.precio_grande.value) : null,
        ingredientes: f.ingredientes.value.trim() || null, alergenos: f.alergenos.value.trim() || null,
        orden: p.id ? p.orden : (A.platos.length ? Math.max(...A.platos.map((x) => x.orden || 0)) + 1 : 0),
        disponible: f.disponible.checked, local_id: A.local.id
      };
      if (f.foto.files[0]) datos.foto_url = await subirFoto(A.local.id, await achicarImagen(f.foto.files[0]));
      const q = p.id ? db.from('platos').update(datos).eq('id', p.id) : db.from('platos').insert(datos);
      const { error } = await q;
      if (error) throw error;
      cerrarModal(); toast('Plato guardado');
      await cargarTodo(); pintar();
    } catch (err) { toast(mensajeError(err), 4000); btn.disabled = false; btn.textContent = 'Guardar'; }
  };
}

// Reduce la foto a máx. 1200 px para que cargue rápido y no gaste el espacio gratis
function achicarImagen(archivo, max = 1200) {
  return new Promise((ok) => {
    if (!archivo.type.startsWith('image/') || archivo.type === 'image/gif') return ok(archivo);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      if (k === 1 && archivo.size < 600 * 1024) return ok(archivo);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => ok(b ? new File([b], 'foto.jpg', { type: 'image/jpeg' }) : archivo), 'image/jpeg', 0.82);
    };
    img.onerror = () => ok(archivo);
    img.src = URL.createObjectURL(archivo);
  });
}

// ---------- CATEGORÍAS ----------
function categorias() {
  const cuenta = (id) => A.platos.filter((p) => p.categoria_id === id).length;
  return `<div class="cab"><h1>Categorías</h1></div>
    <form id="f-cat" class="tarjeta" style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;margin-bottom:16px">
      <label class="campo" style="flex:1 1 200px">Nueva categoría<input name="nombre" required maxlength="40" placeholder="Ej: Postres"></label>
      <button class="btn btn-primario">Agregar</button></form>
    ${A.categorias.length ? `<div class="tabla-wrap"><table class="tabla-cats">
      <thead><tr><th>Orden</th><th>Nombre</th><th>Productos</th><th><span class="oculto-visual">Acciones</span></th></tr></thead>
      <tbody>${A.categorias.map((c, k) => `<tr>
        <td style="width:110px"><span class="mover">
          <button type="button" class="btn-icono" data-acc="moverCat" data-id="${c.id}" data-dir="-1" aria-label="Subir ${esc(c.nombre)}" ${k === 0 ? 'disabled' : ''}>${ICONOS.atras}</button>
          <button type="button" class="btn-icono abajo" data-acc="moverCat" data-id="${c.id}" data-dir="1" aria-label="Bajar ${esc(c.nombre)}" ${k === A.categorias.length - 1 ? 'disabled' : ''}>${ICONOS.atras}</button></span></td>
        <td><input value="${esc(c.nombre)}" data-nombrecat="${c.id}" maxlength="40" aria-label="Nombre de la categoría" style="width:100%;padding:8px 10px;border-radius:10px;border:1px solid var(--linea);background:var(--superficie-2);color:inherit"></td>
        <td class="c-cuenta">${cuenta(c.id)}<span class="solo-cel"> ${cuenta(c.id) === 1 ? 'producto' : 'productos'}</span></td>
        <td class="c-borrar"><button class="btn btn-peligro btn-chico" data-acc="borrarCat" data-id="${c.id}">Borrar</button></td></tr>`).join('')}
      </tbody></table></div><p class="pequeno texto-gris">Usa las flechas para cambiar el orden en la carta. El nombre se guarda solo al salir del campo.</p>` : '<p class="vacio">Aún no tienes categorías.</p>'}`;
}

app.addEventListener('submit', async (e) => {
  if (e.target.id === 'f-cat') {
    e.preventDefault();
    const nombre = e.target.nombre.value.trim();
    if (!nombre) return toast('Escribe el nombre de la categoría');
    if (A.categorias.some((c) => c.nombre.trim().toLowerCase() === nombre.toLowerCase())) return toast(`Ya tienes una categoría "${nombre}"`);
    const bt = e.target.querySelector('button'); if (bt.disabled) return; bt.disabled = true;
    const orden = A.categorias.length ? Math.max(...A.categorias.map((c) => c.orden)) + 1 : 0;
    const { error } = await db.from('categorias').insert({ nombre, orden, local_id: A.local.id });
    if (error) { bt.disabled = false; return toast(mensajeError(error)); }
    await cargarTodo(); pintar(); toast('Categoría creada');
  }
  if (e.target.id === 'f-mesa') {
    e.preventDefault();
    const hasta = Number(e.target.cantidad.value);
    const bt = e.target.querySelector('button'); if (bt.disabled) return; bt.disabled = true;
    const desde = (A.mesas.length ? Math.max(...A.mesas.map((m) => m.numero)) : 0) + 1;
    const filas = Array.from({ length: hasta }, (_, i) => ({ local_id: A.local.id, numero: desde + i }));
    const { error } = await db.from('mesas').insert(filas);
    if (error) { bt.disabled = false; return toast(mensajeError(error)); }
    await cargarTodo(); pintar(); toast(hasta === 1 ? `Mesa ${desde} creada` : `Mesas ${desde} a ${desde + hasta - 1} creadas`);
  }
});

app.addEventListener('focusout', async (e) => {
  const t = e.target;
  if (t.dataset.orden || t.dataset.nombrecat) {
    const id = t.dataset.orden || t.dataset.nombrecat;
    const cambio = t.dataset.orden ? { orden: Number(t.value) || 0 } : { nombre: t.value.trim() };
    const c = A.categorias.find((x) => x.id === id);
    if (cambio.nombre === '') { t.value = c.nombre; return toast('El nombre no puede quedar vacío'); }
    if (c[Object.keys(cambio)[0]] === Object.values(cambio)[0]) return;
    const { error } = await db.from('categorias').update(cambio).eq('id', id);
    if (error) return toast(mensajeError(error));
    Object.assign(c, cambio); toast('Guardado');
  }
});

// ---------- MESAS Y QR ----------
function mesas() {
  return `<div class="cab"><h1>Mesas y QR</h1>
      <button class="btn btn-primario" onclick="window.print()" ${A.mesas.length ? '' : 'disabled'}>Imprimir QRs</button></div>
    <form id="f-mesa" class="tarjeta" style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;margin-bottom:26px">
      <label class="campo" style="flex:0 1 200px">¿Cuántas mesas agregar?<input name="cantidad" type="number" min="1" max="50" value="1" required></label>
      <button class="btn btn-primario">Agregar mesas</button>
      <p class="pequeno texto-gris" style="margin:0;flex-basis:100%">Cada mesa tiene su propio QR. Al escanearlo, el cliente ve la carta y su pedido llega con el número de mesa.</p>
    </form>
    <div id="zona-impresion">
      ${A.mesas.length ? `<div class="grilla-mesas">${A.mesas.map((m, i) => `<div class="tarjeta-qr pag-${['tomate', 'albahaca', 'chicha', 'cobalto', 'mostaza'][i % 5]}">
        <div class="tq-cab"><span class="tq-local">${esc(A.local.nombre)}</span><span class="tq-mesa"><small>Mesa</small>${m.numero}</span></div>
        <div class="tq-figu"><div data-qr="${m.numero}"></div></div>
        <p class="tq-txt">Escanéame y pide<small>desde tu celular, sin esperar al mozo</small></p>
        <span class="tq-url">${esc(urlCarta(m.numero).replace(/^https?:\/\//, ''))}</span>
        <div class="tq-acc no-imprimir"><a class="btn btn-borde btn-chico" href="${urlCarta(m.numero)}" target="_blank" rel="noopener">Probar</a>
          <button class="btn btn-texto btn-chico tq-borrar" data-acc="borrarMesa" data-id="${m.id}">Borrar mesa</button></div>
      </div>`).join('')}</div>` : '<p class="vacio">Aún no tienes mesas.</p>'}
    </div>`;
}

function pintarQRs() {
  if (typeof qrcode === 'undefined') return;
  $$('[data-qr]').forEach((el) => {
    const qr = qrcode(0, 'M');
    qr.addData(urlCarta(el.dataset.qr));
    qr.make();
    el.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  });
}

// Botón "Subir foto" en español (el campo de archivo del navegador sale en inglés)
function subirArchivo(nombre, texto) {
  return `<label class="subir"><input name="${nombre}" type="file" accept="image/*" class="oculto-visual">${ICONOS.foto}<span>${texto}</span><small>Ningún archivo elegido</small></label>`;
}
document.addEventListener('change', (e) => {
  const lab = e.target.closest('.subir');
  if (lab) lab.querySelector('small').textContent = e.target.files[0]?.name || 'Ningún archivo elegido';
});

// Aviso con "Deshacer" (para el cobro)
function toastDeshacer(msg, deshacer) {
  toast(msg, 8000);
  const t = $('#toast');
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'toast-deshacer'; b.textContent = 'Deshacer';
  b.onclick = () => { t.hidden = true; deshacer(); };
  t.append(' ', b);
}

// ---------- MI LOCAL ----------
function local() {
  const L = A.local;
  return `<div class="cab"><h1>Mi local</h1></div>
    <form id="f-local" class="form-local">
      <div class="pila fl-datos">
      <label class="campo">Nombre del local<input name="nombre" required maxlength="80" value="${esc(L.nombre)}"></label>
      <label class="campo">Dirección de la carta
        <input name="slug" required pattern="[a-z0-9\\-]+" maxlength="40" value="${esc(L.slug)}">
        <span class="ayuda">Tu carta: ${esc(urlCarta())}. Si la cambias, tendrás que volver a imprimir los QR.</span></label>
      <label class="campo">Link para reseñas de Google
        <input name="link_resena_google" type="url" placeholder="https://g.page/r/…/review" value="${esc(L.link_resena_google || '')}">
        <span class="ayuda">En tu Perfil de Empresa de Google: "Pedir reseñas" → copiar enlace.</span></label>
      </div>
      <div class="fl-imagenes">
        <div class="tarjeta pila">
          <b>Logo</b><div class="miniatura" style="width:90px;height:90px">${miniFoto(L.logo_url)}</div>
          ${subirArchivo('logo', L.logo_url ? 'Cambiar logo' : 'Subir logo')}</div>
        <div class="tarjeta pila">
          <b>QR de Yape / Plin</b><div class="miniatura" style="width:90px;height:90px">${L.qr_yape_url ? `<img src="${esc(L.qr_yape_url)}" alt="" style="width:100%;height:100%;object-fit:contain">` : ICONOS.foto}</div>
          ${subirArchivo('qr', L.qr_yape_url ? 'Cambiar QR' : 'Subir QR')}
          <span class="pequeno texto-gris">Desde tu app Yape: "Mi QR" → guardar imagen.</span></div>
      </div>
      <button class="btn btn-primario btn-grande fl-guardar">Guardar cambios</button>
    </form>`;
}

app.addEventListener('submit', async (e) => {
  if (e.target.id !== 'f-local') return;
  e.preventDefault();
  const f = e.target;
  const btn = f.querySelector('.btn-primario'); btn.disabled = true; btn.textContent = 'Guardando…';
  try {
    const datos = { nombre: f.nombre.value.trim(), slug: f.slug.value.trim(), link_resena_google: f.link_resena_google.value.trim() || null };
    if (f.logo.files[0]) datos.logo_url = await subirFoto(A.local.id, await achicarImagen(f.logo.files[0], 400));
    if (f.qr.files[0]) datos.qr_yape_url = await subirFoto(A.local.id, f.qr.files[0]); // el QR no se achica para que siga legible
    const { data, error } = await db.from('locales').update(datos).eq('id', A.local.id).select().single();
    if (error) throw error.code === '23505' ? new Error('Esa dirección ya la usa otro local.') : error;
    A.local = data; toast('Datos guardados'); pintar();
  } catch (err) { toast(mensajeError(err), 4000); btn.disabled = false; btn.textContent = 'Guardar cambios'; }
});

// ---------- Acciones de botones ----------
// La base no deja borrar en la cuenta demo: no devuelve error, solo no borra nada
const NO_BORRA = 'No se pudo borrar. En la demo no se borran productos, categorías ni mesas: apágalo como agotado o cámbiale el nombre.';
const acciones = {
  atender: async (mesaId) => {
    const ids = A.llamadas.filter((l) => l.mesa_id === mesaId).map((l) => l.id);
    const { error } = await db.from('llamadas').update({ atendida: true }).in('id', ids);
    if (error) return toast(mensajeError(error));
    await cargarPedidosHoy(); pintar(); toast('Listo, llamada atendida');
  },
  mover: (id, b) => cambiarEstado(id, b.dataset.a, { preparando: 'Al horno', listo: 'Listo para servir', entregado: 'Servido' }[b.dataset.a]),
  irCaja: async (mesaId) => { A.seccion = 'caja'; await cargarPedidosHoy(); pintar(); $('#cobro-' + mesaId)?.scrollIntoView({ block: 'center' }); },
  cobrar: (mesaId, b) => {
    const metodo = b.dataset.m;
    const ped = activos().filter((p) => p.mesa_id === mesaId);
    const enCocina = ped.filter((p) => ['nuevo', 'preparando'].includes(p.estado));
    if (enCocina.length) return toast(`La mesa ${numMesa(mesaId)} tiene ${enCocina.length === 1 ? '1 pedido' : enCocina.length + ' pedidos'} en cocina. Cobra cuando estén listos, o anúlalos en Movimientos.`, 5000);
    const t = ped.reduce((a, p) => a + Number(p.total), 0);
    confirmar(`¿Cobrar ${soles(t)} a la mesa ${numMesa(mesaId)}?`, `Se marca como pagado con ${METODOS[metodo]} y la mesa queda libre.`, 'Sí, cobrar', async () => {
      const antes = ped.map((p) => [p.id, p.estado]);
      const { error } = await db.from('pedidos').update({ estado: 'pagado', metodo_pago: metodo }).in('id', ped.map((p) => p.id));
      if (error) return toast(mensajeError(error));
      const ids = A.llamadas.filter((l) => l.mesa_id === mesaId).map((l) => l.id);
      if (ids.length) await db.from('llamadas').update({ atendida: true }).in('id', ids);
      A.llamadas = A.llamadas.filter((l) => !ids.includes(l.id)); // que el refresco en vivo no las crea "nuevas"
      await cargarPedidosHoy(); pintar();
      // Por si fue la mesa o el método equivocado: se puede deshacer unos segundos
      toastDeshacer(`Mesa ${numMesa(mesaId)} cobrada · ${METODOS[metodo]}`, async () => {
        for (const est of [...new Set(antes.map((x) => x[1]))]) {
          await db.from('pedidos').update({ estado: est, metodo_pago: null }).in('id', antes.filter((x) => x[1] === est).map((x) => x[0]));
        }
        if (ids.length) await db.from('llamadas').update({ atendida: false }).in('id', ids);
        await cargarPedidosHoy(); pintar(); toast('Cobro deshecho');
      });
    });
  },
  anular: (id) => confirmar('¿Cancelar este pedido?', 'Desaparece de la cocina y no suma a las ventas.', 'Sí, cancelar', () => cambiarEstado(id, 'cancelado', 'Pedido cancelado')),
  nuevoPlato: () => formPlato(),
  editarPlato: (id) => formPlato(A.platos.find((p) => p.id === id)),
  borrarPlato: (id) => {
    const p = A.platos.find((x) => x.id === id);
    confirmar(`¿Borrar "${p.nombre}"?`, 'Si solo se acabó por hoy, mejor márcalo como agotado.', 'Sí, borrar', async () => {
      const { data, error } = await db.from('platos').delete().eq('id', id).select('id');
      if (error) return toast(mensajeError(error));
      if (!data?.length) return toast(NO_BORRA, 5000);
      await cargarTodo(); pintar(); toast('Plato borrado');
    });
  },
  moverCat: async (id, b) => {
    const lista = A.categorias;
    const i = lista.findIndex((c) => c.id === id);
    const j = i + Number(b.dataset.dir);
    if (j < 0 || j >= lista.length) return;
    const nuevo = lista.slice(); [nuevo[i], nuevo[j]] = [nuevo[j], nuevo[i]];
    const res = await Promise.all(nuevo.map((c, k) => c.orden === k ? { error: null } : db.from('categorias').update({ orden: k }).eq('id', c.id)));
    const err = res.find((r) => r.error);
    if (err) return toast(mensajeError(err.error));
    nuevo.forEach((c, k) => { c.orden = k; });
    A.categorias = nuevo;
    pintar();
    $(`[data-acc=moverCat][data-id="${id}"][data-dir="${b.dataset.dir}"]`)?.focus();
  },
  borrarCat: (id) => {
    const c = A.categorias.find((x) => x.id === id);
    const n = A.platos.filter((p) => p.categoria_id === id).length;
    if (n) return toast(`"${c.nombre}" tiene ${n === 1 ? '1 producto' : n + ' productos'}. Muévelos a otra categoría o bórralos primero.`, 4500);
    confirmar(`¿Borrar la categoría "${c.nombre}"?`, 'No tiene productos. Deja de salir en la carta.', 'Sí, borrar', async () => {
      const { data, error } = await db.from('categorias').delete().eq('id', id).select('id');
      if (error) return toast(mensajeError(error));
      if (!data?.length) return toast(NO_BORRA, 5000);
      await cargarTodo(); pintar(); toast('Categoría borrada');
    });
  },
  borrarMesa: (id) => {
    const m = A.mesas.find((x) => x.id === id);
    if (activos().some((p) => p.mesa_id === id)) return toast(`La mesa ${m.numero} tiene pedidos sin cobrar. Cóbralos o anúlalos antes de borrarla.`, 5000);
    confirmar(`¿Borrar la mesa ${m.numero}?`, 'Su QR dejará de servir para pedir.', 'Sí, borrar', async () => {
      const { data, error } = await db.from('mesas').delete().eq('id', id).select('id');
      if (error) return toast(mensajeError(error));
      if (!data?.length) return toast(NO_BORRA, 5000);
      await cargarTodo(); pintar(); toast('Mesa borrada');
    });
  }
};

async function cambiarEstado(id, estado, msg) {
  const { error } = await db.from('pedidos').update({ estado }).eq('id', id);
  if (error) return toast(mensajeError(error));
  await cargarPedidosHoy(); pintar(); toast(msg);
}

// Sonido corto cuando una mesa llama (no necesita archivo de audio)
let _audio;
function pitido() {
  try {
    _audio = _audio || new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.16, 0.32].forEach((r, i) => {
      const o = _audio.createOscillator(), g = _audio.createGain();
      o.frequency.value = [880, 1175, 880][i];
      g.gain.setValueAtTime(0.0001, _audio.currentTime + r);
      g.gain.exponentialRampToValueAtTime(0.3, _audio.currentTime + r + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, _audio.currentTime + r + 0.2);
      o.connect(g).connect(_audio.destination); o.start(_audio.currentTime + r); o.stop(_audio.currentTime + r + 0.25);
    });
  } catch (_) { /* sin sonido */ }
}

// ---------- Ventanas (modal) ----------
function abrirModal(html) {
  modalRaiz.innerHTML = `<div class="modal-fondo"><div class="modal ancho" role="dialog" aria-modal="true">
    <button type="button" class="cerrar" data-cerrar aria-label="Cerrar">×</button>${html}</div></div>`;
  modalRaiz.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', cerrarModal));
  // Tocar fuera cierra solo si no hay un formulario (para no perder lo escrito)
  modalRaiz.querySelector('.modal-fondo').addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-fondo') && !modalRaiz.querySelector('form')) cerrarModal();
  });
  modalRaiz.querySelector('input:not([type=file]), textarea, .btn-rojo')?.focus();
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modalRaiz.innerHTML) cerrarModal(); });
function cerrarModal() { modalRaiz.innerHTML = ''; }

function confirmar(titulo, texto, boton, alConfirmar) {
  abrirModal(`<h3 style="font-size:22px">${esc(titulo)}</h3><p style="margin:0;color:var(--gris-osc)">${esc(texto)}</p>
    <button class="btn btn-rojo btn-grande" id="si-confirmar">${esc(boton)}</button>
    <button class="btn btn-borde btn-grande" data-cerrar>No, volver</button>`);
  $('#si-confirmar').onclick = async () => { cerrarModal(); await alConfirmar(); };
}
