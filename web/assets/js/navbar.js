/* =========================================================
   NAVBAR toca.pe: comportamiento en JS puro
   - Resalta la sección actual según la URL
   - Sombra y barra compacta al hacer scroll
   - Menú lateral en celular (abrir, cerrar, Esc, clic afuera)
   - Submenú de Servicios (clic, teclado y Esc)
   ========================================================= */
(() => {
  const nav = document.querySelector('.navbar-principal');
  if (!nav) return;

  const panel    = nav.querySelector('.offcanvas');
  const toggler  = nav.querySelector('.nav-toggler');
  const cerrar   = nav.querySelector('.btn-cerrar');
  const fondo    = nav.querySelector('.nav-fondo');
  const dropdown = nav.querySelector('.dropdown');
  const dropBtn  = dropdown ? dropdown.querySelector('.dropdown-toggle') : null;
  const dropMenu = dropdown ? dropdown.querySelector('.dropdown-menu') : null;
  const esMovil  = window.matchMedia('(max-width: 991.98px)');

  // ===== 1. Sección actual (reemplaza la lógica PHP) =====
  const limpiar = (r) => r.replace(/index\.html$/, '').replace(/^\/+|\/+$/g, '');
  /* La raíz del sitio se calcula desde este archivo (assets/js/navbar.js),
     así funciona en un dominio, en una subcarpeta o abriendo los archivos */
  const raiz = new URL('../../', (document.currentScript && document.currentScript.src) || location.href).pathname;
  const relativa = (p) => (p.startsWith(raiz) ? p.slice(raiz.length) : p);
  const ruta = limpiar(relativa(location.pathname));
  const seccion = ruta.split('/')[0]; // '' = Inicio
  nav.querySelectorAll('.nav-link[data-seccion]').forEach((link) => {
    if (link.dataset.seccion === seccion) {
      link.classList.add('active');
      if (link.tagName === 'A') link.setAttribute('aria-current', 'page');
    }
  });
  nav.querySelectorAll('.dropdown-item').forEach((item) => {
    if (item.getAttribute('href').startsWith('#')) return;
    const destino = limpiar(relativa(new URL(item.href, location.href).pathname));
    if (destino && destino === ruta) {
      item.classList.add('active');
      item.setAttribute('aria-current', 'page');
    }
  });

  // ===== 2. Compacta y con sombra al hacer scroll =====
  /* Con margen (entra a los 60 px, sale a los 4 px) para que la barra no
     "tiemble" cuando la página queda justo en el límite */
  const alHacerScroll = () => {
    const y = window.scrollY;
    if (y > 60) nav.classList.add('is-scrolled');
    else if (y < 4) nav.classList.remove('is-scrolled');
  };
  alHacerScroll();
  window.addEventListener('scroll', alHacerScroll, { passive: true });

  // ===== 3. Menú lateral (celular y tablet) =====
  const abrirPanel = () => {
    panel.classList.add('show');
    fondo.classList.add('show');
    document.body.classList.add('nav-abierto');
    toggler.setAttribute('aria-expanded', 'true');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    setTimeout(() => cerrar.focus(), 50);
  };
  const cerrarPanel = (devolverFoco = true) => {
    if (!panel.classList.contains('show')) return;
    panel.classList.remove('show');
    fondo.classList.remove('show');
    document.body.classList.remove('nav-abierto');
    toggler.setAttribute('aria-expanded', 'false');
    panel.removeAttribute('role');
    panel.removeAttribute('aria-modal');
    if (devolverFoco) toggler.focus();
  };

  toggler.addEventListener('click', abrirPanel);
  cerrar.addEventListener('click', () => cerrarPanel());
  fondo.addEventListener('click', () => cerrarPanel());

  // Al elegir un enlace en el menú lateral, se cierra
  panel.querySelectorAll('a').forEach((a) => {
    a.addEventListener('click', () => { if (esMovil.matches) cerrarPanel(false); });
  });

  // Mantiene el foco dentro del panel abierto (Tab)
  panel.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || !panel.classList.contains('show')) return;
    const enfocables = [...panel.querySelectorAll('a[href], button')]
      .filter((el) => el.offsetParent !== null);
    const primero = enfocables[0];
    const ultimo = enfocables[enfocables.length - 1];
    if (e.shiftKey && document.activeElement === primero) { e.preventDefault(); ultimo.focus(); }
    else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus(); }
  });

  // Si la pantalla pasa a escritorio con el panel abierto, se cierra
  esMovil.addEventListener('change', (e) => { if (!e.matches) cerrarPanel(false); });

  // ===== 4. Submenú de Servicios =====
  const abrirSub = (abrir) => {
    if (!dropBtn) return;
    dropBtn.setAttribute('aria-expanded', String(abrir));
    dropMenu.classList.toggle('show', abrir);
  };

  if (dropBtn) {
    dropBtn.addEventListener('click', () => {
      abrirSub(dropBtn.getAttribute('aria-expanded') !== 'true');
    });

    // Escritorio: cierra al hacer clic fuera
    document.addEventListener('click', (e) => {
      if (!esMovil.matches && !dropdown.contains(e.target)) abrirSub(false);
    });

    // Escritorio: al salir con Tab del submenú, se cierra
    dropdown.addEventListener('focusout', (e) => {
      if (!esMovil.matches && !dropdown.contains(e.relatedTarget)) abrirSub(false);
    });

    // Abre el acordeón si estás dentro de una página de servicios
    if (seccion === 'servicios' && esMovil.matches) abrirSub(true);
  }

  // ===== 5. Esc cierra submenú y panel =====
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (dropBtn && dropBtn.getAttribute('aria-expanded') === 'true') {
      abrirSub(false);
      if (!esMovil.matches) { dropBtn.focus(); return; }
    }
    cerrarPanel();
  });
})();
