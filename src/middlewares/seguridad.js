'use strict';

const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

// Cabeceras de seguridad, incluida una política de contenido (CSP) que solo
// permite scripts y estilos propios.
const cabeceras = helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      // Se desactiva porque rompe los recursos al probar en http://localhost.
      'upgrade-insecure-requests': null,
    },
  },
});

// 30 altas por minuto por IP. Configurable para las pruebas, que hacen muchas seguidas.
const limitarAltas = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.LIMITE_ALTAS_POR_MINUTO) || 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { errores: { general: 'Demasiados intentos seguidos. Esperá un minuto y probá de nuevo.' } },
});

// Consultas de disponibilidad: más permisivo que las altas (se dispara mientras
// se escribe), pero con tope para que nadie pueda probar miles de emails seguidos.
const limitarConsultas = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.LIMITE_CONSULTAS_POR_MINUTO) || 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { errores: { general: 'Demasiadas consultas seguidas. Esperá un minuto.' } },
});

module.exports = { cabeceras, limitarAltas, limitarConsultas };
