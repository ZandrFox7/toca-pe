// =========================================================
// COCINA: tablero en vivo Nuevo → Preparando → Listo
// Usa la cuenta del dueño. Los pedidos llegan por "Realtime" de Supabase.
// =========================================================
const app = $('#app');
// Productos ya hechos dentro de una comanda (se tachan con un toque). Se guardan en esta tablet.
const TACHADOS = new Set(JSON.parse(localStorage.getItem('cocina:tachados') || '[]'));
// Desde cuándo cada pedido está "Para servir" (lo que importa en el pase es cuánto lleva esperando)
const LISTO_DESDE = JSON.parse(localStorage.getItem('cocina:listoDesde') || '{}');
function marcarListo(p) {
  if (p.estado === 'listo' && !LISTO_DESDE[p.id]) LISTO_DESDE[p.id] = Date.now();
}
function guardarListos() {
  const vivos = new Set(C.pedidos.filter((p) => p.estado === 'listo').map((p) => p.id));
  Object.keys(LISTO_DESDE).forEach((id) => { if (!vivos.has(id)) delete LISTO_DESDE[id]; });
  localStorage.setItem('cocina:listoDesde', JSON.stringify(LISTO_DESDE));
}
const C = { local: null, pedidos: [], vistos: new Set(), sonido: true, conectado: false, primeraCarga: true, turno: false };

// Cada etapa usa una copia de la comanda: amarilla (nueva), rosada (en cocina), blanca (lista)
const ETAPAS = [
  { id: 'nuevo', titulo: 'Nuevos', sello: 'Nuevo', hoja: 'blanca', tono: 'ambar', pag: 'zapallo', boton: 'Meter al horno', clase: 'btn-oscuro', sig: 'preparando' },
  { id: 'preparando', titulo: 'En el horno', sello: 'Horno', hoja: 'blanca', tono: 'rojo', pag: 'tomate', boton: 'Ya está listo', clase: 'btn-primario', sig: 'listo', ant: 'nuevo' },
  { id: 'listo', titulo: 'Para servir', sello: 'Listo', hoja: 'blanca', tono: 'verde', pag: 'albahaca', boton: 'Ya se sirvió', clase: 'btn-verde', sig: 'entregado', ant: 'preparando' }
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
  actualizarTiempos();
  setInterval(actualizarTiempos, 1000);
});

const cartaUrl = () => URL_BONITAS
  ? `${location.origin}/${C.local.slug}`
  : new URL(`index.html?local=${C.local.slug}`, location.href).href;

function dibujarBase() {
  app.innerHTML = `<header class="cab-cocina"><div class="contenedor">
      <div style="flex:1 1 240px"><h1>Cocina</h1><p class="sub">${esc(C.local.nombre)} · pedidos en vivo</p></div>
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px">
        <span class="chip" id="conexion" role="status"></span>
        <button class="btn btn-borde btn-chico" id="btn-sonido">${ICONOS.sonido}<span></span></button>
        <nav class="nav-cocina" aria-label="Ir a">
          <a class="btn btn-texto btn-chico" href="${conDemo('admin.html')}">Panel</a>
          <a class="btn btn-texto btn-chico" href="${cartaUrl()}" target="_blank" rel="noopener">Ver la carta</a>
        </nav>
        <span class="reloj" id="reloj"></span>
      </div></div></header>
    <div class="fondo-tablero"><main class="tablero" id="tablero"></main>
    <footer class="pie-cocina"><div class="contenedor">
      <ul class="pie-leyenda" aria-label="Colores del reloj">
        <li><i class="pl-punto"></i>A tiempo</li><li><i class="pl-punto ambar"></i>10 min</li><li><i class="pl-punto rojo"></i>15 min o más</li>
      </ul>
      <p class="pie-ayuda">El pedido más antiguo va arriba. Toca un producto para tacharlo cuando esté hecho. Deja esta pantalla abierta en la tablet de cocina.</p>
      <p class="pie-firma"><b>${esc(C.local.nombre)}</b> · Carta QR · <a href="https://toca.pe" target="_blank" rel="noopener">toca.pe</a></p>
    </div></footer></div>`;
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

async function cargarPedidos() {
  const { data, error } = await db.from('pedidos')
    .select('id, estado, nota, total, created_at, mesas(numero), pedido_items(id, nombre_plato, cantidad, nota, created_at)')
    .eq('local_id', C.local.id)
    .in('estado', ['nuevo', 'preparando', 'listo'])
    .order('created_at', { ascending: true });
  if (error) { toast(mensajeError(error)); return; }

  // ¿Llegó algún pedido nuevo? → sonido
  const nuevos = data.filter((p) => p.estado === 'nuevo' && !C.vistos.has(p.id));
  if (nuevos.length && !C.primeraCarga && C.sonido) pitido();
  data.forEach((p) => C.vistos.add(p.id));
  const recienLlegados = C.primeraCarga ? new Set() : new Set(nuevos.map((p) => p.id));
  C.primeraCarga = false;
  C.pedidos = data;
  data.forEach(marcarListo); guardarListos();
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

// Nuevos y En el horno: minutos desde que pidieron (amarillo a los 10, rojo a los 15).
// Para servir: minutos esperando en el pase (rojo a los 4: se enfría).
function tiempo(p) {
  const listo = p.estado === 'listo';
  const desde = listo ? (LISTO_DESDE[p.id] || Date.now()) : new Date(p.created_at).getTime();
  const seg = Math.max(0, Math.floor((Date.now() - desde) / 1000));
  const m = Math.floor(seg / 60);
  const clase = listo ? (m >= 4 ? 'rojo' : 'verde') : m >= 15 ? 'rojo' : m >= 10 ? 'ambar' : '';
  return { txt: pad2(m) + ':' + pad2(seg % 60), clase, etiqueta: listo ? 'esperando' : 'desde que pidió' };
}

function pintarTablero(recienLlegados = new Set()) {
  $('#tablero').innerHTML = ETAPAS.map((et) => {
    // En todas las columnas, el más antiguo arriba: es el más urgente
    const lista = C.pedidos.filter((p) => p.estado === et.id).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    return `<section class="columna pag-${et.pag}" aria-label="${et.titulo}">
      <div class="columna-cab banda tono-${et.tono}"><h2>${et.titulo}</h2><span class="cuenta">${lista.length}</span></div>
      ${lista.length ? lista.map((p) => comanda(p, et, recienLlegados.has(p.id))).join('') : `<p class="vacio">${et.id === 'nuevo' ? 'Sin pedidos nuevos. Suena cuando llegue uno.' : 'Nada por aquí'}</p>`}
    </section>`;
  }).join('');
  const n = C.pedidos.filter((p) => p.estado === 'nuevo').length;
  document.title = (n ? `(${n}) ` : '') + 'Cocina · ' + C.local.nombre;
}

function comanda(p, et, nueva) {
  const t = tiempo(p);
  const items = (p.pedido_items || []).slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const grande = (n) => / \(grande\)$/.test(n);
  return `<article class="ticket papel tono-${et.tono} ${nueva ? 'llega' : ''} ${et.id === 'nuevo' ? 'sin-empezar' : ''}">
    <div class="arriba-ticket">
      <div><p class="mesa">Mesa ${p.mesas?.numero ?? '—'}</p>
        <p class="meta">Pedido ${numPedido(p.id)} · ${hora(p.created_at)}</p></div>
      <span class="timer-caja"><span class="timer ${t.clase}" data-timer="${p.id}">${ICONOS.reloj}<span>${t.txt}</span></span><small>${t.etiqueta}</small></span>
    </div>
    <span class="sello-etapa">${et.sello}</span>
    ${p.nota ? `<p class="nota-pedido">${ICONOS.alerta}<span>${esc(p.nota)}</span></p>` : ''}
    <div class="items-ticket" role="group" aria-label="Productos del pedido">${items.map((i) => `<div class="it ${TACHADOS.has(i.id) ? 'hecho' : ''}" data-tachar="${i.id}" role="button" tabindex="0" aria-pressed="${TACHADOS.has(i.id)}" title="Toca para tachar cuando esté hecho"><span class="cant">${i.cantidad}</span><span class="nombre">${esc(i.nombre_plato.replace(/ \(grande\)$/, ''))}${grande(i.nombre_plato) ? ' <em>GRANDE</em>' : ''}</span>
      ${i.nota ? `<span class="nota">${esc(i.nota)}</span>` : ''}</div>`).join('')}</div>
    <div class="acciones-ticket">
      <button class="btn btn-grande ${et.clase}" data-mover="${p.id}" data-a="${et.sig}">${et.boton}</button>
      ${et.ant ? `<button class="deshacer" data-mover="${p.id}" data-a="${et.ant}" aria-label="Volver atrás, a ${ETAPAS.find((x) => x.id === et.ant).titulo}">${ICONOS.atras}Volver atrás</button>` : ''}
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

// Tachar un producto ya hecho (toque o Enter)
function tachar(li) {
  const id = li.dataset.tachar;
  if (TACHADOS.has(id)) TACHADOS.delete(id); else TACHADOS.add(id);
  // Solo se guardan los de pedidos que siguen en pantalla
  const vivos = new Set(C.pedidos.flatMap((p) => (p.pedido_items || []).map((i) => i.id)));
  localStorage.setItem('cocina:tachados', JSON.stringify([...TACHADOS].filter((x) => vivos.has(x))));
  li.classList.toggle('hecho', TACHADOS.has(id));
  li.setAttribute('aria-pressed', TACHADOS.has(id));
}
app.addEventListener('keydown', (e) => { const li = e.target.closest?.('[data-tachar]'); if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tachar(li); } });

// Botones de mover pedido
app.addEventListener('click', async (e) => {
  const li = e.target.closest('[data-tachar]');
  if (li) return tachar(li);
  const b = e.target.closest('[data-mover]');
  if (!b) return;
  b.disabled = true;
  const id = b.dataset.mover;
  const estado = b.dataset.a;
  // Se guarda antes de esperar a la base: la recarga en vivo puede llegar primero
  const p0 = C.pedidos.find((x) => x.id === id);
  const antes = p0?.estado;
  const desde = p0 && LISTO_DESDE[id];
  const { error } = await db.from('pedidos').update({ estado }).eq('id', id);
  if (error) { toast(mensajeError(error)); b.disabled = false; return; }
  // actualizamos al toque en pantalla (Realtime igual confirmará)
  const p = C.pedidos.find((x) => x.id === id) || p0;
  if (p) { p.estado = estado; if (estado === 'listo') { delete LISTO_DESDE[p.id]; marcarListo(p); } }
  C.pedidos = C.pedidos.filter((x) => ['nuevo', 'preparando', 'listo'].includes(x.estado));
  guardarListos();
  pintarTablero();
  if (estado === 'entregado' && p) {
    // Un toque equivocado no hace desaparecer la comanda para siempre
    toast(`Mesa ${p.mesas?.numero ?? ''} servida`, 7000);
    const t = $('#toast');
    const d = document.createElement('button');
    d.type = 'button'; d.className = 'toast-deshacer'; d.textContent = 'Deshacer';
    d.onclick = async () => {
      t.hidden = true;
      const { error: e2 } = await db.from('pedidos').update({ estado: antes }).eq('id', p.id);
      if (e2) return toast(mensajeError(e2));
      p.estado = antes; if (!C.pedidos.includes(p)) C.pedidos.push(p);
      if (desde) LISTO_DESDE[p.id] = desde; marcarListo(p); guardarListos();
      pintarTablero();
    };
    t.append(' ', d);
  }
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
