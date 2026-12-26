// =========================================================
// Conexión a Supabase + utilidades compartidas
// La "publishable key" es PÚBLICA: puede ir en el frontend sin problema.
// La seguridad la ponen las reglas RLS y las funciones del lado de Supabase.
// NUNCA pongas aquí la "secret key" / "service_role".
// =========================================================
const SUPABASE_URL = 'https://nmdxrcoxtbzzabmytdrd.supabase.co';
const SUPABASE_KEY = 'sb_publishable_cNK-uwVrxt1nOz_hZchy6A_0ZkzSDd_';

// Cuenta pública de la demo: con ?demo=1 el panel y la cocina entran solos con ella
// y muestran los pedidos REALES de la Pizzería Demo. Supabase no la deja borrar platos,
// categorías, mesas ni el local. Pon null para usar datos de prueba en memoria (js/demo.js).
const DEMO_CUENTA = { email: 'demo@pizzeria-demo.pe', clave: 'Demo-mzVqRfMLt9tQ2Y4j' };

// window.supabase viene del <script> de la librería (CDN) cargado en cada HTML
// Es una demo: el panel y la cocina entran solos. Con ?cuenta=1 se muestra el ingreso normal.
const MODO_DEMO = !!DEMO_CUENTA && !new URLSearchParams(location.search).has('cuenta');
const DEMO_FALSO = !DEMO_CUENTA && new URLSearchParams(location.search).has('demo') && typeof crearDemo === 'function';

// Direcciones bonitas (/lo-de-moni/7) solo existen donde está netlify.toml (Netlify / carta.toca.pe).
// En otros sitios (ej. toca.pe/carta en GitHub Pages) se usa index.html?local=...&mesa=...
const URL_BONITAS = /(^|\.)netlify\.app$|^carta\.toca\.pe$/.test(location.hostname);
const db = DEMO_FALSO ? crearDemo() : window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
// Mantiene el modo demo al ir del panel a la cocina y viceversa
const conDemo = (url) => MODO_DEMO ? url + (url.includes('?') ? '&' : '?') + 'demo=1' : url;
// La franja solo va en el panel y la cocina, nunca en la carta del cliente
if (MODO_DEMO && /(admin|cocina)(\.html)?$/.test(location.pathname)) document.addEventListener('DOMContentLoaded', () => {
  const b = document.createElement('div');
  b.className = 'banda-demo';
  b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'Aviso de demo');
  const carta = location.pathname.replace(/(admin|cocina)(\.html)?$/, '') + (location.protocol === 'file:' ? 'index.html' : '');
  b.innerHTML = DEMO_FALSO ? 'Modo demo: datos de prueba, nada se guarda.'
    : 'Demo en vivo<span class="banda-largo">: aquí llegan los pedidos que hagas desde la carta</span>. <a href="' + carta + '" target="_blank" rel="noopener">Abrir la carta (mesa 1)</a>';
  document.body.prepend(b);
  // La franja queda fija arriba; la barra de arriba se pega justo debajo (nada se mueve al desplazar)
  new ResizeObserver(() => document.documentElement.style.setProperty('--alto-banda', b.offsetHeight + 'px')).observe(b);
});

// ---------- Utilidades ----------
const $ = (sel, raiz = document) => raiz.querySelector(sel);
const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

function soles(n) {
  return 'S/ ' + Number(n || 0).toFixed(2);
}

// Escapa texto antes de meterlo en HTML (evita que un nombre con < > rompa la página)
function esc(txt) {
  return String(txt ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function inicial(txt) {
  return esc((String(txt || '?').trim()[0] || '?').toUpperCase());
}

// Foto del plato o, si no tiene, la inicial del nombre (se usa para logos)
function fotoHTML(url, nombre) {
  return url ? `<img src="${esc(url)}" alt="" loading="lazy">` : inicial(nombre);
}

// Foto del plato o, si no tiene, un ícono de cámara (panel del dueño)
function miniFoto(url) {
  return url ? `<img src="${esc(url)}" alt="" loading="lazy">` : ICONOS.foto;
}

let _toastTimer;
function toast(msg, ms = 2600) {
  let t = $('#toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    t.setAttribute('role', 'status');
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => (t.hidden = true), ms);
}

// Convierte errores de Supabase en un mensaje entendible
function mensajeError(err) {
  if (!err) return 'Ocurrió un error';
  const m = err.message || String(err);
  if (m.includes('Failed to fetch')) return 'Sin conexión. Revisa tu internet.';
  if (m.includes('Invalid login credentials')) return 'Correo o contraseña incorrectos.';
  if (m.includes('Email not confirmed')) return 'Primero confirma tu correo (revisa tu bandeja).';
  if (m.includes('Plato no disponible')) return 'Uno de tus productos se acaba de agotar.';
  if (m.includes('ya esta en cocina')) return 'La cocina ya empezó este pedido, así que ya no se puede cambiar ni cancelar.';
  if (m.includes('Cantidad invalida')) return 'La cantidad debe ser entre 1 y 99.';
  if (m.includes('Mesa no encontrada')) return 'Esta mesa ya no existe. Escanea de nuevo el QR.';
  if (m.includes('no tiene platos')) return 'Tu pedido está vacío.';
  if (m.includes('JWT') || m.includes('permission denied')) return 'Tu sesión venció. Vuelve a entrar.';
  return m;
}

const pad2 = (n) => String(n).padStart(2, '0');
function hora(fecha) {
  const d = new Date(fecha);
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}
// Número corto y legible del pedido (los 4 primeros caracteres del id)
// Número corto que se puede decir en voz alta ("el 417"): sale del id del pedido
function numPedido(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return String(100 + (h % 900));
}

// Sube una imagen al bucket público "fotos" en la carpeta del local y devuelve la URL pública
async function subirFoto(localId, archivo) {
  const ext = (archivo.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
  const ruta = `${localId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await db.storage.from('fotos').upload(ruta, archivo, { cacheControl: '3600', upsert: false });
  if (error) throw error;
  return db.storage.from('fotos').getPublicUrl(ruta).data.publicUrl;
}

// Íconos SVG simples (trazo), para no depender de librerías
const ICONOS = {
  menu: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4Z"/><path d="M5 17a3 3 0 0 1 3-3h11M9 8h6"/></svg>',
  bolsa: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 8h14l-1 12H6L5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
  hoy: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 13h4l2-6 4 12 2-6h4"/></svg>',
  sala: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>',
  fuego: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21a6 6 0 0 0 6-6c0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-4-2 2-3 5-3 8a6 6 0 0 0 6 6Z"/></svg>',
  caja: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h3"/></svg>',
  etiqueta: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12V4h8l10 10-8 8L3 12Z"/><circle cx="7.5" cy="8.5" r="1.3"/></svg>',
  qr: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2"/></svg>',
  tienda: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9 5.5 4h13L20 9M4 9h16v0a3 3 0 0 1-5.3 1.9A3 3 0 0 1 12 12a3 3 0 0 1-2.7-1.1A3 3 0 0 1 4 9ZM5 12v8h14v-8"/></svg>',
  mas3: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
  salir: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10"/></svg>',
  externo: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  atras: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
  mas: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  buscar: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  mesa: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 10h16M6 10v9M18 10v9M8 6h8"/></svg>',
  foto: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="12" cy="12" r="3.5"/><path d="M8 5l1.5-2h5L16 5"/></svg>',
  check: '<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  reloj: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  sonido: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
  alerta: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
  pizza: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 2.5v19M2.5 12h19M5.3 5.3l13.4 13.4M18.7 5.3 5.3 18.7"/></svg>',
  campana: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
  recibo: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>',
  checkChico: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  pago_efectivo: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/></svg>',
  pago_yape: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/></svg>',
  pago_tarjeta: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/></svg>',
  estrella: (lleno) => `<svg width="40" height="40" viewBox="0 0 24 24" fill="${lleno ? '#F2B630' : 'none'}" stroke="#E0A526" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/></svg>`
};

// ---------- Login del dueño (lo usan cocina.html y admin.html) ----------
// Muestra el formulario de ingreso dentro de "contenedor" y llama a alEntrar(usuario)
async function exigirLogin(contenedor, titulo, alEntrar) {
  const { data } = await db.auth.getSession();
  if (data.session) return alEntrar(data.session.user);
  // Demo pública: entra sola con la cuenta demo
  if (MODO_DEMO && DEMO_CUENTA) {
    const r = await db.auth.signInWithPassword({ email: DEMO_CUENTA.email, password: DEMO_CUENTA.clave });
    if (!r.error && r.data.user) return alEntrar(r.data.user);
  }

  let modo = 'entrar'; // entrar | crear
  const dibujar = (msg = '', tipo = 'error') => {
    contenedor.innerHTML = `<div class="login-caja"><form id="form-login">
      <span class="marca-toca">Carta digital · ${esc(titulo)}</span>
      <h1>${modo === 'entrar' ? 'Ingresa a tu local' : 'Crea tu cuenta'}</h1>
      <p class="texto-gris">${modo === 'entrar' ? 'Usa la cuenta del dueño del local.' : 'Es la cuenta del dueño. Con ella manejas tu carta y tu cocina.'}</p>
      ${msg ? `<p class="aviso ${tipo === 'error' ? 'aviso-error' : ''}" role="alert">${esc(msg)}</p>` : ''}
      <label class="campo">Correo<input type="email" name="email" required autocomplete="email"></label>
      <label class="campo">Contraseña<input type="password" name="clave" required minlength="6" autocomplete="${modo === 'entrar' ? 'current-password' : 'new-password'}"></label>
      <button class="btn btn-primario btn-grande" type="submit">${modo === 'entrar' ? 'Ingresar' : 'Crear cuenta'}</button>
      <a class="btn btn-borde btn-grande" href="${location.pathname}">Ver el demo sin cuenta</a>
      <button class="btn btn-texto" type="button" id="cambiar-modo">${modo === 'entrar' ? '¿No tienes cuenta? Crear una' : 'Ya tengo cuenta, ingresar'}</button>
    </form></div>`;
    $('#cambiar-modo').onclick = () => { modo = modo === 'entrar' ? 'crear' : 'entrar'; dibujar(); };
    $('#form-login').onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const email = f.get('email').trim();
      const password = f.get('clave');
      const env = e.target.querySelector('[type=submit]'); env.disabled = true; env.textContent = 'Un momento…';
      if (modo === 'entrar') {
        const { data, error } = await db.auth.signInWithPassword({ email, password });
        if (error) return dibujar(mensajeError(error));
        alEntrar(data.user);
      } else {
        const { data, error } = await db.auth.signUp({ email, password });
        if (error) return dibujar(mensajeError(error));
        if (!data.session) { modo = 'entrar'; return dibujar('Cuenta creada. Revisa tu correo para confirmarla y luego ingresa.', 'ok'); }
        alEntrar(data.user);
      }
    };
  };
  dibujar();
}

async function salir() {
  await db.auth.signOut();
  if (MODO_DEMO) location.href = location.pathname + '?cuenta=1';
  else location.reload();
}

// Locales del usuario que ingresó (normalmente uno)
async function misLocales(usuario) {
  const { data, error } = await db.from('locales').select('*').eq('dueno_id', usuario.id).order('created_at');
  if (error) throw error;
  return data || [];
}
