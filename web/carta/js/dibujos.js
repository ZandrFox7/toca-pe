// =========================================================
// DIBUJOS: pizzas y bebidas hechas con SVG (sin fotos)
// Si el plato tiene foto subida por el dueño, se usa la foto.
// Si no, se dibuja una pizza con los ingredientes que dice el plato,
// o un vaso con el color de la bebida.
// =========================================================

// Número "al azar" pero siempre igual para el mismo nombre
function semilla(txt) {
  let h = 2166136261;
  for (const c of String(txt)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; };
}

let _idDibujo = 0;
const esBebida = (plato, categorias = []) => {
  const cat = categorias.find((c) => c.id === plato.categoria_id);
  return /bebida|trago|refresco|jugo|cerveza/i.test(cat?.nombre || '') ;
};

// Puntos dentro del círculo de la pizza, sin amontonarse
function puntos(r, cuantos, radio = 64, sep = 22) {
  const out = [];
  let intentos = 0;
  while (out.length < cuantos && intentos++ < 400) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * radio;
    const x = 100 + Math.cos(a) * d, y = 100 + Math.sin(a) * d;
    if (out.every((p) => Math.hypot(p[0] - x, p[1] - y) > sep)) out.push([x, y]);
  }
  return out;
}

function svgPizza(plato) {
  const id = 'pz' + (++_idDibujo);
  const r = semilla(plato.nombre);
  const ing = ((plato.ingredientes || '') + ' ' + plato.nombre).toLowerCase();
  const tieneTomate = !/cuatro quesos|4 quesos|blanca|bianca/.test(ing) || /tomate/.test(plato.ingredientes || '');
  const salsa = /bbq|barbacoa/.test(ing) ? '#7A2E17' : tieneTomate ? '#B9301B' : '#EBD39A';
  let capas = '';

  // Queso derretido: manchas claras
  for (const [x, y] of puntos(r, 22, 70, 12)) {
    capas += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(7 + r() * 8).toFixed(1)}" ry="${(5 + r() * 6).toFixed(1)}" transform="rotate(${(r() * 180).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="#F1D48A" opacity=".7"/>`;
  }
  if (/queso azul|parmesano|quesos/.test(ing)) {
    for (const [x, y] of puntos(r, 14, 66, 10)) capas += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(3 + r() * 3).toFixed(1)}" fill="${r() > .5 ? '#9FB0B5' : '#FFF6D8'}" opacity=".9"/>`;
  }
  // Manchas doradas del horno
  for (const [x, y] of puntos(r, 10, 64, 18)) capas += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(2 + r() * 4).toFixed(1)}" fill="#C9822E" opacity=".55"/>`;

  if (/pepperoni|salame|salami/.test(ing)) {
    for (const [x, y] of puntos(r, 9, 60, 26)) capas += `<g><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="11.5" fill="#A6271A"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9" fill="#C23A22"/><circle cx="${(x - 3).toFixed(1)}" cy="${(y - 2).toFixed(1)}" r="1.6" fill="#7E1A10"/><circle cx="${(x + 3).toFixed(1)}" cy="${(y + 3).toFixed(1)}" r="1.3" fill="#7E1A10"/></g>`;
  }
  if (/napolitana/.test(ing)) {
    for (const [x, y] of puntos(r, 7, 58, 30)) capas += `<g><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="12" fill="#D9442B" stroke="#A92B17" stroke-width="1.5"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" fill="none" stroke="#F08A6E" stroke-width="2" stroke-dasharray="3 3"/></g>`;
  }
  if (/chorizo/.test(ing)) {
    for (const [x, y] of puntos(r, 9, 60, 24)) capas += `<g><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9.5" fill="#8A2416"/><circle cx="${(x - 3).toFixed(1)}" cy="${(y - 2).toFixed(1)}" r="1.8" fill="#F3D6C4"/><circle cx="${(x + 3).toFixed(1)}" cy="${(y + 2).toFixed(1)}" r="1.5" fill="#F3D6C4"/><circle cx="${(x + 2).toFixed(1)}" cy="${(y - 4).toFixed(1)}" r="1.2" fill="#F3D6C4"/></g>`;
  }
  if (/pollo/.test(ing)) {
    for (const [x, y] of puntos(r, 10, 60, 20)) capas += `<path d="M${(x - 8).toFixed(1)} ${(y - 3).toFixed(1)} q4 -6 12 -3 q6 4 2 9 q-6 5 -12 1 z" fill="#E8C690" stroke="#B98B4E" stroke-width="1.2" transform="rotate(${(r() * 360).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
  }
  if (/cebolla/.test(ing)) {
    for (const [x, y] of puntos(r, 8, 60, 22)) capas += `<path d="M${(x - 8).toFixed(1)} ${(y + 3).toFixed(1)} a8 8 0 0 1 16 0" fill="none" stroke="#B04C8C" stroke-width="2.6" stroke-linecap="round" transform="rotate(${(r() * 360).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
  }
  if (/ají|aji/.test(ing)) {
    for (const [x, y] of puntos(r, 10, 62, 14)) capas += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="#F2B01E"/>`;
  }
  if (/jamón|jamon/.test(ing)) {
    for (const [x, y] of puntos(r, 8, 60, 22)) capas += `<rect x="${(x - 9).toFixed(1)}" y="${(y - 6).toFixed(1)}" width="18" height="12" rx="3" transform="rotate(${(r() * 90).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="#E79C95" stroke="#C9726B" stroke-width="1.2"/>`;
  }
  if (/piña|pina/.test(ing)) {
    for (const [x, y] of puntos(r, 9, 60, 20)) capas += `<path d="M${(x - 7).toFixed(1)} ${(y + 5).toFixed(1)} L${x.toFixed(1)} ${(y - 7).toFixed(1)} L${(x + 7).toFixed(1)} ${(y + 5).toFixed(1)} Z" fill="#F4C84A" stroke="#D9A72A" stroke-width="1.2" stroke-linejoin="round" transform="rotate(${(r() * 120).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
  }
  if (/champi|hongo|funghi/.test(ing)) {
    for (const [x, y] of puntos(r, 9, 60, 20)) capas += `<g transform="rotate(${(r() * 360).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})"><path d="M${(x - 9).toFixed(1)} ${y.toFixed(1)} a9 8 0 0 1 18 0 z" fill="#D8C2A0" stroke="#A88B64" stroke-width="1.2"/><rect x="${(x - 3).toFixed(1)}" y="${y.toFixed(1)}" width="6" height="7" rx="2" fill="#E9DBC2" stroke="#A88B64" stroke-width="1"/></g>`;
  }
  if (/aceituna|oliva/.test(ing)) {
    for (const [x, y] of puntos(r, 10, 62, 16)) capas += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.6" fill="none" stroke="#2A211F" stroke-width="3.4"/>`;
  }
  if (/pimiento|pimentón/.test(ing)) {
    for (const [x, y] of puntos(r, 7, 60, 20)) capas += `<path d="M${(x - 9).toFixed(1)} ${y.toFixed(1)} q9 -7 18 0" fill="none" stroke="#3E8E3A" stroke-width="3.6" stroke-linecap="round" transform="rotate(${(r() * 180).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
  }
  if (/albahaca|rúcula|rucula/.test(ing)) {
    for (const [x, y] of puntos(r, 6, 56, 28)) {
      const g = (r() * 360).toFixed(0);
      capas += `<g transform="rotate(${g} ${x.toFixed(1)} ${y.toFixed(1)})"><path d="M${x.toFixed(1)} ${(y - 11).toFixed(1)} C${(x + 9).toFixed(1)} ${(y - 5).toFixed(1)} ${(x + 8).toFixed(1)} ${(y + 8).toFixed(1)} ${x.toFixed(1)} ${(y + 11).toFixed(1)} C${(x - 8).toFixed(1)} ${(y + 8).toFixed(1)} ${(x - 9).toFixed(1)} ${(y - 5).toFixed(1)} ${x.toFixed(1)} ${(y - 11).toFixed(1)} Z" fill="#3F9B3A"/><path d="M${x.toFixed(1)} ${(y - 9).toFixed(1)} V${(y + 9).toFixed(1)}" stroke="#2C7429" stroke-width="1.2"/></g>`;
    }
  }
  if (/orégano|oregano|perejil/.test(ing)) {
    for (let i = 0; i < 40; i++) { const [x, y] = [100 + (r() - .5) * 140, 100 + (r() - .5) * 140]; if (Math.hypot(x - 100, y - 100) < 72) capas += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.1" fill="#4E7A2A"/>`; }
  }
  // Borde tostado
  let tostado = '';
  for (let i = 0; i < 14; i++) { const a = r() * Math.PI * 2, d = 82 + r() * 10; tostado += `<circle cx="${(100 + Math.cos(a) * d).toFixed(1)}" cy="${(100 + Math.sin(a) * d).toFixed(1)}" r="${(1.5 + r() * 3).toFixed(1)}" fill="#6B3A17" opacity=".55"/>`; }

  return `<svg viewBox="0 0 200 200" class="dibujo" aria-hidden="true">
    <defs>
      <radialGradient id="${id}b" cx=".45" cy=".4" r=".6"><stop offset=".78" stop-color="#E6B06A"/><stop offset=".93" stop-color="#C98A41"/><stop offset="1" stop-color="#9A5E25"/></radialGradient>
      <radialGradient id="${id}l" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient>
    </defs>
    <circle cx="100" cy="100" r="97" fill="url(#${id}b)"/>${tostado}
    <circle cx="100" cy="100" r="80" fill="${salsa}"/>
    <circle cx="100" cy="100" r="80" fill="none" stroke="#000" stroke-opacity=".12" stroke-width="3"/>
    ${capas}
    <circle cx="100" cy="100" r="97" fill="url(#${id}l)"/>
  </svg>`;
}

function svgBebida(plato) {
  const id = 'bb' + (++_idDibujo);
  const n = (plato.nombre + ' ' + (plato.ingredientes || '')).toLowerCase();
  const tipo = /sangr/.test(n) ? ['#4A0C18', '#8E1D2C', true] : /inca/.test(n) ? ['#D9A90F', '#F7E46B', false] : /chicha/.test(n) ? ['#5E1747', '#8E2A6B', true] : /limon/.test(n) ? ['#C9E28A', '#E8F4B8', true]
    : /cerveza/.test(n) ? ['#D98E1E', '#F2B640', false] : /gaseosa|cola/.test(n) ? ['#3A1C12', '#6A3520', false]
    : /agua/.test(n) ? ['#BFE3F2', '#E6F6FC', false] : ['#C8611F', '#EE9A45', true];
  const [osc, claro, hielo] = tipo;
  const espuma = /cerveza/.test(n);
  return `<svg viewBox="0 0 200 200" class="dibujo bebida" aria-hidden="true">
    <defs>
      <linearGradient id="${id}" x1="0" x2="1"><stop offset="0" stop-color="${osc}"/><stop offset=".55" stop-color="${claro}"/><stop offset="1" stop-color="${osc}"/></linearGradient>
      <radialGradient id="${id}s" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#000" stop-opacity=".35"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
    </defs>
    <ellipse cx="100" cy="178" rx="58" ry="10" fill="url(#${id}s)"/>
    <path d="M58 30 L68 170 Q70 178 78 178 H122 Q130 178 132 170 L142 30 Z" fill="#ffffff" fill-opacity=".1" stroke="#fff" stroke-opacity=".35" stroke-width="2"/>
    <path d="M${espuma ? 62 : 64} ${espuma ? 52 : 62} L70 168 Q71 173 78 173 H122 Q129 173 130 168 L${espuma ? 138 : 136} ${espuma ? 52 : 62} Z" fill="url(#${id})"/>
    ${espuma ? '<path d="M60 36 Q70 26 82 34 Q92 24 104 33 Q116 24 126 34 Q136 28 141 38 L138 56 H62 Z" fill="#FFF4DC"/>' : ''}
    ${hielo ? `<rect x="76" y="66" width="24" height="22" rx="5" fill="#fff" fill-opacity=".45" transform="rotate(-12 88 77)"/><rect x="102" y="72" width="22" height="20" rx="5" fill="#fff" fill-opacity=".38" transform="rotate(14 113 82)"/>` : ''}
    ${!hielo && !espuma ? '<circle cx="90" cy="120" r="3" fill="#fff" fill-opacity=".5"/><circle cx="110" cy="100" r="2.2" fill="#fff" fill-opacity=".5"/><circle cx="100" cy="140" r="2.6" fill="#fff" fill-opacity=".45"/><circle cx="116" cy="130" r="1.8" fill="#fff" fill-opacity=".5"/>' : ''}
    ${/sangr/.test(n) ? '<circle cx="134" cy="40" r="18" fill="#F29A2E" stroke="#C8701A" stroke-width="3"/><path d="M134 24 V56 M118 40 H150 M123 29 L145 51 M145 29 L123 51" stroke="#FBD7A0" stroke-width="1.6"/>' : ''}
    ${/limon/.test(n) ? '<circle cx="134" cy="40" r="18" fill="#B7D94C" stroke="#7FA52A" stroke-width="3"/><path d="M134 24 V56 M118 40 H150 M123 29 L145 51 M145 29 L123 51" stroke="#E7F4B6" stroke-width="1.6"/>' : ''}
    <path d="M72 40 L80 160" stroke="#fff" stroke-opacity=".35" stroke-width="5" stroke-linecap="round"/>
  </svg>`;
}

// Devuelve la imagen del plato: foto, bebida o pizza
function dibujoPlato(plato, categorias) {
  if (plato.foto_url) return `<img src="${esc(plato.foto_url)}" alt="" loading="lazy" class="dibujo foto">`;
  return esBebida(plato, categorias) ? svgBebida(plato) : svgPizza(plato);
}
