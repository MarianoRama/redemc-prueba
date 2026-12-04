/*
 * Validaciones compartidas entre el navegador y el servidor.
 * Un solo archivo para que las reglas sean idénticas en los dos lados:
 * el navegador las usa para avisar al instante, y el servidor las vuelve a
 * aplicar siempre, porque nunca hay que confiar en lo que llega del cliente.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Validadores = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Solo letras (con tildes, diéresis y ñ) y espacios.
  const RE_NOMBRE = /^[A-Za-zÁÉÍÓÚÜáéíóúüÑñ ]+$/;

  // Parte local sin puntos al inicio, al final ni repetidos; dominio con
  // etiquetas válidas y una terminación de al menos dos letras.
  const RE_EMAIL =
    /^[A-Za-z0-9]+(?:[._%+-][A-Za-z0-9]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;

  // Celular uruguayo: exactamente 9 dígitos, empieza con 09, sin espacios,
  // guiones ni código de país. Ejemplo: 097680102.
  const RE_TELEFONO = /^09\d{7}$/;

  const MAX_NOMBRE = 100;
  const MAX_EMAIL = 254;

  function texto(valor) {
    return typeof valor === 'string' ? valor : '';
  }

  function validarNombre(entrada) {
    // Se juntan los espacios repetidos; un nombre de solo espacios queda vacío.
    const valor = texto(entrada).replace(/\s+/g, ' ').trim();
    if (valor === '') return { valor, error: 'El nombre es obligatorio.' };
    if (valor.length > MAX_NOMBRE) {
      return { valor, error: 'El nombre no puede superar los ' + MAX_NOMBRE + ' caracteres.' };
    }
    if (!RE_NOMBRE.test(valor)) {
      return { valor, error: 'El nombre solo puede contener letras y espacios.' };
    }
    return { valor, error: null };
  }

  function validarEmail(entrada) {
    const valor = texto(entrada).trim();
    if (valor === '') return { valor, error: 'El email es obligatorio.' };
    if (valor.length > MAX_EMAIL || !RE_EMAIL.test(valor)) {
      return { valor, error: 'Ingresá un email válido, por ejemplo nombre@dominio.com.' };
    }
    return { valor, error: null };
  }

  function validarTelefono(entrada) {
    // Sin trim(): la letra pide "sin espacios", así que un espacio al principio o
    // al final es un error que se informa, no algo que se corrige en silencio.
    const valor = texto(entrada);
    if (valor === '') return { valor: null, error: null }; // es opcional
    if (!RE_TELEFONO.test(valor)) {
      return {
        valor,
        error: 'El celular debe tener 9 dígitos y empezar con 09, sin espacios ni guiones (ej: 097680102).',
      };
    }
    return { valor, error: null };
  }

  function validarPersona(datos) {
    const origen = datos && typeof datos === 'object' ? datos : {};
    const nombre = validarNombre(origen.nombre);
    const email = validarEmail(origen.email);
    const telefono = validarTelefono(origen.telefono);

    const errores = {};
    if (nombre.error) errores.nombre = nombre.error;
    if (email.error) errores.email = email.error;
    if (telefono.error) errores.telefono = telefono.error;

    return {
      valores: { nombre: nombre.valor, email: email.valor, telefono: telefono.valor },
      errores,
    };
  }

  return { validarNombre, validarEmail, validarTelefono, validarPersona, RE_NOMBRE, RE_EMAIL, RE_TELEFONO };
});
