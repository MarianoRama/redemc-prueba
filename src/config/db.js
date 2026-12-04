'use strict';

// Configuración y conexión a MySQL. Es el único lugar que sabe de dónde salen
// los datos de conexión (Railway o variables locales).
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

// Railway entrega la conexión como MYSQL_URL (o como MYSQLHOST, MYSQLUSER...).
// En local se usan las variables DB_* del archivo .env.example.
function configuracionDb() {
  const url = process.env.MYSQL_URL || process.env.DATABASE_URL;
  if (url) {
    const u = new URL(url);
    return {
      host: u.hostname,
      port: Number(u.port) || 3306,
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      database: u.pathname.replace(/^\//, ''),
    };
  }
  return {
    host: process.env.MYSQLHOST || process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.MYSQLPORT || process.env.DB_PORT) || 3306,
    user: process.env.MYSQLUSER || process.env.DB_USER || 'root',
    password: process.env.MYSQLPASSWORD || process.env.DB_PASSWORD || '',
    database: process.env.MYSQLDATABASE || process.env.DB_NAME || 'redemc',
  };
}

const db = configuracionDb();

const pool = mysql.createPool({
  ...db,
  // MySQL 8 autentica con caching_sha2_password: sin TLS necesita pedirle su
  // clave pública al servidor, y mysql2 lo bloquea por defecto. Se permite solo
  // dentro de la red privada de Railway (*.railway.internal), que no sale a
  // internet y va cifrada entre servicios. Fuera de ahí sigue bloqueado.
  allowPublicKeyRetrieval: db.host.endsWith('.railway.internal'),
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4',
  dateStrings: true, // las fechas llegan como texto "AAAA-MM-DD HH:MM:SS" (UTC)
});

// Crea la tabla si no existe (CREATE TABLE IF NOT EXISTS de db/schema.sql).
// Si la tabla ya existía de una versión anterior, le agrega lo que le falte: el
// índice de la fecha y la columna version. MySQL no tiene "ADD INDEX IF NOT
// EXISTS" ni "ADD COLUMN IF NOT EXISTS", así que se consulta antes. Los datos
// existentes no se tocan: las filas viejas arrancan en la versión 1.
async function prepararTabla() {
  const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'db', 'schema.sql'), 'utf8');
  await pool.query(sql);
  const [[{ existe }]] = await pool.query(
    "SELECT COUNT(*) AS existe FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'personas' AND index_name = 'idx_personas_creado_en'"
  );
  if (!existe) await pool.query('ALTER TABLE personas ADD INDEX idx_personas_creado_en (creado_en)');
  const [[{ tieneVersion }]] = await pool.query(
    "SELECT COUNT(*) AS tieneVersion FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'personas' AND column_name = 'version'"
  );
  if (!tieneVersion) await pool.query('ALTER TABLE personas ADD COLUMN version INT UNSIGNED NOT NULL DEFAULT 1');
}

module.exports = { pool, prepararTabla };
