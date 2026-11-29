/* Datos de contacto: se cambian en assets/js/config.js */

/* =========================================================
   INICIO toca.pe: slider del hero
   - Cambia de diapositiva cada 6 segundos
   - Los puntos de la derecha llevan a cada diapositiva
   - Se pausa al pasar el mouse o al usar el teclado
   ========================================================= */
(() => {
  const hero = document.querySelector('.hero');
  if (!hero) return;
  const slides = [...hero.querySelectorAll('.slide')];
  const puntos = [...hero.querySelectorAll('.punto')];
  if (slides.length < 2) return;

  const INTERVALO = 6000;
  const sinAnimacion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let actual = 0;
  let temporizador = null;

  const mostrar = (i) => {
    actual = (i + slides.length) % slides.length;
    slides.forEach((s, n) => {
      const activo = n === actual;
      s.classList.toggle('activo', activo);
      s.setAttribute('aria-hidden', String(!activo));
      s.querySelectorAll('a').forEach((a) => (activo ? a.removeAttribute('tabindex') : a.setAttribute('tabindex', '-1')));
    });
    puntos.forEach((p, n) => {
      p.classList.toggle('activo', n === actual);
      if (n === actual) p.setAttribute('aria-current', 'true');
      else p.removeAttribute('aria-current');
    });
  };

  const detener = () => clearInterval(temporizador);
  const iniciar = () => {
    if (sinAnimacion) return;
    detener();
    temporizador = setInterval(() => mostrar(actual + 1), INTERVALO);
  };

  puntos.forEach((p, n) => p.addEventListener('click', () => { mostrar(n); iniciar(); }));

  hero.addEventListener('mouseenter', detener);
  hero.addEventListener('mouseleave', iniciar);
  hero.addEventListener('focusin', detener);
  hero.addEventListener('focusout', iniciar);

  mostrar(0);
  iniciar();
})();

