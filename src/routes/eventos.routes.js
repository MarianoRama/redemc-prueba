'use strict';

/*
 * Sincronización en tiempo real con Server-Sent Events (SSE).
 *
 * El navegador abre una conexión que queda abierta (EventSource) y el servidor
 * le escribe un mensaje cada vez que alguien registra una persona. Es una vía
 * de un solo sentido (servidor → navegador), que es justo lo que hace falta
 * acá; por eso alcanza SSE y no hace falta WebSocket.
 *
 * Reconexión: cada aviso lleva el id de la persona ("id: 42"). Si la conexión
 * se corta, el navegador reconecta solo y manda el último id que recibió en la
 * cabecera Last-Event-ID; el servidor le reenvía lo registrado después. Así no
 * se pierde nada de lo que pasó mientras estuvo desconectado.
 */
const express = require('express');
const eventos = require('../eventos');
const servicio = require('../services/personas.service');
const { idCliente } = require('../cliente');

const router = express.Router();

const MAX_CONEXIONES = Number(process.env.MAX_CONEXIONES_SSE) || 200;
const LATIDO_MS = 25 * 1000; // los proxies (como el de Railway) cortan conexiones inactivas
const RE_ID = /^\d{1,10}$/;

let conexiones = 0;
const conexionesPorIp = new Map(); // ip -> conexiones abiertas; se borra al llegar a 0

// Tope por IP, además del global, para que un solo cliente no las ocupe todas.
// Se lee en cada pedido para que las pruebas puedan bajarlo.
const maxPorIp = () => Number(process.env.MAX_CONEXIONES_SSE_POR_IP) || 20;

// Último id que ya tiene el navegador: la cabecera estándar de SSE o, si el
// navegador tuvo que abrir una conexión nueva, el parámetro ?ultimo=.
function ultimoIdRecibido(req) {
  const valor = String(req.get('Last-Event-ID') || req.query.ultimo || '');
  return RE_ID.test(valor) ? Number(valor) : null;
}

function mensaje(tipo, id, datos) {
  return 'id: ' + id + '\nevent: ' + tipo + '\ndata: ' + JSON.stringify(datos) + '\n\n';
}

router.get('/', async (req, res) => {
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

  // Identificador de esta pestaña, para no mandarle de vuelta sus propias altas.
  const cliente = idCliente(req.query.cliente);
  const ultimoId = ultimoIdRecibido(req);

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

  // Primero se escucha y después se consulta la base: así nada queda en el medio
  // sin mandarse. Si algo llega dos veces, el navegador lo descarta por id.
  const alCrear = ({ persona, origen }) => {
    if (origen && origen === cliente) return;
    escribir(mensaje('persona-creada', persona.id, persona));
  };
  eventos.on('persona-creada', alCrear);

  // Comentario vacío cada 25 s para que la conexión no se considere inactiva.
  const latido = setInterval(() => escribir(': latido\n\n'), LATIDO_MS);

  req.on('close', () => {
    cerrada = true;
    clearInterval(latido);
    eventos.off('persona-creada', alCrear);
    conexiones--;
    const restantes = (conexionesPorIp.get(ip) || 1) - 1;
    if (restantes > 0) conexionesPorIp.set(ip, restantes);
    else conexionesPorIp.delete(ip);
  });

  try {
    if (ultimoId === null) {
      // Conexión nueva: se le marca desde dónde arranca. El navegador recuerda
      // ese id y lo manda si después tiene que reconectar.
      escribir(mensaje('conectado', await servicio.ultimoId(), {}));
    } else {
      // Reconexión: se reenvía lo que se perdió mientras estuvo desconectado.
      const { personas, incompleto } = await servicio.registradasDespuesDe(ultimoId);
      if (incompleto) {
        escribir(mensaje('resincronizar', await servicio.ultimoId(), {}));
      } else {
        for (const persona of personas) escribir(mensaje('persona-creada', persona.id, persona));
      }
    }
  } catch (err) {
    console.error(err);
    res.end(); // el navegador reintenta solo
  }
});

module.exports = router;
