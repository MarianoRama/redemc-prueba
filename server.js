'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const mysql = require('mysql2/promise');
const { validarPersona } = require('./public/js/validators');

const PORT = Number(process.env.PORT) || 3000;
const PAGE_SIZE = 8; // máximo de registros visibles por página

// ---------------------------------------------------------------------------
// Base de datos
// ---------------------------------------------------------------------------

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

async function prepararTabla() {
  const sql = fs.readFileSync(path.join(__dirname, 'db', 'schema.sql'), 'utf8');
  await pool.query(sql);
}

// MySQL guarda "AAAA-MM-DD HH:MM:SS" en UTC. Se devuelve en ISO 8601 para que
// el navegador la muestre en la hora local de quien mira.
function aIso(fechaMysql) {
  return fechaMysql.replace(' ', 'T') + 'Z';
}

function serializar(fila) {
  return {
    id: fila.id,
    nombre: fila.nombre,
    email: fila.email,
    telefono: fila.telefono,
    creadoEn: aIso(fila.creado_en),
  };
}

// ---------------------------------------------------------------------------
// Aplicación
// ---------------------------------------------------------------------------

const app = express();
app.set('trust proxy', 1); // detrás del proxy de Railway, para identificar bien la IP
app.disable('x-powered-by');

app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        // Se desactiva porque rompe los recursos al probar en http://localhost.
        'upgrade-insecure-requests': null,
      },
    },
  })
);
app.use(express.json({ limit: '10kb' }));

// Bootstrap se sirve desde el propio proyecto (sin CDN): la política de
// seguridad del navegador puede ser estricta ('self') y no hay dependencia externa.
app.use('/vendor/bootstrap', express.static(path.join(__dirname, 'node_modules', 'bootstrap', 'dist')));
app.use(express.static(path.join(__dirname, 'public')));

const limitarAltas = rateLimit({
  windowMs: 60 * 1000,
  // 30 altas por minuto por IP. Configurable para las pruebas, que hacen muchas seguidas.
  limit: Number(process.env.LIMITE_ALTAS_POR_MINUTO) || 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { errores: { general: 'Demasiados intentos seguidos. Esperá un minuto y probá de nuevo.' } },
});

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch (err) {
    res.status(503).json({ ok: false });
  }
});

// Listado paginado (8 por página), con búsqueda opcional. El más nuevo primero.
app.get('/api/personas', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const paginaPedida = Math.max(1, parseInt(req.query.page, 10) || 1);

    // Se escapan los comodines de LIKE para que el texto buscado se tome literal.
    const patron = '%' + q.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
    const filtro = q ? 'WHERE nombre LIKE ? OR email LIKE ? OR telefono LIKE ?' : '';
    const parametros = q ? [patron, patron, patron] : [];

    const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total FROM personas ' + filtro, parametros);
    const paginas = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const pagina = Math.min(paginaPedida, paginas);
    const desplazamiento = (pagina - 1) * PAGE_SIZE; // entero calculado acá, no viene del cliente

    const [filas] = await pool.execute(
      'SELECT id, nombre, email, telefono, creado_en FROM personas ' +
        filtro +
        ' ORDER BY id DESC LIMIT ' + PAGE_SIZE + ' OFFSET ' + desplazamiento,
      parametros
    );

    res.json({ items: filas.map(serializar), total, pagina, paginas, porPagina: PAGE_SIZE });
  } catch (err) {
    next(err);
  }
});

// Alta de una persona.
app.post('/api/personas', limitarAltas, async (req, res, next) => {
  try {
    const { valores, errores } = validarPersona(req.body);
    if (Object.keys(errores).length > 0) {
      return res.status(422).json({ errores });
    }

    // Unicidad (sin distinguir mayúsculas en el email, por la collation de la columna).
    const [existentes] = await pool.execute(
      'SELECT email, telefono FROM personas WHERE email = ? OR (? IS NOT NULL AND telefono = ?) LIMIT 5',
      [valores.email, valores.telefono, valores.telefono]
    );
    const duplicados = {};
    for (const fila of existentes) {
      if (fila.email.toLowerCase() === valores.email.toLowerCase()) {
        duplicados.email = 'Ese email ya está registrado.';
      }
      if (valores.telefono && fila.telefono === valores.telefono) {
        duplicados.telefono = 'Ese teléfono ya está registrado.';
      }
    }
    if (Object.keys(duplicados).length > 0) {
      return res.status(422).json({ errores: duplicados });
    }

    let resultado;
    try {
      [resultado] = await pool.execute(
        'INSERT INTO personas (nombre, email, telefono, creado_en) VALUES (?, ?, ?, UTC_TIMESTAMP())',
        [valores.nombre, valores.email, valores.telefono]
      );
    } catch (err) {
      // Dos altas simultáneas con el mismo dato: lo frena el índice UNIQUE de la base.
      if (err && err.code === 'ER_DUP_ENTRY') {
        const campo = String(err.sqlMessage || '').includes('telefono') ? 'telefono' : 'email';
        return res.status(422).json({
          errores: { [campo]: campo === 'email' ? 'Ese email ya está registrado.' : 'Ese teléfono ya está registrado.' },
        });
      }
      throw err;
    }

    const [[fila]] = await pool.execute(
      'SELECT id, nombre, email, telefono, creado_en FROM personas WHERE id = ?',
      [resultado.insertId]
    );
    res.status(201).json({ persona: serializar(fila) });
  } catch (err) {
    next(err);
  }
});

// Cualquier ruta /api desconocida.
app.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado.' }));

// JSON mal formado, cuerpo demasiado grande y errores inesperados.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ errores: { general: 'Los datos enviados no son válidos.' } });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ errores: { general: 'Los datos enviados son demasiado grandes.' } });
  }
  console.error(err);
  res.status(500).json({ errores: { general: 'Ocurrió un error inesperado. Probá de nuevo en un momento.' } });
});

// ---------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------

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
  app.listen(PORT, () => console.log('Servidor escuchando en el puerto ' + PORT));
}

if (require.main === module) {
  arrancar().catch((err) => {
    console.error('No se pudo iniciar el servidor:', err);
    process.exit(1);
  });
}

module.exports = { app, pool, arrancar };
