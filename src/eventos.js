'use strict';

// Canal interno de eventos de la aplicación. El service avisa "se creó una
// persona" sin saber quién escucha; la ruta de SSE lo reenvía a los navegadores.
// Así el service sigue sin saber nada de HTTP.
const { EventEmitter } = require('events');

const eventos = new EventEmitter();
eventos.setMaxListeners(0); // un oyente por navegador conectado; el tope lo pone la ruta

module.exports = eventos;
