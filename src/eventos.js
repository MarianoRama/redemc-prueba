'use strict';

/*
 * Canal interno de eventos de la aplicación. El service avisa "se creó, se
 * editó o se borró una persona" sin saber quién escucha; la ruta de SSE lo
 * reenvía a los navegadores. Así el service sigue sin saber nada de HTTP.
 *
 * Cada evento recibe un número de secuencia que sube de a uno, y los últimos
 * 200 quedan guardados en memoria. Así, si un navegador se desconecta un rato,
 * al volver se le puede reenviar lo que se perdió (altas, ediciones y borrados;
 * las dos últimas no generan un id nuevo en la base, así que no alcanza con
 * buscar "lo registrado después del último id").
 *
 * La secuencia vive en memoria y vuelve a 0 si el proceso se reinicia. Para que
 * un navegador no confunda la secuencia 5 de antes del reinicio con la 5 de
 * ahora, cada arranque tiene un identificador de instancia propio: si no
 * coincide, el navegador tiene que volver a pedir el listado.
 */
const crypto = require('crypto');
const { EventEmitter } = require('events');

const TAMANO_BUFER = 200;
const ALFABETO = 'abcdefghijklmnopqrstuvwxyz0123456789';

// 8 caracteres [a-z0-9] al azar, distinto en cada arranque.
const instancia = Array.from({ length: 8 }, () => ALFABETO[crypto.randomInt(ALFABETO.length)]).join('');

const emisor = new EventEmitter();
emisor.setMaxListeners(0); // un oyente por navegador conectado; el tope lo pone la ruta

let secuencia = 0;
const bufer = []; // los últimos eventos, del más viejo al más nuevo

// Registra el evento y se lo avisa a los oyentes. "origen" es el identificador
// de la pestaña que hizo el cambio (o null), para no devolvérselo a ella.
function publicar(tipo, datos, origen = null) {
  const evento = { secuencia: ++secuencia, tipo, datos, origen };
  bufer.push(evento);
  if (bufer.length > TAMANO_BUFER) bufer.shift();
  emisor.emit('evento', evento);
  return evento;
}

const secuenciaActual = () => secuencia;

// Eventos posteriores a "desde", en orden. Devuelve null si no se pueden
// reconstruir completos: "desde" es del futuro (no debería pasar sin reinicio)
// o alguno de los que faltan ya salió del búfer.
function posterioresA(desde) {
  if (desde > secuencia) return null;
  const primero = bufer.length > 0 ? bufer[0].secuencia : secuencia + 1;
  if (desde + 1 < primero) return null;
  return bufer.filter((evento) => evento.secuencia > desde);
}

// Escucha los eventos nuevos. Devuelve la función para dejar de escuchar.
function suscribir(oyente) {
  emisor.on('evento', oyente);
  return () => emisor.off('evento', oyente);
}

module.exports = { instancia, publicar, secuenciaActual, posterioresA, suscribir, TAMANO_BUFER };
