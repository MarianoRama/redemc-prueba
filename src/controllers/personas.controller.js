'use strict';

// Traduce HTTP a llamadas del service y su resultado a respuestas HTTP.
const servicio = require('../services/personas.service');

async function listar(req, res) {
  res.json(await servicio.listar({ busqueda: req.query.q, pagina: req.query.page }));
}

async function crear(req, res) {
  const persona = await servicio.crear(req.body);
  res.status(201).json({ persona });
}

module.exports = { listar, crear };
