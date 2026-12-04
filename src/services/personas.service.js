'use strict';

// Reglas de negocio de personas: validación, duplicados, paginado y el formato
// de salida. No sabe nada de HTTP (eso es del controller) ni de SQL (repository).
const repositorio = require('../repositories/personas.repository');
const { validarPersona, validarEmail, validarTelefono, validarRangoFechas } = require('../../public/js/validators');
const { ErrorValidacion, ErrorNoEncontrado, ErrorConflicto } = require('../errores');
const eventos = require('../eventos');

const POR_PAGINA = 8; // máximo de registros visibles por página
const MENSAJES_DUPLICADO = {
  email: 'Ese email ya está registrado.',
  telefono: 'Ese teléfono ya está registrado.',
};
const MENSAJE_NO_EXISTE = 'Este contacto ya no existe. Puede que otra persona lo haya eliminado.';
const MENSAJE_CONFLICTO = 'Otra persona modificó este contacto mientras lo editabas. Se cargaron los datos actuales.';
const MENSAJE_SIN_VERSION = 'Falta la versión del contacto. Recargá la página y probá de nuevo.';

// Ids y versiones válidos: enteros positivos sin ceros adelante, como los de
// la base (INT UNSIGNED). Lo demás ("abc", "0", "-1", "1.5") no puede existir.
const RE_ENTERO_POSITIVO = /^[1-9]\d{0,9}$/;
const MAX_UNSIGNED = 4294967295;

// Devuelve el entero si el valor es un número o un texto con el formato de
// arriba; si no, null.
function enteroPositivo(valor) {
  if (typeof valor === 'number') return Number.isInteger(valor) && valor >= 1 && valor <= MAX_UNSIGNED ? valor : null;
  if (typeof valor !== 'string' || !RE_ENTERO_POSITIVO.test(valor)) return null;
  const numero = Number(valor);
  return numero <= MAX_UNSIGNED ? numero : null;
}

// Id de la URL: si no tiene formato válido, el contacto no existe (404).
function leerId(valor) {
  const id = typeof valor === 'string' ? enteroPositivo(valor) : null;
  if (id === null) throw new ErrorNoEncontrado(MENSAJE_NO_EXISTE);
  return id;
}

// MySQL guarda "AAAA-MM-DD HH:MM:SS" en UTC. Se devuelve en ISO 8601 para que
// el navegador la muestre en la hora local de quien mira.
function serializar(fila) {
  return {
    id: fila.id,
    nombre: fila.nombre,
    email: fila.email,
    telefono: fila.telefono,
    creadoEn: fila.creado_en.replace(' ', 'T') + 'Z',
    version: Number(fila.version),
  };
}

// Listado paginado, del más nuevo al más viejo, con búsqueda por texto y rango
// de fechas opcionales. Una página fuera de rango se ajusta a la última (o a la
// primera). Fechas inválidas o al revés: ErrorValidacion.
async function listar({ busqueda, pagina, desde, hasta }) {
  const texto = String(busqueda || '').trim().slice(0, 100);
  const paginaPedida = Math.max(1, parseInt(pagina, 10) || 1);
  const rango = validarRangoFechas({ desde, hasta });
  if (rango.error) throw new ErrorValidacion({ fechas: rango.error });
  const criterios = { texto, desde: rango.desde, hasta: rango.hasta };

  const total = await repositorio.contar(criterios);
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const paginaFinal = Math.min(paginaPedida, paginas);
  const filas = await repositorio.listar(criterios, POR_PAGINA, (paginaFinal - 1) * POR_PAGINA);

  return { items: filas.map(serializar), total, pagina: paginaFinal, paginas, porPagina: POR_PAGINA };
}

// Al editar se pasa el id del propio contacto: que conserve su email o su
// teléfono (o les cambie mayúsculas) no es un duplicado.
async function buscarDuplicados({ email, telefono }, excluirId = null) {
  const existentes = await repositorio.buscarPorEmailOTelefono(email, telefono);
  const duplicados = {};
  for (const fila of existentes) {
    if (excluirId !== null && Number(fila.id) === excluirId) continue;
    if (email && fila.email.toLowerCase() === email.toLowerCase()) duplicados.email = MENSAJES_DUPLICADO.email;
    if (telefono && fila.telefono === telefono) duplicados.telefono = MENSAJES_DUPLICADO.telefono;
  }
  return duplicados;
}

// Dos guardados simultáneos con el mismo dato pasan el control previo a la
// vez: los frena el índice UNIQUE de la base. Convierte ese error en el mensaje
// del campo que chocó; cualquier otro error se devuelve tal cual.
function traducirDuplicado(err) {
  if (!err || err.code !== 'ER_DUP_ENTRY') return err;
  // Se mira el nombre del índice (ver db/schema.sql), no el mensaje entero:
  // el mensaje incluye el valor repetido, y un email como "telefono@x.com"
  // confundiría la búsqueda.
  // MySQL 8 lo nombra al final: "... for key 'personas.uq_personas_telefono'".
  const campo = /for key '(?:\w+\.)?uq_personas_telefono'$/.test(String(err.sqlMessage || '')) ? 'telefono' : 'email';
  return new ErrorValidacion({ [campo]: MENSAJES_DUPLICADO[campo] });
}

// Alta: valida con las mismas reglas que el navegador, controla duplicados y
// guarda. Lanza ErrorValidacion si algo no cumple. Al terminar avisa por el
// canal de eventos; "origen" identifica a la pestaña que la hizo.
async function crear(datos, { origen = null } = {}) {
  const { valores, errores } = validarPersona(datos);
  if (Object.keys(errores).length > 0) throw new ErrorValidacion(errores);

  const duplicados = await buscarDuplicados(valores);
  if (Object.keys(duplicados).length > 0) throw new ErrorValidacion(duplicados);

  let id;
  try {
    id = await repositorio.insertar(valores);
  } catch (err) {
    throw traducirDuplicado(err);
  }

  const persona = serializar(await repositorio.obtenerPorId(id));
  eventos.emit('persona-creada', { persona, origen });
  return persona;
}

// Edición con concurrencia optimista. Quien edita manda la versión que tenía a
// la vista; si mientras tanto otra persona guardó un cambio, la versión ya no
// coincide y se responde con conflicto (y los datos actuales) en vez de pisar
// lo que hizo la otra persona sin que nadie se entere.
async function actualizar(idTexto, datos, { origen = null } = {}) {
  const id = leerId(idTexto);
  const { valores, errores } = validarPersona(datos);
  const version = enteroPositivo(datos && typeof datos === 'object' ? datos.version : undefined);
  if (version === null) errores.general = MENSAJE_SIN_VERSION;
  if (Object.keys(errores).length > 0) throw new ErrorValidacion(errores);

  // Antes de buscar duplicados se mira si el contacto sigue igual: si otra
  // persona lo borró o lo cambió, eso es lo primero que hay que saber.
  const actual = await repositorio.obtenerPorId(id);
  if (!actual) throw new ErrorNoEncontrado(MENSAJE_NO_EXISTE);
  if (Number(actual.version) !== version) throw new ErrorConflicto(MENSAJE_CONFLICTO, serializar(actual));

  const duplicados = await buscarDuplicados(valores, id);
  if (Object.keys(duplicados).length > 0) throw new ErrorValidacion(duplicados);

  let actualizado;
  try {
    actualizado = await repositorio.actualizar(id, version, valores);
  } catch (err) {
    throw traducirDuplicado(err);
  }
  // Entre la lectura de arriba y el UPDATE alguien pudo borrarlo o guardar
  // primero (dos ediciones a la vez con la misma versión): el WHERE version = ?
  // deja pasar a una sola.
  if (!actualizado) await lanzarNoExisteOConflicto(id);

  const persona = serializar(await repositorio.obtenerPorId(id));
  eventos.emit('persona-actualizada', { persona, origen });
  return persona;
}

// Borrado físico. La versión es opcional: si viene, se borra solo si nadie
// editó el contacto desde que se lo vio (si no, 409 con los datos actuales,
// para no borrar algo distinto de lo que se tenía a la vista). Si no existe, 404.
async function eliminar(idTexto, { version: versionTexto, origen = null } = {}) {
  const id = leerId(idTexto);
  let version = null;
  if (versionTexto !== undefined) {
    version = typeof versionTexto === 'string' ? enteroPositivo(versionTexto) : null;
    if (version === null) throw new ErrorValidacion({ general: MENSAJE_SIN_VERSION });
  }
  if (!(await repositorio.eliminar(id, version))) await lanzarNoExisteOConflicto(id);
  eventos.emit('persona-eliminada', { id, origen });
}

// Cuando un UPDATE o DELETE condicionado no tocó ninguna fila: si el contacto
// ya no está es un 404; si está, cambió de versión y es un conflicto.
async function lanzarNoExisteOConflicto(id) {
  const fila = await repositorio.obtenerPorId(id);
  if (!fila) throw new ErrorNoEncontrado(MENSAJE_NO_EXISTE);
  throw new ErrorConflicto(MENSAJE_CONFLICTO, serializar(fila));
}

// Consulta previa al guardado: ¿el email o el teléfono ya están registrados?
// Solo se consulta un dato si su formato es válido (no tiene sentido buscar
// "ana@"). Devuelve los mensajes de los que ya existen. El control definitivo
// sigue estando al guardar y en los índices UNIQUE de la base. Al editar se
// pasa "excluir" con el id del contacto, para no avisarle que su propio email
// ya está registrado; si no tiene formato de id, se ignora.
async function verificarDisponibilidad({ email, telefono, excluir }) {
  const excluirId = typeof excluir === 'string' ? enteroPositivo(excluir) : null;
  const datos = {};
  if (email !== undefined) {
    const resultado = validarEmail(email);
    if (!resultado.error) datos.email = resultado.valor;
  }
  if (telefono !== undefined && telefono !== '' && !validarTelefono(telefono).error) datos.telefono = telefono;
  if (!datos.email && !datos.telefono) return {};
  return buscarDuplicados({ email: datos.email || null, telefono: datos.telefono || null }, excluirId);
}

// Para la reconexión del tiempo real: lo registrado después del último aviso
// que recibió el navegador. Si se perdió demasiado, no se manda todo: se avisa
// que está incompleto y el navegador vuelve a pedir el listado.
const MAX_RECUPERAR = 100;

async function registradasDespuesDe(id) {
  const filas = await repositorio.listarDespuesDe(id, MAX_RECUPERAR + 1);
  return { personas: filas.slice(0, MAX_RECUPERAR).map(serializar), incompleto: filas.length > MAX_RECUPERAR };
}

const ultimoId = () => repositorio.idMaximo();

module.exports = { listar, crear, actualizar, eliminar, verificarDisponibilidad, registradasDespuesDe, ultimoId, POR_PAGINA };
