'use strict';

// Traduce HTTP a llamadas del service y su resultado a respuestas HTTP.
const servicio = require('../services/personas.service');

async function listar(req, res) {
  res.json(await servicio.listar({ busqueda: req.query.q, pagina: req.query.page }));
}

async function crear(req, res) {
  const persona = await servicio.crear(req.body, { origen: req.get('X-Cliente-Id') || null });
  res.status(201).json({ persona });
}

async function disponibilidad(req, res) {
  const email = typeof req.query.email === 'string' ? req.query.email : undefined;
  const telefono = typeof req.query.telefono === 'string' ? req.query.telefono : undefined;
  res.json({ duplicados: await servicio.verificarDisponibilidad({ email, telefono }) });
}

module.exports = { listar, crear, disponibilidad };
