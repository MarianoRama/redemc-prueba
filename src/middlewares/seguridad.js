'use strict';

const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

// Cabeceras de seguridad, incluida una política de contenido (CSP) que solo
// permite scripts y estilos propios.
const cabeceras = helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      // Helmet por defecto permite estilos de cualquier https y estilos inline;
      // acá no hacen falta (Bootstrap se sirve desde el propio proyecto y el HTML
      // no tiene estilos inline; elemento.style desde JS no lo bloquea la CSP).
      'style-src': ["'self'"],
      'font-src': ["'self'", 'data:'],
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

// Listado: bastante permisivo (paginar y buscar genera muchas consultas), pero
// con tope para que nadie pueda saturar la base. El límite se lee en cada pedido
// para que las pruebas puedan bajarlo.
const limitarListado = rateLimit({
  windowMs: 60 * 1000,
  limit: () => Number(process.env.LIMITE_LISTADO_POR_MINUTO) || 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { errores: { general: 'Demasiadas consultas seguidas. Esperá un minuto.' } },
});

// Ediciones y borrados comparten un mismo tope, igual al de las altas, para que
// nadie pueda reescribir o vaciar la tabla en masa. Se lee en cada pedido para
// que las pruebas puedan cambiarlo.
const limitarCambios = rateLimit({
  windowMs: 60 * 1000,
  limit: () => Number(process.env.LIMITE_CAMBIOS_POR_MINUTO) || 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { errores: { general: 'Demasiados cambios seguidos. Esperá un minuto y probá de nuevo.' } },
});

module.exports = { cabeceras, limitarAltas, limitarConsultas, limitarListado, limitarCambios };
