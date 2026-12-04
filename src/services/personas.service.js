'use strict';

// Reglas de negocio de personas: validación, duplicados, paginado y el formato
// de salida. No sabe nada de HTTP (eso es del controller) ni de SQL (repository).
const repositorio = require('../repositories/personas.repository');
const { validarPersona, validarEmail, validarTelefono, validarRangoFechas } = require('../../public/js/validators');
const { ErrorValidacion } = require('../errores');
const eventos = require('../eventos');

const POR_PAGINA = 8; // máximo de registros visibles por página
const MENSAJES_DUPLICADO = {
  email: 'Ese email ya está registrado.',
  telefono: 'Ese teléfono ya está registrado.',
};

// MySQL guarda "AAAA-MM-DD HH:MM:SS" en UTC. Se devuelve en ISO 8601 para que
// el navegador la muestre en la hora local de quien mira.
function serializar(fila) {
  return {
    id: fila.id,
    nombre: fila.nombre,
    email: fila.email,
    telefono: fila.telefono,
    creadoEn: fila.creado_en.replace(' ', 'T') + 'Z',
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

async function buscarDuplicados({ email, telefono }) {
  const existentes = await repositorio.buscarPorEmailOTelefono(email, telefono);
  const duplicados = {};
  for (const fila of existentes) {
    if (email && fila.email.toLowerCase() === email.toLowerCase()) duplicados.email = MENSAJES_DUPLICADO.email;
    if (telefono && fila.telefono === telefono) duplicados.telefono = MENSAJES_DUPLICADO.telefono;
  }
  return duplicados;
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
    // Dos altas simultáneas con el mismo dato pasan el control de arriba a la
    // vez: las frena el índice UNIQUE de la base.
    if (err && err.code === 'ER_DUP_ENTRY') {
      // Se mira el nombre del índice (ver db/schema.sql), no el mensaje entero:
      // el mensaje incluye el valor repetido, y un email como "telefono@x.com"
      // confundiría la búsqueda.
      // MySQL 8 lo nombra al final: "... for key 'personas.uq_personas_telefono'".
      const campo = /for key '(?:\w+\.)?uq_personas_telefono'$/.test(String(err.sqlMessage || '')) ? 'telefono' : 'email';
      throw new ErrorValidacion({ [campo]: MENSAJES_DUPLICADO[campo] });
    }
    throw err;
  }

  const persona = serializar(await repositorio.obtenerPorId(id));
  eventos.emit('persona-creada', { persona, origen });
  return persona;
}

// Consulta previa al guardado: ¿el email o el teléfono ya están registrados?
// Solo se consulta un dato si su formato es válido (no tiene sentido buscar
// "ana@"). Devuelve los mensajes de los que ya existen. El control definitivo
// sigue estando al guardar y en los índices UNIQUE de la base.
async function verificarDisponibilidad({ email, telefono }) {
  const datos = {};
  if (email !== undefined) {
    const resultado = validarEmail(email);
    if (!resultado.error) datos.email = resultado.valor;
  }
  if (telefono !== undefined && telefono !== '' && !validarTelefono(telefono).error) datos.telefono = telefono;
  if (!datos.email && !datos.telefono) return {};
  return buscarDuplicados({ email: datos.email || null, telefono: datos.telefono || null });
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

module.exports = { listar, crear, verificarDisponibilidad, registradasDespuesDe, ultimoId, POR_PAGINA };
