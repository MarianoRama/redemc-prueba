'use strict';

// Error de datos inválidos o duplicados: el middleware de errores lo convierte
// en una respuesta 422 con un mensaje por campo.
class ErrorValidacion extends Error {
  constructor(errores) {
    super('Datos inválidos');
    this.name = 'ErrorValidacion';
    this.status = 422;
    this.errores = errores;
  }
}

module.exports = { ErrorValidacion };
