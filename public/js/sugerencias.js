/*
 * Sugerencias de email: detecta errores de tipeo en dominios comunes
 * ("ana@gmial.com" → "¿Quisiste decir ana@gmail.com?").
 *
 * Usa la distancia de Damerau-Levenshtein (variante "optimal string
 * alignment"): cuenta cuántas operaciones hacen falta para pasar de un texto a
 * otro, donde cada operación es insertar, borrar o cambiar una letra, o
 * intercambiar dos letras vecinas. Con Levenshtein común, "gmial" → "gmail"
 * cuesta 2 (dos cambios); con Damerau cuesta 1 (un intercambio), que es el
 * error de tipeo más típico. Eso permite usar un umbral bajo y sugerir menos
 * cosas incorrectas.
 *
 * Mismo formato que validators.js: funciona en el navegador y en Node (pruebas).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Sugerencias = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Dominios frecuentes, del más usado al menos usado (decide los empates).
  const DOMINIOS = [
    'gmail.com',
    'hotmail.com',
    'outlook.com',
    'yahoo.com',
    'icloud.com',
    'live.com',
    'adinet.com.uy',
    'hotmail.es',
    'yahoo.es',
    'outlook.es',
    'protonmail.com',
    'mail.com', // proveedor real: está para que no se "corrija" a gmail.com
  ];

  function distancia(a, b) {
    // d[i][j] = distancia entre las primeras i letras de a y las primeras j de b.
    const d = [];
    for (let i = 0; i <= a.length; i++) d.push([i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;

    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        const costo = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(
          d[i - 1][j] + 1, // borrar
          d[i][j - 1] + 1, // insertar
          d[i - 1][j - 1] + costo // cambiar (o nada si son iguales)
        );
        // Intercambio de dos letras vecinas ("ia" ↔ "ai").
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
      }
    }
    return d[a.length][b.length];
  }

  // Devuelve el email corregido, o null si no hay nada que sugerir.
  function sugerirEmail(email) {
    const texto = typeof email === 'string' ? email.trim() : '';
    const arroba = texto.lastIndexOf('@');
    if (arroba < 1 || arroba === texto.length - 1) return null;

    const usuario = texto.slice(0, arroba);
    const dominio = texto.slice(arroba + 1).toLowerCase();
    if (DOMINIOS.includes(dominio)) return null; // ya está bien escrito

    // Dominios cortos solo admiten 1 error; los largos, hasta 2.
    // Así "empresa.com" no termina sugiriendo un dominio que no tiene nada que ver.
    const maximo = dominio.length <= 8 ? 1 : 2;
    let mejor = null;
    let menor = Infinity;
    for (const candidato of DOMINIOS) {
      const dist = distancia(dominio, candidato);
      if (dist < menor) {
        menor = dist;
        mejor = candidato;
      }
    }
    return menor <= maximo ? usuario + '@' + mejor : null;
  }

  return { distancia, sugerirEmail, DOMINIOS };
});
