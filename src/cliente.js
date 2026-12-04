'use strict';

// Identificador de pestaña que manda el navegador (en ?cliente= del canal de
// eventos y en la cabecera X-Cliente-Id de las altas). Sirve para no devolverle
// a una pestaña sus propias altas. Si no tiene el formato esperado, se ignora.
const RE_CLIENTE = /^[A-Za-z0-9-]{8,64}$/;

function idCliente(valor) {
  return typeof valor === 'string' && RE_CLIENTE.test(valor) ? valor : null;
}

module.exports = { RE_CLIENTE, idCliente };
