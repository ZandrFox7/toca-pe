// =========================================================
// COCINA: tablero en vivo Nuevo → Preparando → Listo
// Usa la cuenta del dueño. Los pedidos llegan por "Realtime" de Supabase.
// =========================================================
const app = $('#app');
const C = { local: null, pedidos: [], vistos: new Set(), sonido: true, conectado: false, primeraCarga: true, turno: false };

// Cada etapa usa una copia de la comanda: amarilla (nueva), rosada (en cocina), blanca (lista)
const ETAPAS = [
  { id: 'nuevo', titulo: 'Nuevos', sello: 'Nuevo', hoja: 'blanca', tono: 'ambar', boton: 'Meter al horno', clase: 'btn-oscuro', sig: 'preparando' },
  { id: 'preparando', titulo: 'En el horno', sello: 'Horno', hoja: 'blanca', tono: 'rojo', boton: 'Ya está listo', clase: 'btn-primario', sig: 'listo', ant: 'nuevo' },
  { id: 'listo', titulo: 'Para servir', sello: 'Listo', hoja: 'blanca', tono: 'verde', boton: 'Ya se sirvió', clase: 'btn-verde', sig: 'entregado', ant: 'preparando' }
];

exigirLogin(app, 'Cocina', async (usuario) => {
  const locales = await misLocales(usuario);
  const slugPedido = new URLSearchParams(location.search).get('local');
  C.local = locales.find((l) => l.slug === slugPedido) || locales[0];
  if (!C.local) {
    app.innerHTML = `<div class="login-caja pila"><h1>Sin local asignado</h1>
      <p class="texto-gris">Esta cuenta todavía no es dueña de ningún local. Entra al <a href="admin.html">panel del dueño</a> para crear uno.</p>
      <button class="btn btn-borde" onclick="salir()">Salir</button></div>`;
    return;
  }
  document.title = 'Cocina · ' + C.local.nombre;
  dibujarBase();
  pedirTurno();
  await cargarPedidos();
  escucharCambios();
  setInterval(actualizarTiempos, 1000);
});

function dibujarBase() {
  app.innerHTML = `<header class="cab-cocina"><div class="contenedor">
      <div style="flex:1 1 240px"><h1>Cocina</h1><p class="sub">${esc(C.local.nombre)} · pedidos en vivo</p></div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px">
        <span class="chip" id="conexion" role="status"></span>
        <button class="btn btn-borde btn-chico" id="btn-sonido">${ICONOS.sonido}<span></span></button>
        <a class="btn btn-texto btn-chico" href="${conDemo('admin.html')}">Panel</a>
        <span class="reloj" id="reloj"></span>
      </div></div></header>
    <div class="fondo-tablero"><main class="tablero" id="tablero"></main>
    <p class="contenedor pequeno texto-gris" style="max-width:1500px;padding-bottom:24px">El reloj se pone ámbar a los 10 minutos y rojo a los 15. El pedido más antiguo siempre va arriba. Deja esta pantalla abierta en la tablet de cocina.</p></div>`;
  $('#btn-sonido').onclick = () => {
    if (sonidoBloqueado()) { try { _audio = _audio || new (window.AudioContext || window.webkitAudioContext)(); _audio.resume(); } catch (_) { /* nada */ } }
    else C.sonido = !C.sonido;
    if (C.sonido) pitido(); // el navegador exige un toque del usuario para permitir sonido
    pintarCabecera();
  };
  pintarCabecera();
}

// El navegador no deja sonar nada hasta que alguien toque la pantalla.
// Por eso la cocina empieza con un botón grande "Empezar turno".
function pedirTurno() {
  const capa = document.createElement('div');
  capa.className = 'capa-turno';
  capa.innerHTML = `<button class="turno-caja" type="button">
      <span class="turno-icono">${ICONOS.sonido}</span>
      <b>Empezar turno</b>
      <span>Toca aquí para que suene cada pedido nuevo.</span></button>`;
  document.body.appendChild(capa);
  capa.querySelector('button').focus();
  capa.onclick = () => {
    C.turno = true;
    try { _audio = _audio || new (window.AudioContext || window.webkitAudioContext)(); _audio.resume(); } catch (_) { /* nada */ }
    pitido();
    capa.remove();
    pintarCabecera();
  };
}

function sonidoBloqueado() {
  return C.sonido && (!_audio || _audio.state === 'suspended');
}

function pintarCabecera() {
  const bs = $('#btn-sonido');
  bs.classList.toggle('bloqueado', sonidoBloqueado());
  $('#btn-sonido span').textContent = !C.sonido ? 'Sonido apagado' : sonidoBloqueado() ? 'Toca para activar sonido' : 'Sonido activado';
  const cx = $('#conexion');
  cx.innerHTML = `<span class="punto" style="background:${C.conectado ? '#6EE7A8' : '#FFD25C'}"></span>${C.conectado ? 'Conectado' : 'Conectando…'}`;
}

let _carga = 0;
async function cargarPedidos() {
  const yo = ++_carga;
  const { data, error } = await db.from('pedidos')
    .select('id, estado, nota, total, created_at, mesas(numero), pedido_items(id, nombre_plato, cantidad, nota, created_at)')
    .eq('local_id', C.local.id)
    .in('estado', ['nuevo', 'preparando', 'listo'])
    .order('created_at', { ascending: true });
  if (yo !== _carga) return; // llegó una respuesta más nueva: esta ya está vieja
  if (error) { toast(mensajeError(error)); return; }

  // ¿Llegó algún pedido nuevo? → sonido
  const nuevos = data.filter((p) => p.estado === 'nuevo' && !C.vistos.has(p.id));
  const firma = (p) => (p.pedido_items || []).map((i) => i.cantidad + i.nombre_plato + (i.nota || '')).sort().join('|') + (p.nota || '');
  C.firmas = C.firmas || {};
  const cambiados = data.filter((p) => p.estado === 'nuevo' && C.firmas[p.id] != null && C.firmas[p.id] !== firma(p));
  if (cambiados.length && !nuevos.length && !C.primeraCarga && C.sonido) pitido();
  C.cambiados = new Set([...(C.cambiados || []), ...cambiados.map((p) => p.id)]);
  data.forEach((p) => { C.firmas[p.id] = firma(p); });
  if (nuevos.length && !C.primeraCarga && C.sonido) pitido();
  data.forEach((p) => C.vistos.add(p.id));
  const recienLlegados = C.primeraCarga ? new Set() : new Set(nuevos.map((p) => p.id));
  C.primeraCarga = false;
  C.pedidos = data;
  pintarTablero(recienLlegados);
}

// Si llegan muchos cambios seguidos, recargamos una sola vez
let _espera;
function recargarPronto() {
  clearTimeout(_espera);
  _espera = setTimeout(cargarPedidos, 300);
}

function escucharCambios() {
  db.channel('cocina-' + C.local.id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'pedidos', filter: `local_id=eq.${C.local.id}` }, recargarPronto)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'pedido_items' }, recargarPronto)
    .subscribe((estado) => {
      C.conectado = estado === 'SUBSCRIBED';
      pintarCabecera();
      if (C.conectado) cargarPedidos(); // por si se perdió algo mientras se reconectaba
    });
  // Respaldo: recarga cada 30 s por si la conexión en vivo falla
  setInterval(cargarPedidos, 30000);
}

function tiempo(p) {
  const seg = Math.max(0, Math.floor((Date.now() - new Date(p.created_at)) / 1000));
  const m = Math.floor(seg / 60);
  return { txt: pad2(m) + ':' + pad2(seg % 60), clase: p.estado === 'listo' ? 'verde' : m >= 15 ? 'rojo' : m >= 10 ? 'ambar' : '' };
}

function pintarTablero(recienLlegados = new Set()) {
  $('#tablero').innerHTML = ETAPAS.map((et) => {
    // En todas las columnas, el más antiguo arriba: es el más urgente
    const lista = C.pedidos.filter((p) => p.estado === et.id);
    return `<section class="columna" aria-label="${et.titulo}">
      <div class="columna-cab banda tono-${et.tono}"><h2>${et.titulo}</h2><span class="cuenta">${lista.length}</span></div>
      ${lista.length ? lista.map((p) => comanda(p, et, recienLlegados.has(p.id))).join('') : `<p class="vacio">${et.id === 'nuevo' ? 'Sin pedidos nuevos. Suena cuando llegue uno.' : 'Nada por aquí'}</p>`}
    </section>`;
  }).join('');
  const n = C.pedidos.filter((p) => p.estado === 'nuevo').length;
  document.title = (n ? `(${n}) ` : '') + 'Cocina · ' + C.local.nombre;
}

// Si la mesa tiene más de un pedido en cocina, se avisa en cada comanda para servirlos coordinados
function otrosDeMesa(p) {
  const deMesa = C.pedidos.filter((x) => x.mesas?.numero === p.mesas?.numero && p.mesas?.numero != null)
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  if (deMesa.length < 2) return '';
  return `<p class="misma-mesa">${deMesa.indexOf(p) + 1}° de ${deMesa.length} pedidos de esta mesa</p>`;
}

function comanda(p, et, nueva) {
  const t = tiempo(p);
  const items = (p.pedido_items || []).slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const grande = (n) => / \(grande\)$/.test(n);
  return `<article class="ticket papel tono-${et.tono} ${nueva ? 'llega' : ''} ${et.id === 'nuevo' ? 'sin-empezar' : ''}">
    <div class="arriba-ticket">
      <div><p class="mesa">Mesa ${p.mesas?.numero ?? '—'}</p>
        <p class="meta">Pedido ${numPedido(p.id)} · ${hora(p.created_at)}</p>${otrosDeMesa(p)}</div>
      <span class="timer ${t.clase}" data-timer="${p.id}">${ICONOS.reloj}<span>${t.txt}</span></span>
    </div>
    <span class="sello-etapa">${et.sello}</span>
    ${et.id === 'nuevo' && C.cambiados?.has(p.id) ? `<p class="cambio-aviso">${ICONOS.alerta}<span>El cliente cambió este pedido</span></p>` : ''}
    ${p.nota ? `<p class="nota-pedido">${ICONOS.alerta}<span>${esc(p.nota)}</span></p>` : ''}
    <ul class="items-ticket">${items.map((i) => `<li><span class="cant">${i.cantidad}</span><span class="nombre">${esc(i.nombre_plato.replace(/ \(grande\)$/, ''))}${grande(i.nombre_plato) ? ' <em>GRANDE</em>' : ''}</span>
      ${i.nota ? `<span class="nota">${esc(i.nota)}</span>` : ''}</li>`).join('')}</ul>
    <div class="acciones-ticket">
      <button class="btn btn-grande ${et.clase}" data-mover="${p.id}" data-a="${et.sig}">${et.boton}</button>
      ${et.ant ? `<button class="deshacer" data-mover="${p.id}" data-a="${et.ant}" aria-label="Devolver a ${ETAPAS.find((x) => x.id === et.ant).titulo}">${ICONOS.atras}Volver atrás</button>` : ''}
    </div>
  </article>`;
}

function actualizarTiempos() {
  const ahora = new Date();
  const r = $('#reloj');
  if (r) r.textContent = pad2(ahora.getHours()) + ':' + pad2(ahora.getMinutes());
  C.pedidos.forEach((p) => {
    const el = document.querySelector(`[data-timer="${p.id}"]`);
    if (!el) return;
    const t = tiempo(p);
    el.className = 'timer ' + t.clase;
    el.querySelector('span').textContent = t.txt;
  });
}

// Botones de mover pedido
app.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-mover]');
  if (!b) return;
  b.disabled = true;
  const id = b.dataset.mover;
  const estado = b.dataset.a;
  const { error } = await db.from('pedidos').update({ estado }).eq('id', id);
  if (error) { toast(mensajeError(error)); b.disabled = false; return; }
  // actualizamos al toque en pantalla (Realtime igual confirmará)
  const p = C.pedidos.find((x) => x.id === id);
  if (p) p.estado = estado;
  C.pedidos = C.pedidos.filter((x) => ['nuevo', 'preparando', 'listo'].includes(x.estado));
  pintarTablero();
  if (estado === 'entregado') deshacerServido(id, p);
  if (sonidoBloqueado()) pintarCabecera();
});

// Sonido corto generado por el navegador (no necesita archivo de audio)
let _audio;
function pitido() {
  try {
    _audio = _audio || new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.18].forEach((retraso, i) => {
      const o = _audio.createOscillator();
      const g = _audio.createGain();
      o.frequency.value = i ? 1046 : 784;
      g.gain.setValueAtTime(0.0001, _audio.currentTime + retraso);
      g.gain.exponentialRampToValueAtTime(0.35, _audio.currentTime + retraso + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, _audio.currentTime + retraso + 0.25);
      o.connect(g).connect(_audio.destination);
      o.start(_audio.currentTime + retraso);
      o.stop(_audio.currentTime + retraso + 0.3);
    });
  } catch (_) { /* sin sonido */ }
}

// "Ya se sirvió" sale de la pantalla: por si fue un toque por error, se puede deshacer 8 segundos
function deshacerServido(id, p) {
  $('#deshacer-servido')?.remove();
  const d = document.createElement('div');
  d.id = 'deshacer-servido'; d.className = 'deshacer-flotante'; d.setAttribute('role', 'status');
  d.innerHTML = `<span>Mesa ${p?.mesas?.numero ?? ''} servida</span><button type="button">Deshacer</button>`;
  document.body.appendChild(d);
  const quitar = setTimeout(() => d.remove(), 8000);
  d.querySelector('button').onclick = async () => {
    clearTimeout(quitar); d.remove();
    const { error } = await db.from('pedidos').update({ estado: 'listo' }).eq('id', id);
    if (error) return toast(mensajeError(error));
    await cargarPedidos(); toast('Listo, volvió a "Para servir"');
  };
}
