'use strict';

const express = require('express');
const controlador = require('../controllers/personas.controller');
const { limitarAltas } = require('../middlewares/seguridad');
const { manejar } = require('../middlewares/errores');

const router = express.Router();

router.get('/', manejar(controlador.listar));
router.post('/', limitarAltas, manejar(controlador.crear));

module.exports = router;
