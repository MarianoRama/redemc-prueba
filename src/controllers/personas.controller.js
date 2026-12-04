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

// El id llega como texto de la URL; el service valida su formato.
async function actualizar(req, res) {
  const persona = await servicio.actualizar(req.params.id, req.body, { origen: idCliente(req.get('X-Cliente-Id')) });
  res.json({ persona });
}

// ?version= es opcional; el service valida su formato.
async function eliminar(req, res) {
  await servicio.eliminar(req.params.id, { version: req.query.version, origen: idCliente(req.get('X-Cliente-Id')) });
  res.status(204).end();
}

async function disponibilidad(req, res) {
  const texto = (valor) => (typeof valor === 'string' ? valor : undefined);
  const { email, telefono, excluir } = req.query;
  res.json({
    duplicados: await servicio.verificarDisponibilidad({ email: texto(email), telefono: texto(telefono), excluir: texto(excluir) }),
  });
}

module.exports = { listar, crear, actualizar, eliminar, disponibilidad };
