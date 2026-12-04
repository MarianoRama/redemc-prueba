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

  // Email según el formato "dot-atom" del estándar (RFC 5322), sin las formas
  // raras que casi ningún servicio acepta (comillas, comentarios, IP entre corchetes):
  // - Parte local: letras, números y los símbolos permitidos (! # $ % & ' * + / = ? ^ _ ` { | } ~ -),
  //   con puntos solo entre medio (ni al inicio, ni al final, ni dos seguidos).
  // - Dominio: etiquetas de 1 a 63 caracteres, que no empiezan ni terminan con guion.
  // - Terminación: de 2 a 63 letras, o un dominio internacional codificado (xn--...).
  const ATOMO = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+";
  const ETIQUETA = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?';
  const TERMINACION = '(?:[A-Za-z]{2,63}|xn--[A-Za-z0-9-]{0,57}[A-Za-z0-9])';
  const RE_EMAIL = new RegExp('^' + ATOMO + '(?:\\.' + ATOMO + ')*@(?:' + ETIQUETA + '\\.)+' + TERMINACION + '$');
  const MAX_LOCAL = 64; // parte antes del @ (RFC 5321)

  // Celular uruguayo: exactamente 9 dígitos, empieza con 09, sin espacios,
  // guiones ni código de país. Ejemplo: 097680102.
  const RE_TELEFONO = /^09\d{7}$/;

  const MAX_NOMBRE = 100;
  const MAX_EMAIL = 254;

  function texto(valor) {
    return typeof valor === 'string' ? valor : '';
  }

  function validarNombre(entrada) {
    // Se juntan los espacios repetidos y se recortan los de los bordes; un
    // nombre de solo espacios queda vacío. Solo el espacio común: no se usa \s
    // porque también incluye tabulaciones y saltos de línea, que la letra no permite.
    // normalize('NFC') junta letra y tilde en un solo carácter: al copiar de una
    // Mac o de un PDF, "é" puede venir como "e" + tilde suelta y se rechazaría.
    const valor = texto(entrada).normalize('NFC').replace(/ +/g, ' ').replace(/^ | $/g, '');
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
    const local = valor.slice(0, valor.lastIndexOf('@'));
    if (valor.length > MAX_EMAIL || local.length > MAX_LOCAL || !RE_EMAIL.test(valor)) {
      return { valor, error: 'Ingresá un email válido, por ejemplo nombre@dominio.com.' };
    }
    return { valor, error: null };
  }

  function validarTelefono(entrada) {
    // Sin trim(): la letra pide "sin espacios", así que un espacio al principio o
    // al final es un error que se informa, no algo que se corrige en silencio.
    // Vacío, null o ausente: es opcional. Cualquier otro tipo (un número, true,
    // un objeto) es un error, no un teléfono vacío: si no, se aceptaría sin
    // teléfono algo que el usuario sí mandó.
    if (entrada === undefined || entrada === null || entrada === '') return { valor: null, error: null };
    if (typeof entrada !== 'string' || !RE_TELEFONO.test(entrada)) {
      return {
        valor: entrada,
        error: 'El celular debe tener 9 dígitos y empezar con 09, sin espacios ni guiones (ej: 097680102).',
      };
    }
    return { valor: entrada, error: null };
  }

  // Instante en UTC con formato ISO 8601 estricto, como lo arma el navegador
  // con toISOString(): 2026-12-04T03:00:00.000Z.
  const RE_INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;

  function leerInstante(entrada) {
    if (entrada === undefined || entrada === null || entrada === '') return { fecha: null, error: false };
    if (typeof entrada !== 'string' || !RE_INSTANTE.test(entrada)) return { fecha: null, error: true };
    const fecha = new Date(entrada);
    // La vuelta tiene que dar lo mismo: así se descartan días que no existen
    // (2026-02-30) y años fuera del rango de MySQL.
    const normalizado = entrada.length === 20 ? entrada.slice(0, 19) + '.000Z' : entrada;
    if (isNaN(fecha.getTime()) || fecha.toISOString() !== normalizado || fecha.getUTCFullYear() < 1000) {
      return { fecha: null, error: true };
    }
    return { fecha, error: false };
  }

  // Rango para filtrar el listado por fecha de registro. "desde" se incluye y
  // "hasta" no: el navegador manda el inicio del día siguiente al elegido, así
  // el último día entra completo. Los dos son opcionales.
  function validarRangoFechas(entrada) {
    const origen = entrada && typeof entrada === 'object' ? entrada : {};
    const desde = leerInstante(origen.desde);
    const hasta = leerInstante(origen.hasta);
    if (desde.error || hasta.error) {
      return { desde: null, hasta: null, error: 'Alguna de las fechas no es válida.' };
    }
    if (desde.fecha && hasta.fecha && desde.fecha >= hasta.fecha) {
      return { desde: null, hasta: null, error: 'La fecha "Desde" no puede ser posterior a "Hasta".' };
    }
    return { desde: desde.fecha, hasta: hasta.fecha, error: null };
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

  return {
    validarNombre,
    validarEmail,
    validarTelefono,
    validarPersona,
    validarRangoFechas,
  };
});
