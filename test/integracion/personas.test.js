'use strict';

// Pruebas de integración: la API completa contra MySQL real (base redemc_test).
// Se corren con: npm run test:integracion (necesita MySQL, ver README).
const { describe, test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const entorno = require('./entorno');
const { crear, listar } = entorno;

const ana = { nombre: 'Ana Pérez', email: 'ana@ejemplo.com', telefono: '097680102' };

// Carga n personas en orden; la última queda como la más nueva.
async function cargar(n) {
  for (let i = 1; i <= n; i++) {
    const { status } = await crear({ nombre: 'Persona ' + 'abcdefghijklmnopqrstuvwxyz'[i % 26], email: 'p' + i + '@ejemplo.com' });
    assert.equal(status, 201);
  }
}

before(async () => {
  await entorno.iniciar();
});
beforeEach(async () => {
  await entorno.vaciar();
});
after(async () => {
  await entorno.terminar();
});

describe('alta de personas', () => {
  test('guarda una persona válida y devuelve 201 con la fecha de inserción', async () => {
    const { status, cuerpo } = await crear(ana);
    assert.equal(status, 201);
    assert.equal(cuerpo.persona.nombre, 'Ana Pérez');
    assert.equal(cuerpo.persona.telefono, '097680102');
    assert.match(cuerpo.persona.creadoEn, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    // La fecha la pone la base al insertar: tiene que ser de hace segundos.
    assert.ok(Math.abs(Date.now() - Date.parse(cuerpo.persona.creadoEn)) < 60 * 1000);
  });

  test('persiste: lo guardado aparece al listar', async () => {
    await crear(ana);
    const { cuerpo } = await listar();
    assert.equal(cuerpo.total, 1);
    assert.equal(cuerpo.items[0].email, 'ana@ejemplo.com');
  });

  test('normaliza el nombre y guarda el teléfono vacío como null', async () => {
    const { cuerpo } = await crear({ nombre: '  Ana   Pérez ', email: 'ana@ejemplo.com', telefono: '' });
    assert.equal(cuerpo.persona.nombre, 'Ana Pérez');
    assert.equal(cuerpo.persona.telefono, null);
  });

  test('devuelve 422 con un error por cada campo inválido y no guarda nada', async () => {
    const { status, cuerpo } = await crear({ nombre: '   ', email: 'ana@', telefono: '+59897680102' });
    assert.equal(status, 422);
    assert.deepEqual(Object.keys(cuerpo.errores).sort(), ['email', 'nombre', 'telefono']);
    assert.equal((await listar()).cuerpo.total, 0);
  });

  test('rechaza etiquetas HTML en el nombre (no llegan a la base)', async () => {
    const { status, cuerpo } = await crear({ nombre: '<script>alert(1)</script>', email: 'x@ejemplo.com' });
    assert.equal(status, 422);
    assert.ok(cuerpo.errores.nombre);
  });
});

describe('duplicados', () => {
  test('email repetido sin distinguir mayúsculas', async () => {
    await crear(ana);
    const { status, cuerpo } = await crear({ nombre: 'Otra', email: 'ANA@Ejemplo.COM' });
    assert.equal(status, 422);
    assert.equal(cuerpo.errores.email, 'Ese email ya está registrado.');
  });

  test('teléfono repetido', async () => {
    await crear(ana);
    const { status, cuerpo } = await crear({ nombre: 'Otra', email: 'otra@ejemplo.com', telefono: '097680102' });
    assert.equal(status, 422);
    assert.equal(cuerpo.errores.telefono, 'Ese teléfono ya está registrado.');
  });

  test('email y teléfono repetidos a la vez informan los dos', async () => {
    await crear(ana);
    const { cuerpo } = await crear({ nombre: 'Otra', email: 'ana@ejemplo.com', telefono: '097680102' });
    assert.ok(cuerpo.errores.email && cuerpo.errores.telefono);
  });

  test('varias personas sin teléfono no chocan entre sí', async () => {
    assert.equal((await crear({ nombre: 'Uno', email: 'uno@ejemplo.com' })).status, 201);
    assert.equal((await crear({ nombre: 'Dos', email: 'dos@ejemplo.com' })).status, 201);
  });

  test('concurrencia: 10 altas simultáneas con el mismo email guardan una sola', async () => {
    const respuestas = await Promise.all(
      Array.from({ length: 10 }, (_, i) => crear({ nombre: 'Intento', email: 'igual@ejemplo.com', telefono: '09900000' + i }))
    );
    const estados = respuestas.map((r) => r.status).sort();
    assert.equal(estados.filter((s) => s === 201).length, 1);
    assert.equal(estados.filter((s) => s === 422).length, 9);
    assert.equal((await listar()).cuerpo.total, 1);
  });

  test('concurrencia: 10 altas simultáneas con el mismo teléfono guardan una sola', async () => {
    const respuestas = await Promise.all(
      Array.from({ length: 10 }, (_, i) => crear({ nombre: 'Intento', email: 'p' + i + '@ejemplo.com', telefono: '097680102' }))
    );
    assert.equal(respuestas.filter((r) => r.status === 201).length, 1);
    for (const r of respuestas.filter((r) => r.status === 422)) {
      assert.equal(r.cuerpo.errores.telefono, 'Ese teléfono ya está registrado.');
    }
  });
});

describe('disponibilidad (consulta previa al guardado)', () => {
  async function disponibilidad(parametros) {
    const res = await fetch(entorno.url() + '/api/personas/disponibilidad?' + new URLSearchParams(parametros));
    return { status: res.status, cuerpo: await res.json() };
  }

  test('email y teléfono libres no devuelven duplicados', async () => {
    const { status, cuerpo } = await disponibilidad({ email: 'libre@ejemplo.com', telefono: '099123456' });
    assert.equal(status, 200);
    assert.deepEqual(cuerpo, { duplicados: {} });
  });

  test('informa el email ya registrado sin distinguir mayúsculas', async () => {
    await crear(ana);
    const { cuerpo } = await disponibilidad({ email: 'ANA@ejemplo.com' });
    assert.deepEqual(cuerpo.duplicados, { email: 'Ese email ya está registrado.' });
  });

  test('informa el teléfono ya registrado', async () => {
    await crear(ana);
    const { cuerpo } = await disponibilidad({ telefono: '097680102' });
    assert.deepEqual(cuerpo.duplicados, { telefono: 'Ese teléfono ya está registrado.' });
  });

  test('no consulta datos con formato inválido', async () => {
    await crear(ana);
    // "097680102 " (con espacio) no es un formato válido: no se busca.
    const { cuerpo } = await disponibilidad({ email: 'ana@', telefono: '097680102 ' });
    assert.deepEqual(cuerpo.duplicados, {});
  });

  test('sin parámetros responde vacío', async () => {
    const { status, cuerpo } = await disponibilidad({});
    assert.equal(status, 200);
    assert.deepEqual(cuerpo.duplicados, {});
  });
});

describe('sincronización en tiempo real (SSE)', () => {
  // Abre la conexión SSE y junta los eventos "persona-creada" que lleguen.
  async function escuchar(cliente) {
    const control = new AbortController();
    const res = await fetch(entorno.url() + '/api/personas/eventos' + (cliente ? '?cliente=' + cliente : ''), {
      signal: control.signal,
    });
    const recibidos = [];
    const lector = res.body.getReader();
    const decodificador = new TextDecoder();
    let pendiente = '';
    (async () => {
      try {
        for (;;) {
          const { value, done } = await lector.read();
          if (done) break;
          pendiente += decodificador.decode(value, { stream: true });
          let fin;
          while ((fin = pendiente.indexOf('\n\n')) >= 0) {
            const bloque = pendiente.slice(0, fin);
            pendiente = pendiente.slice(fin + 2);
            const data = bloque.split('\n').find((l) => l.startsWith('data: '));
            if (bloque.includes('event: persona-creada') && data) recibidos.push(JSON.parse(data.slice(6)));
          }
        }
      } catch (err) {
        /* conexión cerrada por la prueba */
      }
    })();
    return { res, recibidos, cerrar: () => control.abort() };
  }

  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

  test('responde como text/event-stream', async () => {
    const conexion = await escuchar();
    assert.equal(conexion.res.status, 200);
    assert.match(conexion.res.headers.get('content-type'), /^text\/event-stream/);
    conexion.cerrar();
  });

  test('avisa a los demás navegadores conectados cuando se registra una persona', async () => {
    const a = await escuchar('pestana-a-123');
    const b = await escuchar('pestana-b-456');
    const { cuerpo } = await crear(ana);
    await esperar(200);
    assert.deepEqual(a.recibidos, [cuerpo.persona]);
    assert.deepEqual(b.recibidos, [cuerpo.persona]);
    a.cerrar();
    b.cerrar();
  });

  test('no le manda el aviso a la pestaña que hizo el alta', async () => {
    const propia = await escuchar('pestana-propia-1');
    const otra = await escuchar('pestana-otra-22');
    const res = await fetch(entorno.url() + '/api/personas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Cliente-Id': 'pestana-propia-1' },
      body: JSON.stringify(ana),
    });
    assert.equal(res.status, 201);
    await esperar(200);
    assert.equal(propia.recibidos.length, 0);
    assert.equal(otra.recibidos.length, 1);
    propia.cerrar();
    otra.cerrar();
  });

  test('un alta rechazada no genera aviso', async () => {
    const conexion = await escuchar();
    await crear({ nombre: '', email: 'mal' });
    await esperar(200);
    assert.equal(conexion.recibidos.length, 0);
    conexion.cerrar();
  });
});

describe('listado y paginado', () => {
  test('lista vacía: una página, sin registros', async () => {
    const { cuerpo } = await listar();
    assert.deepEqual(cuerpo, { items: [], total: 0, pagina: 1, paginas: 1, porPagina: 8 });
  });

  test('8 por página, del más nuevo al más viejo', async () => {
    await cargar(19);
    const p1 = (await listar({ page: 1 })).cuerpo;
    assert.equal(p1.items.length, 8);
    assert.equal(p1.total, 19);
    assert.equal(p1.paginas, 3);
    assert.equal(p1.items[0].email, 'p19@ejemplo.com');
    const ids = p1.items.map((p) => p.id);
    assert.deepEqual(ids, [...ids].sort((a, b) => b - a));

    const p3 = (await listar({ page: 3 })).cuerpo;
    assert.equal(p3.items.length, 3);
    assert.equal(p3.items[2].email, 'p1@ejemplo.com');
  });

  test('exactamente 8 registros entran en una sola página', async () => {
    await cargar(8);
    const { cuerpo } = await listar();
    assert.equal(cuerpo.paginas, 1);
    assert.equal(cuerpo.items.length, 8);
  });

  test('las páginas no repiten ni pierden registros', async () => {
    await cargar(17);
    const vistos = [];
    for (let p = 1; p <= 3; p++) vistos.push(...(await listar({ page: p })).cuerpo.items.map((i) => i.id));
    assert.equal(vistos.length, 17);
    assert.equal(new Set(vistos).size, 17);
  });

  test('páginas fuera de rango o inválidas se ajustan', async () => {
    await cargar(10);
    assert.equal((await listar({ page: 99 })).cuerpo.pagina, 2);
    assert.equal((await listar({ page: 0 })).cuerpo.pagina, 1);
    assert.equal((await listar({ page: -3 })).cuerpo.pagina, 1);
    assert.equal((await listar({ page: 'abc' })).cuerpo.pagina, 1);
  });

  test('el último registro guardado queda primero en la página 1', async () => {
    await cargar(9);
    await crear(ana);
    const { cuerpo } = await listar();
    assert.equal(cuerpo.items[0].email, 'ana@ejemplo.com');
  });
});

describe('búsqueda', () => {
  test('filtra por nombre, email o teléfono, y pagina el resultado', async () => {
    await crear(ana);
    await crear({ nombre: 'Bruno Silva', email: 'bruno@otro.com', telefono: '099111222' });
    assert.equal((await listar({ q: 'pérez' })).cuerpo.total, 1);
    assert.equal((await listar({ q: 'otro.com' })).cuerpo.total, 1);
    assert.equal((await listar({ q: '099111' })).cuerpo.total, 1);
    assert.equal((await listar({ q: 'nadie' })).cuerpo.total, 0);
  });

  test('ignora tildes y mayúsculas', async () => {
    await crear(ana);
    assert.equal((await listar({ q: 'PEREZ' })).cuerpo.total, 1);
  });

  test('los comodines % y _ se buscan como texto literal', async () => {
    await crear(ana);
    assert.equal((await listar({ q: '%' })).cuerpo.total, 0);
    assert.equal((await listar({ q: '_' })).cuerpo.total, 0);
  });
});

describe('errores y salud', () => {
  test('JSON mal formado devuelve 400 sin detalles internos', async () => {
    const res = await fetch(entorno.url() + '/api/personas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"nombre":',
    });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errores: { general: 'Los datos enviados no son válidos.' } });
  });

  test('cuerpo de más de 10 KB devuelve 413', async () => {
    const res = await fetch(entorno.url() + '/api/personas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre: 'a'.repeat(11 * 1024), email: 'a@b.co' }),
    });
    assert.equal(res.status, 413);
  });

  test('ruta /api desconocida devuelve 404 en JSON', async () => {
    const res = await fetch(entorno.url() + '/api/no-existe');
    assert.equal(res.status, 404);
  });

  test('/health responde ok con la base conectada', async () => {
    const res = await fetch(entorno.url() + '/health');
    assert.deepEqual(await res.json(), { ok: true });
  });

  test('sirve la página, los scripts y Bootstrap', async () => {
    for (const ruta of ['/', '/js/app.js', '/js/validators.js', '/vendor/bootstrap/css/bootstrap.min.css']) {
      const res = await fetch(entorno.url() + ruta);
      assert.equal(res.status, 200, ruta);
    }
  });

  test('envía cabeceras de seguridad (CSP de helmet)', async () => {
    const res = await fetch(entorno.url() + '/');
    assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
    assert.equal(res.headers.get('x-powered-by'), null);
  });
});
