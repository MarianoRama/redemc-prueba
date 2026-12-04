'use strict';

/*
 * Sincronización en tiempo real con Server-Sent Events (SSE).
 *
 * El navegador abre una conexión que queda abierta (EventSource) y el servidor
 * le escribe un mensaje cada vez que alguien registra una persona. Es una vía
 * de un solo sentido (servidor → navegador), que es justo lo que hace falta
 * acá; por eso alcanza SSE y no hace falta WebSocket.
 */
const express = require('express');
const eventos = require('../eventos');

const router = express.Router();

const MAX_CONEXIONES = Number(process.env.MAX_CONEXIONES_SSE) || 200;
const LATIDO_MS = 25 * 1000; // los proxies (como el de Railway) cortan conexiones inactivas
const RE_CLIENTE = /^[A-Za-z0-9-]{8,64}$/;

let conexiones = 0;

router.get('/', (req, res) => {
  // Tope de conexiones abiertas: cada una ocupa memoria en el servidor.
  if (conexiones >= MAX_CONEXIONES) {
    return res.status(503).json({ errores: { general: 'Demasiadas conexiones abiertas.' } });
  }
  conexiones++;

  // Identificador de esta pestaña, para no mandarle de vuelta sus propias altas.
  const cliente = RE_CLIENTE.test(String(req.query.cliente || '')) ? req.query.cliente : null;

  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // que ningún proxy acumule los mensajes
  });
  res.flushHeaders();
  res.write('retry: 3000\n\n'); // si se corta, el navegador reintenta a los 3 s

  const alCrear = ({ persona, origen }) => {
    if (origen && origen === cliente) return;
    res.write('event: persona-creada\ndata: ' + JSON.stringify(persona) + '\n\n');
  };
  eventos.on('persona-creada', alCrear);

  // Comentario vacío cada 25 s para que la conexión no se considere inactiva.
  const latido = setInterval(() => res.write(': latido\n\n'), LATIDO_MS);

  req.on('close', () => {
    clearInterval(latido);
    eventos.off('persona-creada', alCrear);
    conexiones--;
  });
});

module.exports = router;
