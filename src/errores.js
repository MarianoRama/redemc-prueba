'use strict';

// Errores de negocio que lanza el service. No saben nada de HTTP: el
// middleware de errores decide qué respuesta corresponde a cada uno.

// Datos inválidos o duplicados: 422 con un mensaje por campo.
class ErrorValidacion extends Error {
  constructor(errores) {
    super('Datos inválidos');
    this.name = 'ErrorValidacion';
    this.status = 422;
    this.errores = errores;
  }
}

// El contacto pedido no existe (o el id ni siquiera tiene formato válido): 404.
class ErrorNoEncontrado extends Error {
  constructor(mensaje) {
    super(mensaje);
    this.name = 'ErrorNoEncontrado';
    this.status = 404;
  }
}

// Otra persona cambió el contacto mientras se editaba: 409. Lleva la versión
// actual para que el navegador la muestre sin tener que volver a pedirla.
class ErrorConflicto extends Error {
  constructor(mensaje, persona) {
    super(mensaje);
    this.name = 'ErrorConflicto';
    this.status = 409;
    this.persona = persona;
  }
}

module.exports = { ErrorValidacion, ErrorNoEncontrado, ErrorConflicto };
