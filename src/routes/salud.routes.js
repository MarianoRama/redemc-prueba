'use strict';

const express = require('express');
const repositorio = require('../repositories/personas.repository');

const router = express.Router();

// Verifica que la app y la base respondan (lo usa Railway y el monitoreo).
router.get('/', async (req, res) => {
  try {
    await repositorio.verificarConexion();
    res.json({ ok: true });
  } catch (err) {
    res.status(503).json({ ok: false });
  }
});

module.exports = router;
