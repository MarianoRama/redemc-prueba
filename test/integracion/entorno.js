'use strict';

/*
 * Entorno de las pruebas de integración: levanta la app contra una base MySQL
 * real pero independiente (redemc_test), nunca contra la de desarrollo.
 *
 * Variables: las mismas DB_* del servidor. DB_NAME se fuerza a la base de
 * pruebas (DB_NAME_TEST, por defecto "redemc_test").
 */
const mysql = require('mysql2/promise');

const BASE_PRUEBAS = process.env.DB_NAME_TEST || 'redemc_test';

// Protección: las pruebas vacían la tabla. Si el nombre no termina en _test,
// se corta todo antes de tocar nada.
if (!/_test$/.test(BASE_PRUEBAS)) {
  throw new Error('La base de pruebas debe terminar en "_test" (se recibió "' + BASE_PRUEBAS + '").');
}

// Se ignoran las URL completas (MYSQL_URL de Railway) y se apunta a la base de pruebas.
delete process.env.MYSQL_URL;
delete process.env.DATABASE_URL;
delete process.env.MYSQLDATABASE;
process.env.DB_NAME = BASE_PRUEBAS;
process.env.LIMITE_ALTAS_POR_MINUTO = '100000';
process.env.LIMITE_CONSULTAS_POR_MINUTO = '100000';
process.env.LIMITE_LISTADO_POR_MINUTO = '100000';
process.env.LIMITE_CAMBIOS_POR_MINUTO = '100000';
process.env.MAX_CONEXIONES_SSE_POR_IP = '100000';

const conexion = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
};

let servidor;
let app;
let pool;
let url;

// Crea la base de pruebas y la tabla, y levanta la app en un puerto libre.
async function iniciar() {
  const admin = await mysql.createConnection(conexion);
  await admin.query('CREATE DATABASE IF NOT EXISTS `' + BASE_PRUEBAS + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  await admin.end();

  // La tabla se prepara igual que al arrancar el servidor de verdad.
  ({ app, pool } = require('../../server'));
  await require('../../src/config/db').prepararTabla();
  await new Promise((resolve) => {
    servidor = app.listen(0, '127.0.0.1', resolve);
  });
  url = 'http://127.0.0.1:' + servidor.address().port;
  return url;
}

async function vaciar() {
  await pool.query('TRUNCATE TABLE personas');
}

async function terminar() {
  if (servidor) {
    servidor.closeAllConnections();
    await new Promise((resolve) => servidor.close(resolve));
  }
  if (pool) await pool.end();
}

// Atajos para pegarle a la API.
async function crear(datos) {
  const res = await fetch(url + '/api/personas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(datos),
  });
  return { status: res.status, cuerpo: await res.json() };
}

async function listar(parametros = {}) {
  const res = await fetch(url + '/api/personas?' + new URLSearchParams(parametros));
  return { status: res.status, cuerpo: await res.json() };
}

module.exports = { iniciar, vaciar, terminar, crear, listar, url: () => url, pool: () => pool };
