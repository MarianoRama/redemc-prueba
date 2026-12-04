'use strict';

// Acceso a datos: todo el SQL de la tabla personas vive acá.
// Siempre con parámetros (?) para evitar inyección SQL.
const { pool } = require('../config/db');

const COLUMNAS = 'id, nombre, email, telefono, creado_en';

// Arma el WHERE de la búsqueda. Se escapan los comodines de LIKE (% y _)
// para que el texto buscado se tome literal.
function filtroBusqueda(texto) {
  if (!texto) return { sql: '', parametros: [] };
  const patron = '%' + texto.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
  return {
    sql: 'WHERE nombre LIKE ? OR email LIKE ? OR telefono LIKE ?',
    parametros: [patron, patron, patron],
  };
}

async function contar(texto) {
  const filtro = filtroBusqueda(texto);
  const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total FROM personas ' + filtro.sql, filtro.parametros);
  return total;
}

// limite y desplazamiento son enteros calculados en el servidor, nunca vienen del cliente.
async function listar(texto, limite, desplazamiento) {
  const filtro = filtroBusqueda(texto);
  const [filas] = await pool.execute(
    'SELECT ' + COLUMNAS + ' FROM personas ' + filtro.sql +
      ' ORDER BY id DESC LIMIT ' + Number(limite) + ' OFFSET ' + Number(desplazamiento),
    filtro.parametros
  );
  return filas;
}

// Devuelve las filas que ya usan ese email (sin distinguir mayúsculas, por la
// collation de la columna) o ese teléfono.
async function buscarPorEmailOTelefono(email, telefono) {
  const [filas] = await pool.execute(
    'SELECT email, telefono FROM personas WHERE email = ? OR (? IS NOT NULL AND telefono = ?) LIMIT 5',
    [email, telefono, telefono]
  );
  return filas;
}

async function insertar({ nombre, email, telefono }) {
  const [resultado] = await pool.execute(
    'INSERT INTO personas (nombre, email, telefono, creado_en) VALUES (?, ?, ?, UTC_TIMESTAMP())',
    [nombre, email, telefono]
  );
  return resultado.insertId;
}

async function obtenerPorId(id) {
  const [[fila]] = await pool.execute('SELECT ' + COLUMNAS + ' FROM personas WHERE id = ?', [id]);
  return fila || null;
}

async function verificarConexion() {
  await pool.query('SELECT 1');
}

module.exports = { contar, listar, buscarPorEmailOTelefono, insertar, obtenerPorId, verificarConexion };
