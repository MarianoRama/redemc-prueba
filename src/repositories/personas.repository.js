'use strict';

// Acceso a datos: todo el SQL de la tabla personas vive acá.
// Siempre con parámetros (?) para evitar inyección SQL.
const { pool } = require('../config/db');

const COLUMNAS = 'id, nombre, email, telefono, creado_en, version';

// Fecha de JavaScript al formato de DATETIME de MySQL, en UTC.
const aDatetime = (fecha) => fecha.toISOString().slice(0, 19).replace('T', ' ');

// Arma el WHERE del listado a partir del filtro { texto, desde, hasta }.
// En el texto se escapan los comodines de LIKE (% y _) para que se busque
// literal. Las fechas forman un rango [desde, hasta): desde incluido, hasta no.
function armarFiltro({ texto, desde, hasta } = {}) {
  const condiciones = [];
  const parametros = [];
  if (texto) {
    const patron = '%' + texto.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
    condiciones.push('(nombre LIKE ? OR email LIKE ? OR telefono LIKE ?)');
    parametros.push(patron, patron, patron);
  }
  if (desde) {
    condiciones.push('creado_en >= ?');
    parametros.push(aDatetime(desde));
  }
  if (hasta) {
    condiciones.push('creado_en < ?');
    parametros.push(aDatetime(hasta));
  }
  return { sql: condiciones.length ? 'WHERE ' + condiciones.join(' AND ') : '', parametros };
}

async function contar(criterios) {
  const filtro = armarFiltro(criterios);
  const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total FROM personas ' + filtro.sql, filtro.parametros);
  return total;
}

// limite y desplazamiento son enteros calculados en el servidor, nunca vienen del cliente.
async function listar(criterios, limite, desplazamiento) {
  const filtro = armarFiltro(criterios);
  const [filas] = await pool.execute(
    'SELECT ' + COLUMNAS + ' FROM personas ' + filtro.sql +
      ' ORDER BY id DESC LIMIT ' + Number(limite) + ' OFFSET ' + Number(desplazamiento),
    filtro.parametros
  );
  return filas;
}

// Devuelve las filas que ya usan ese email (sin distinguir mayúsculas, por la
// collation de la columna) o ese teléfono. Trae el id para que, al editar, el
// service pueda no contar al propio contacto.
async function buscarPorEmailOTelefono(email, telefono) {
  const [filas] = await pool.execute(
    'SELECT id, email, telefono FROM personas WHERE email = ? OR (? IS NOT NULL AND telefono = ?) LIMIT 5',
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

// Edición con concurrencia optimista: solo actualiza si la versión sigue siendo
// la que tenía quien editó, y la sube en el mismo UPDATE. Devuelve true si
// actualizó; false si el contacto no existe o alguien lo cambió antes.
// creado_en y el id no se tocan: el contacto conserva su lugar en el listado.
async function actualizar(id, version, { nombre, email, telefono }) {
  const [resultado] = await pool.execute(
    'UPDATE personas SET nombre = ?, email = ?, telefono = ?, version = version + 1 WHERE id = ? AND version = ?',
    [nombre, email, telefono, id, version]
  );
  return resultado.affectedRows > 0;
}

// Borrado físico. Si se pasa la versión, solo borra si sigue siendo esa (que
// nadie lo haya editado mientras se decidía borrarlo). Devuelve true si borró.
async function eliminar(id, version = null) {
  const [resultado] = version === null
    ? await pool.execute('DELETE FROM personas WHERE id = ?', [id])
    : await pool.execute('DELETE FROM personas WHERE id = ? AND version = ?', [id, version]);
  return resultado.affectedRows > 0;
}

async function obtenerPorId(id) {
  const [[fila]] = await pool.execute('SELECT ' + COLUMNAS + ' FROM personas WHERE id = ?', [id]);
  return fila || null;
}

// Id más alto registrado (0 si la tabla está vacía).
async function idMaximo() {
  const [[{ maximo }]] = await pool.query('SELECT COALESCE(MAX(id), 0) AS maximo FROM personas');
  return Number(maximo);
}

// Personas registradas después de cierto id, de la más vieja a la más nueva.
async function listarDespuesDe(id, limite) {
  const [filas] = await pool.execute(
    'SELECT ' + COLUMNAS + ' FROM personas WHERE id > ? ORDER BY id ASC LIMIT ' + Number(limite),
    [id]
  );
  return filas;
}

async function verificarConexion() {
  await pool.query('SELECT 1');
}

module.exports = {
  contar,
  listar,
  buscarPorEmailOTelefono,
  insertar,
  actualizar,
  eliminar,
  obtenerPorId,
  idMaximo,
  listarDespuesDe,
  verificarConexion,
};
