'use strict';

// Punto de entrada: prepara la base y levanta el servidor.
// La aplicación está en src/ (routes → controllers → services → repositories).
const app = require('./src/app');
const { pool, prepararTabla } = require('./src/config/db');

const PORT = Number(process.env.PORT) || 3000;

async function arrancar() {
  // En Railway la base puede tardar unos segundos en aceptar conexiones.
  for (let intento = 1; ; intento++) {
    try {
      await prepararTabla();
      break;
    } catch (err) {
      if (intento >= 10) throw err;
      console.warn('Base de datos no disponible todavía (intento ' + intento + '): ' + err.message);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  return app.listen(PORT, () => console.log('Servidor escuchando en el puerto ' + PORT));
}

if (require.main === module) {
  arrancar().catch((err) => {
    console.error('No se pudo iniciar el servidor:', err);
    process.exit(1);
  });
}

module.exports = { app, pool, arrancar };
