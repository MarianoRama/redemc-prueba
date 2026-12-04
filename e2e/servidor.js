'use strict';

// Servidor para las pruebas de Playwright: crea (y vacía) una base propia,
// redemc_e2e_test, y arranca la app contra ella.
const mysql = require('mysql2/promise');

const BASE = process.env.DB_NAME_E2E || 'redemc_e2e_test';
if (!/_test$/.test(BASE)) throw new Error('La base de las pruebas e2e debe terminar en "_test".');

delete process.env.MYSQL_URL;
delete process.env.DATABASE_URL;
delete process.env.MYSQLDATABASE;
process.env.DB_NAME = BASE;
process.env.LIMITE_ALTAS_POR_MINUTO = '100000';
process.env.LIMITE_CONSULTAS_POR_MINUTO = '100000';
process.env.LIMITE_CAMBIOS_POR_MINUTO = '100000';

(async () => {
  const admin = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
  });
  await admin.query('CREATE DATABASE IF NOT EXISTS `' + BASE + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  await admin.query('DROP TABLE IF EXISTS `' + BASE + '`.personas'); // arranca siempre vacía
  await admin.end();
  await require('../server').arrancar(); // crea la tabla y escucha en PORT
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
