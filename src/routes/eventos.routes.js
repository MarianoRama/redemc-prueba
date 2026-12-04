'use strict';

/*
 * Sincronización en tiempo real con Server-Sent Events (SSE).
 *
 * El navegador abre una conexión que queda abierta (EventSource) y el servidor
 * le escribe un mensaje cada vez que alguien registra, edita o borra una
 * persona (persona-creada, persona-actualizada, persona-eliminada). Es una vía
 * de un solo sentido (servidor → navegador), que es justo lo que hace falta
 * acá; por eso alcanza SSE y no hace falta WebSocket.
 *
 * Reconexión: cada aviso lleva como id "<instancia>-<secuencia>" (ver
 * src/eventos.js), por ejemplo "k3f9a2bq-17". Si la conexión se corta, el
 * navegador reconecta solo y manda el último id que recibió en la cabecera
 * Last-Event-ID; el servidor le reenvía en orden lo que pasó después. Si eso
 * no se puede reconstruir completo (el servidor se reinició o se perdieron más
 * eventos de los que se guardan), le manda "resincronizar" y el navegador
 * vuelve a pedir el listado. Así no se pierde nada de lo que pasó mientras
 * estuvo desconectado.
 */
const express = require('express');
const eventos = require('../eventos');
const { idCliente } = require('../cliente');

const router = express.Router();

const MAX_CONEXIONES = Number(process.env.MAX_CONEXIONES_SSE) || 200;
const LATIDO_MS = 25 * 1000; // los proxies (como el de Railway) cortan conexiones inactivas
const RE_ID = /^[a-z0-9]{1,16}-\d{1,10}$/;

let conexiones = 0;
const conexionesPorIp = new Map(); // ip -> conexiones abiertas; se borra al llegar a 0

// Tope por IP, además del global, para que un solo cliente no las ocupe todas.
// Se lee en cada pedido para que las pruebas puedan bajarlo.
const maxPorIp = () => Number(process.env.MAX_CONEXIONES_SSE_POR_IP) || 20;

// Último id que ya tiene el navegador: la cabecera estándar de SSE o, si el
// navegador tuvo que abrir una conexión nueva, el parámetro ?ultimo=. Si no
// tiene el formato esperado se toma como conexión nueva.
function ultimoIdRecibido(req) {
  const valor = String(req.get('Last-Event-ID') || req.query.ultimo || '');
  if (!RE_ID.test(valor)) return null;
  const guion = valor.lastIndexOf('-');
  return { instancia: valor.slice(0, guion), secuencia: Number(valor.slice(guion + 1)) };
}

const idEvento = (secuencia) => eventos.instancia + '-' + secuencia;

function mensaje(tipo, id, datos) {
  return 'id: ' + id + '\nevent: ' + tipo + '\ndata: ' + JSON.stringify(datos) + '\n\n';
}

router.get('/', (req, res) => {
  // Tope de conexiones abiertas: cada una ocupa memoria en el servidor.
  if (conexiones >= MAX_CONEXIONES) {
    return res.status(503).json({ errores: { general: 'Demasiadas conexiones abiertas.' } });
  }
  const ip = req.ip;
  const deLaIp = conexionesPorIp.get(ip) || 0;
  if (deLaIp >= maxPorIp()) {
    return res.status(429).json({ errores: { general: 'Demasiadas conexiones abiertas desde tu red. Cerrá alguna pestaña y probá de nuevo.' } });
  }
  conexiones++;
  conexionesPorIp.set(ip, deLaIp + 1);

  // Identificador de esta pestaña, para no mandarle de vuelta sus propios cambios.
  const cliente = idCliente(req.query.cliente);
  const ultimo = ultimoIdRecibido(req);

  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // que ningún proxy acumule los mensajes
  });
  res.flushHeaders();
  res.write('retry: 3000\n\n'); // si se corta, el navegador reintenta a los 3 s

  let cerrada = false;
  const escribir = (texto) => {
    if (!cerrada) res.write(texto);
  };
  const enviar = (evento) => {
    if (evento.origen && evento.origen === cliente) return;
    escribir(mensaje(evento.tipo, idEvento(evento.secuencia), evento.datos));
  };

  // Primero se escucha y después se reenvía lo pendiente. Como el búfer está en
  // memoria y el reenvío es sincrónico, ningún evento puede colarse en el medio
  // ni llegar dos veces.
  const dejarDeEscuchar = eventos.suscribir(enviar);

  // Comentario vacío cada 25 s para que la conexión no se considere inactiva.
  const latido = setInterval(() => escribir(': latido\n\n'), LATIDO_MS);

  req.on('close', () => {
    cerrada = true;
    clearInterval(latido);
    dejarDeEscuchar();
    conexiones--;
    const restantes = (conexionesPorIp.get(ip) || 1) - 1;
    if (restantes > 0) conexionesPorIp.set(ip, restantes);
    else conexionesPorIp.delete(ip);
  });

  if (ultimo === null) {
    // Conexión nueva: se le marca desde dónde arranca. El navegador recuerda
    // ese id y lo manda si después tiene que reconectar.
    escribir(mensaje('conectado', idEvento(eventos.secuenciaActual()), {}));
    return;
  }
  // Reconexión: se reenvía lo que se perdió mientras estuvo desconectado, o se
  // pide resincronizar si eso ya no se puede saber.
  const pendientes = ultimo.instancia === eventos.instancia ? eventos.posterioresA(ultimo.secuencia) : null;
  if (pendientes === null) {
    escribir(mensaje('resincronizar', idEvento(eventos.secuenciaActual()), {}));
  } else {
    for (const evento of pendientes) enviar(evento);
  }
});

module.exports = router;
