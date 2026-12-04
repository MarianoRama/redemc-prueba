'use strict';

// Express 4 no captura los errores de funciones async: este envoltorio los
// pasa al middleware de errores.
const manejar = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Cualquier ruta /api que no existe.
function noEncontrado(req, res) {
  res.status(404).json({ errores: { general: 'No encontrado.' } });
}

// Convierte cada error en una respuesta clara, sin exponer detalles internos.
// eslint-disable-next-line no-unused-vars
function manejarErrores(err, req, res, next) {
  if (err && err.name === 'ErrorValidacion') {
    return res.status(err.status).json({ errores: err.errores });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ errores: { general: 'Los datos enviados no son válidos.' } });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ errores: { general: 'Los datos enviados son demasiado grandes.' } });
  }
  console.error(err); // el detalle queda solo en los logs del servidor
  res.status(500).json({ errores: { general: 'Ocurrió un error inesperado. Probá de nuevo en un momento.' } });
}

module.exports = { manejar, noEncontrado, manejarErrores };
