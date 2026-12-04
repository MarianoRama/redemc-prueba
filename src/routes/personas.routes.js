'use strict';

const express = require('express');
const controlador = require('../controllers/personas.controller');
const { limitarAltas, limitarConsultas, limitarListado, limitarCambios } = require('../middlewares/seguridad');
const { manejar } = require('../middlewares/errores');

const router = express.Router();

router.get('/', limitarListado, manejar(controlador.listar));
router.get('/disponibilidad', limitarConsultas, manejar(controlador.disponibilidad));
router.post('/', limitarAltas, manejar(controlador.crear));
router.put('/:id', limitarCambios, manejar(controlador.actualizar));
router.delete('/:id', limitarCambios, manejar(controlador.eliminar));

module.exports = router;
