'use strict';

// Traduce HTTP a llamadas del service y su resultado a respuestas HTTP.
const servicio = require('../services/personas.service');
const { idCliente } = require('../cliente');

async function listar(req, res) {
  const { q, page, desde, hasta } = req.query;
  res.json(await servicio.listar({ busqueda: q, pagina: page, desde, hasta }));
}

async function crear(req, res) {
  const persona = await servicio.crear(req.body, { origen: idCliente(req.get('X-Cliente-Id')) });
  res.status(201).json({ persona });
}

async function disponibilidad(req, res) {
  const email = typeof req.query.email === 'string' ? req.query.email : undefined;
  const telefono = typeof req.query.telefono === 'string' ? req.query.telefono : undefined;
  res.json({ duplicados: await servicio.verificarDisponibilidad({ email, telefono }) });
}

module.exports = { listar, crear, disponibilidad };
