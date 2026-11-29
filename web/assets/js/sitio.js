/* =========================================================
   SITIO toca.pe: funciones comunes a todas las páginas.
   Usa los datos de config.js (cárgalo antes que este archivo).
   ========================================================= */
document.documentElement.classList.add('js');

/* ---------- 0. Cargador de página ----------
   Se muestra mientras carga la página y se desvanece al terminar.
   Primera visita: mínimo 700 ms para que se vea el logo. Luego, solo lo necesario.
   Por seguridad se quita siempre a los 4 segundos. */
(() => {
  const cargador = document.getElementById('cargador');
  if (!cargador) return;
  const raiz = document.documentElement;
  raiz.classList.add('cargando');
  let visto = false;
  try { visto = sessionStorage.getItem('tp-cargador') === '1'; sessionStorage.setItem('tp-cargador', '1'); } catch (e) {}
  const inicio = performance.now();
  const minimo = visto ? 0 : 700;
  let hecho = false;
  const ocultar = () => {
    if (hecho) return; hecho = true;
    const espera = Math.max(0, minimo - (performance.now() - inicio));
    setTimeout(() => {
      cargador.classList.add('listo');
      raiz.classList.remove('cargando');
      setTimeout(() => cargador.remove(), 600);
    }, espera);
  };
  if (document.readyState === 'complete') ocultar(); else window.addEventListener('load', ocultar);
  setTimeout(ocultar, 4000);
  // Al volver con el botón "atrás" del navegador no se vuelve a mostrar
  window.addEventListener('pageshow', (e) => { if (e.persisted) { cargador.remove(); raiz.classList.remove('cargando'); } });
})();

/* ---------- 1. Pone tus datos de config.js en toda la página ----------
   data-whatsapp            -> enlace de WhatsApp (data-whatsapp="mensaje" para otro texto)
   data-correo              -> enlace mailto (data-correo="Asunto" opcional)
   data-telefono            -> enlace para llamar
   data-red="instagram"     -> enlace de la red social
   data-dato="correo"       -> escribe el dato (correo, telefono, whatsapp, horario, direccion, empresa, anio)
*/
(() => {
  if (typeof CONFIG === 'undefined') return;
  const soloDigitos = (t) => String(t).replace(/\D/g, '');
  const waLocal = CONFIG.whatsapp.replace(/^51/, '');
  const waBonito = '+51 ' + waLocal.replace(/(\d{3})(\d{3})(\d+)/, '$1 $2 $3');

  document.querySelectorAll('[data-whatsapp]').forEach((a) => {
    const mensaje = a.dataset.whatsapp || CONFIG.whatsappMensaje;
    a.href = `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(mensaje)}`;
  });
  document.querySelectorAll('[data-correo]').forEach((a) => {
    const asunto = a.dataset.correo;
    a.href = `mailto:${CONFIG.correo}` + (asunto ? `?subject=${encodeURIComponent(asunto)}` : '');
  });
  document.querySelectorAll('[data-telefono]').forEach((a) => {
    a.href = `tel:+${soloDigitos(CONFIG.telefono)}`;
  });
  document.querySelectorAll('[data-red]').forEach((a) => {
    const url = (CONFIG.redes || {})[a.dataset.red];
    if (url) a.href = url;
    else a.hidden = true;
  });

  const datos = {
    correo: CONFIG.correo,
    telefono: CONFIG.telefono,
    whatsapp: waBonito,
    horario: CONFIG.horario,
    direccion: CONFIG.direccion,
    empresa: CONFIG.empresa,
    anio: new Date().getFullYear()
  };
  document.querySelectorAll('[data-dato]').forEach((el) => {
    const v = datos[el.dataset.dato];
    if (v !== undefined) el.textContent = v;
  });

  /* Datos para Google: mantiene teléfono y correo al día */
  document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    try {
      const json = JSON.parse(s.textContent);
      const nodos = json['@graph'] || [json];
      nodos.forEach((n) => {
        if (n.telephone) n.telephone = '+' + soloDigitos(CONFIG.telefono);
        if (n.email) n.email = CONFIG.correo;
        if (n.sameAs) n.sameAs = Object.values(CONFIG.redes || {}).filter(Boolean);
      });
      s.textContent = JSON.stringify(json);
    } catch (e) { /* si el bloque no es válido, se deja igual */ }
  });
})();

/* ---------- 2. Scroll suave con la rueda del mouse ----------
   Cada giro de rueda no salta: la página se desliza y frena suavemente,
   como en las webs de agencias. Funciona igual en pantallas de 60 Hz o 144 Hz.
   En celulares se deja el scroll natural del teléfono.
   También desliza suave al hacer clic en enlaces internos (#seccion). */
(() => {
  const conMouse = window.matchMedia('(any-hover: hover) and (any-pointer: fine)').matches;
  const sinAnimacion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!conMouse || sinAnimacion) return;

  const INERCIA = 5.5;     /* más bajo = más suave y largo (4 a 9) */
  const DISTANCIA = 1.1;   /* cuánto avanza cada giro de rueda */
  const raiz = document.documentElement;
  raiz.classList.add('scroll-suave');   /* quita el scroll-behavior del CSS para que no choquen */

  let destino = window.scrollY;
  let actual = window.scrollY;
  let animando = false;
  let ultimo = 0;

  const maximo = () => raiz.scrollHeight - window.innerHeight;
  const limitar = (v) => Math.max(0, Math.min(v, maximo()));

  /* ¿El mouse está sobre algo que tiene su propio scroll? (menú, cajas) */
  const tieneScrollPropio = (el, dy) => {
    while (el && el !== document.body && el !== raiz) {
      const estilo = getComputedStyle(el);
      if (/(auto|scroll)/.test(estilo.overflowY) && el.scrollHeight > el.clientHeight) {
        if (dy < 0 && el.scrollTop > 0) return true;
        if (dy > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1) return true;
      }
      el = el.parentElement;
    }
    return false;
  };

  const cuadro = (t) => {
    const dt = Math.min((t - ultimo) / 1000, 0.05);
    ultimo = t;
    actual += (destino - actual) * (1 - Math.exp(-INERCIA * dt));
    if (Math.abs(destino - actual) < 0.4) { actual = destino; animando = false; }
    window.scrollTo(0, actual);
    if (animando) requestAnimationFrame(cuadro);
  };

  const iniciar = () => {
    if (animando) return;
    animando = true;
    ultimo = performance.now();
    requestAnimationFrame(cuadro);
  };

  window.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.defaultPrevented) return;                 /* zoom del navegador */
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;         /* scroll horizontal */
    if (document.body.classList.contains('nav-abierto')) return; /* menú abierto */
    if (tieneScrollPropio(e.target, e.deltaY)) return;

    e.preventDefault();
    if (!animando) { destino = actual = window.scrollY; }
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 40;
    else if (e.deltaMode === 2) dy *= window.innerHeight;
    destino = limitar(destino + dy * DISTANCIA);
    iniciar();
  }, { passive: false });

  /* Enlaces internos (#servicios, #contacto...) con el mismo deslizamiento */
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href*="#"]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const url = new URL(a.href, location.href);
    if (url.pathname !== location.pathname || !url.hash || url.hash === '#') return;
    if (url.hash === '#top') {   /* botón "volver arriba" del footer */
      e.preventDefault();
      if (!animando) { destino = actual = window.scrollY; }
      destino = 0; iniciar(); return;
    }
    const meta = document.getElementById(decodeURIComponent(url.hash.slice(1)));
    if (!meta) return;
    e.preventDefault();
    const nav = document.querySelector('.navbar-principal');
    const alto = nav ? nav.getBoundingClientRect().height : 0;
    if (!animando) { destino = actual = window.scrollY; }
    destino = limitar(meta.getBoundingClientRect().top + window.scrollY - alto);
    history.pushState(null, '', url.hash);
    iniciar();
  });

  /* Si se mueve con teclado o con la barra, se sincroniza */
  window.addEventListener('scroll', () => {
    if (!animando) { destino = actual = window.scrollY; }
  }, { passive: true });
  ['keydown', 'touchstart'].forEach((ev) =>
    window.addEventListener(ev, () => { if (animando) { animando = false; destino = actual = window.scrollY; } }, { passive: true }));
})();

/* ---------- 3. Portafolio: filtros por categoría ---------- */
(() => {
  const filtros = [...document.querySelectorAll('.filtro')];
  const proyectos = [...document.querySelectorAll('.proyecto')];
  filtros.forEach((btn) => btn.addEventListener('click', () => {
    const f = btn.dataset.filtro;
    filtros.forEach((b) => {
      const activo = b === btn;
      b.classList.toggle('activo', activo);
      b.setAttribute('aria-pressed', String(activo));
    });
    proyectos.forEach((p) => {
      p.hidden = !(f === 'todos' || p.dataset.categoria === f);
      if (!p.hidden) p.classList.add('visible');
    });
  }));
})();

/* ---------- 4. Preguntas frecuentes: una abierta a la vez ---------- */
(() => {
  const preguntas = [...document.querySelectorAll('.pregunta')];
  if (!preguntas.length) return;
  const sinAnimacion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DURACION = 280;

  const cerrar = (d) => {
    if (!d.open) return;
    const r = d.querySelector('.respuesta');
    if (sinAnimacion || !r || !r.animate) { d.open = false; return; }
    d.classList.add('cerrando');
    const anim = r.animate([{ height: r.offsetHeight + 'px', opacity: 1 }, { height: '0px', opacity: 0 }],
      { duration: DURACION, easing: 'ease' });
    anim.onfinish = () => { d.open = false; d.classList.remove('cerrando'); };
  };
  const abrir = (d) => {
    d.open = true;
    const r = d.querySelector('.respuesta');
    if (sinAnimacion || !r || !r.animate) return;
    r.animate([{ height: '0px', opacity: 0 }, { height: r.offsetHeight + 'px', opacity: 1 }],
      { duration: DURACION, easing: 'ease' });
  };

  preguntas.forEach((d) => {
    d.removeAttribute('name');
    d.querySelector('summary').addEventListener('click', (e) => {
      e.preventDefault();
      if (d.classList.contains('cerrando')) return;
      if (d.open) { cerrar(d); return; }
      preguntas.forEach((o) => { if (o !== d) cerrar(o); });
      abrir(d);
    });
  });
})();

/* ---------- 5. Animación suave al aparecer cada bloque ---------- */
(() => {
  const bloques = document.querySelectorAll('.revelar');
  if (!('IntersectionObserver' in window)) {
    bloques.forEach((b) => b.classList.add('visible'));
    return;
  }
  const obs = new IntersectionObserver((entradas) => {
    entradas.forEach((e) => {
      if (e.isIntersecting) {
        e.target.classList.add('visible');
        obs.unobserve(e.target);
      }
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  bloques.forEach((b) => obs.observe(b));
})();

/* ---------- Pulso del cursor ----------
   Crea el círculo (estilos en base.css) y lo mueve con el mouse.
   No se activa en celulares ni si el usuario pidió menos movimiento. */
(() => {
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const pulso = document.createElement('div');
  pulso.className = 'cursor-pulse oculto';
  pulso.setAttribute('aria-hidden', 'true');
  document.body.appendChild(pulso);
  /* escala-windows.css aplica zoom a la página (125% / 150%): se compensa
     para que el círculo quede justo en la punta de la flecha */
  let escala = 1;
  const medirEscala = () => { escala = parseFloat(getComputedStyle(document.documentElement).zoom) || 1; };
  medirEscala();
  window.addEventListener('resize', medirEscala);

  let x = 0, y = 0, pendiente = false;
  document.addEventListener('mousemove', (e) => {
    x = e.clientX; y = e.clientY;
    pulso.classList.remove('oculto');
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(() => {
      pulso.style.left = (x / escala) + 'px';
      pulso.style.top = (y / escala) + 'px';
      pendiente = false;
    });
  }, { passive: true });
  document.documentElement.addEventListener('mouseleave', () => pulso.classList.add('oculto'));
})();

/* ---------- Botón "volver arriba": aparece después de bajar un poco ---------- */
(() => {
  const subir = document.querySelector('.subir');
  if (!subir) return;
  const revisar = () => subir.classList.toggle('visible', window.scrollY > 600);
  window.addEventListener('scroll', revisar, { passive: true });
  revisar();
})();

/* ---------- Efecto parallax (franja del footer) ----------
   La foto de fondo se mueve más lento que la página. data-parallax en el elemento. */
(() => {
  const capas = [...document.querySelectorAll('[data-parallax]')];
  if (!capas.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const VELOCIDAD = 0.22;   /* 0 = sin efecto, 0.3 = más marcado */
  let pendiente = false;
  const mover = () => {
    pendiente = false;
    const alto = window.innerHeight;
    capas.forEach((capa) => {
      const caja = capa.parentElement.getBoundingClientRect();
      if (caja.bottom < 0 || caja.top > alto) return;
      const centro = caja.top + caja.height / 2 - alto / 2;
      capa.style.transform = `translate3d(0, ${(-centro * VELOCIDAD).toFixed(1)}px, 0)`;
    });
  };
  const pedir = () => { if (!pendiente) { pendiente = true; requestAnimationFrame(mover); } };
  window.addEventListener('scroll', pedir, { passive: true });
  window.addEventListener('resize', pedir);
  mover();
})();

/* ---------- Carrusel de servicios en celular: puntos indicadores ---------- */
(() => {
  document.querySelectorAll('.servicios-grid').forEach((lista) => {
    const tarjetas = [...lista.children];
    if (tarjetas.length < 2) return;
    const puntos = document.createElement('div');
    puntos.className = 'carrusel-puntos';
    puntos.setAttribute('aria-hidden', 'true');
    tarjetas.forEach(() => puntos.appendChild(document.createElement('span')));
    lista.after(puntos);
    let pendiente = false;
    const actualizar = () => {
      pendiente = false;
      const inicio = lista.getBoundingClientRect().left;
      let activo = 0, menor = Infinity;
      tarjetas.forEach((t, i) => { const d = Math.abs(t.getBoundingClientRect().left - inicio - 20); if (d < menor) { menor = d; activo = i; } });
      [...puntos.children].forEach((p, i) => p.classList.toggle('activo', i === activo));
    };
    lista.addEventListener('scroll', () => { if (!pendiente) { pendiente = true; requestAnimationFrame(actualizar); } }, { passive: true });
    actualizar();
  });
})();
