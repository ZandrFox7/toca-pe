/* =========================================================
   CONTACTO toca.pe: formulario que envía un correo
   - Valida los campos antes de enviar
   - Envía con FormSubmit (formsubmit.co), sin servidor propio
   - Llega al correo "correoFormulario" de assets/js/config.js

   IMPORTANTE (solo la primera vez): al enviar el primer mensaje,
   FormSubmit te manda un correo de activación a esa dirección.
   Ábrelo y confirma; desde ahí todos los mensajes te llegan directo.
   ========================================================= */
(() => {
  const form = document.getElementById('form-contacto');
  if (!form || typeof CONFIG === 'undefined') return;

  const boton = form.querySelector('.btn-enviar');
  const textoBoton = boton.querySelector('.btn-enviar-texto');
  const estado = form.querySelector('.form-estado');

  const mensajes = {
    nombre: 'Escribe tu nombre (mínimo 3 letras).',
    correo: 'Escribe un correo válido, por ejemplo nombre@gmail.com.',
    telefono: 'Escribe un número válido (solo números, mínimo 9).',
    servicio: 'Elige el servicio que necesitas.',
    mensaje: 'Cuéntanos un poco más (mínimo 10 caracteres).',
    acepto: 'Debes aceptar la política de privacidad.'
  };

  const validar = (campo) => {
    const caja = campo.closest('.campo');
    const error = document.getElementById('e-' + campo.name);
    let ok = campo.checkValidity();
    if (campo.name === 'telefono' && campo.value.trim()) {
      ok = campo.value.replace(/\D/g, '').length >= 9;
    }
    if (caja) caja.classList.toggle('invalido', !ok);
    campo.setAttribute('aria-invalid', String(!ok));
    if (error) error.textContent = ok ? '' : mensajes[campo.name];
    return ok;
  };

  const campos = [...form.querySelectorAll('input:not(.campo-trampa), select, textarea')];
  campos.forEach((c) => {
    if (document.getElementById('e-' + c.name)) c.setAttribute('aria-describedby', 'e-' + c.name);
    c.addEventListener('blur', () => { if (c.value || c.type === 'checkbox') validar(c); });
    c.addEventListener('input', () => { if (c.closest('.campo').classList.contains('invalido')) validar(c); });
    c.addEventListener('change', () => validar(c));
  });

  const mostrarEstado = (tipo, html) => {
    estado.className = 'form-estado ' + tipo;
    estado.innerHTML = html;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    estado.className = 'form-estado';
    estado.textContent = '';

    const malos = campos.filter((c) => !validar(c));
    if (malos.length) { malos[0].focus(); return; }

    /* Anti-spam: si el campo oculto tiene algo, es un robot */
    if (form._honey.value) return;

    const datos = new FormData(form);
    datos.delete('acepto');
    datos.append('_subject', `Nuevo mensaje desde la web de ${CONFIG.empresa}`);
    datos.append('_replyto', datos.get('correo'));
    datos.append('_template', 'table');
    datos.append('_captcha', 'false');

    boton.disabled = true;
    boton.classList.add('cargando');
    textoBoton.textContent = 'Enviando...';

    try {
      const r = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(CONFIG.correoFormulario)}`, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: datos
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok || String(json.success) === 'false') throw new Error(json.message || 'Error');

      form.reset();
      campos.forEach((c) => { c.closest('.campo').classList.remove('invalido'); c.removeAttribute('aria-invalid'); });
      mostrarEstado('exito', '<strong>¡Mensaje enviado!</strong> Gracias por escribirnos. Te responderemos hoy mismo.');
    } catch (err) {
      const wa = `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(CONFIG.whatsappMensaje)}`;
      mostrarEstado('error', `No pudimos enviar tu mensaje. Inténtalo de nuevo o <a href="${wa}" target="_blank" rel="noopener noreferrer">escríbenos por WhatsApp</a>.`);
    } finally {
      boton.disabled = false;
      boton.classList.remove('cargando');
      textoBoton.textContent = 'Enviar mensaje';
    }
  });
})();
