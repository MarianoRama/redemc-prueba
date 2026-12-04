'use strict';

// Pruebas de integración: la API completa contra MySQL real (base redemc_test).
// Se corren con: npm run test:integracion (necesita MySQL, ver README).
const { describe, test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const entorno = require('./entorno');
const { crear, listar } = entorno;

const ana = { nombre: 'Ana Pérez', email: 'ana@ejemplo.com', telefono: '097680102' };

// Edita por la API. "cabeceras" permite mandar X-Cliente-Id.
async function editar(id, datos, cabeceras = {}) {
  const res = await fetch(entorno.url() + '/api/personas/' + id, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...cabeceras },
    body: JSON.stringify(datos),
  });
  return { status: res.status, cuerpo: await res.json() };
}

// Borra por la API. "consulta" permite mandar ?version=.
async function eliminar(id, { consulta = '', cabeceras = {} } = {}) {
  const res = await fetch(entorno.url() + '/api/personas/' + id + (consulta ? '?' + consulta : ''), {
    method: 'DELETE',
    headers: cabeceras,
  });
  const texto = await res.text();
  return { status: res.status, cuerpo: texto ? JSON.parse(texto) : null };
}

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

  test('un teléfono que no es texto (número, booleano, objeto) se rechaza, no se guarda como vacío', async () => {
    for (const telefono of [97680102, true, false, 0, {}, ['097680102']]) {
      const { status, cuerpo } = await crear({ nombre: 'Ana Pérez', email: 'tipo@ejemplo.com', telefono });
      assert.equal(status, 422, JSON.stringify(telefono));
      assert.ok(cuerpo.errores.telefono);
    }
    assert.equal((await listar()).cuerpo.total, 0);
  });

  test("un email válido con símbolos (o'brien) se guarda tal cual y la consulta sigue siendo segura", async () => {
    const { status, cuerpo } = await crear({ nombre: 'Sean Obrien', email: "o'brien+ventas@ejemplo.com" });
    assert.equal(status, 201);
    assert.equal(cuerpo.persona.email, "o'brien+ventas@ejemplo.com");
    assert.equal((await listar({ q: "o'brien" })).cuerpo.total, 1);
    assert.equal((await crear({ nombre: 'Otro', email: "O'BRIEN+ventas@EJEMPLO.com" })).status, 422);
  });

  test('un email con la parte local de más de 64 caracteres se rechaza', async () => {
    const { status, cuerpo } = await crear({ nombre: 'Ana', email: 'a'.repeat(65) + '@ejemplo.com' });
    assert.equal(status, 422);
    assert.ok(cuerpo.errores.email);
  });

  test('un nombre con tabulación o salto de línea se rechaza', async () => {
    for (const nombre of ['Ana\tPérez', 'Ana\nPérez']) {
      const { status, cuerpo } = await crear({ nombre, email: 'tab@ejemplo.com' });
      assert.equal(status, 422);
      assert.ok(cuerpo.errores.nombre);
    }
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

describe('duplicados frenados por el índice UNIQUE', () => {
  // El valor repetido aparece en el mensaje de MySQL: el campo se tiene que
  // sacar del nombre del índice, no de buscar "telefono" en el mensaje.
  const telefonoEnEmail = { nombre: 'Ana Pérez', email: 'telefono@ejemplo.com', telefono: '097680102' };

  test('concurrencia: 10 altas simultáneas con el email "telefono@ejemplo.com" informan el error en email', async () => {
    const respuestas = await Promise.all(
      Array.from({ length: 10 }, (_, i) => crear({ nombre: 'Intento', email: 'telefono@ejemplo.com', telefono: '09900000' + i }))
    );
    assert.equal(respuestas.filter((r) => r.status === 201).length, 1);
    for (const r of respuestas.filter((r) => r.status === 422)) {
      assert.deepEqual(r.cuerpo.errores, { email: 'Ese email ya está registrado.' });
    }
  });

  test('si el control previo no lo ve, el índice informa el campo correcto', async () => {
    // Se saltea la consulta previa para forzar que el choque lo detecte la base,
    // como pasa cuando dos altas llegan a la vez.
    const repositorio = require('../../src/repositories/personas.repository');
    const original = repositorio.buscarPorEmailOTelefono;
    await crear(telefonoEnEmail);
    repositorio.buscarPorEmailOTelefono = async () => [];
    try {
      const porEmail = await crear({ nombre: 'Otra', email: 'telefono@ejemplo.com', telefono: '099111222' });
      assert.equal(porEmail.status, 422);
      assert.deepEqual(porEmail.cuerpo.errores, { email: 'Ese email ya está registrado.' });

      const porTelefono = await crear({ nombre: 'Otra', email: 'email@ejemplo.com', telefono: '097680102' });
      assert.equal(porTelefono.status, 422);
      assert.deepEqual(porTelefono.cuerpo.errores, { telefono: 'Ese teléfono ya está registrado.' });
    } finally {
      repositorio.buscarPorEmailOTelefono = original;
    }
  });
});

describe('edición de personas', () => {
  const NO_EXISTE = { errores: { general: 'Este contacto ya no existe. Puede que otra persona lo haya eliminado.' } };
  const SIN_VERSION = { errores: { general: 'Falta la versión del contacto. Recargá la página y probá de nuevo.' } };
  const MENSAJE_CONFLICTO = 'Otra persona modificó este contacto mientras lo editabas. Se cargaron los datos actuales.';

  test('las personas nuevas arrancan en la versión 1', async () => {
    const { cuerpo } = await crear(ana);
    assert.equal(cuerpo.persona.version, 1);
    assert.equal((await listar()).cuerpo.items[0].version, 1);
  });

  test('edita, sube la versión y conserva id, fecha de alta y lugar en el listado', async () => {
    await cargar(3);
    const { cuerpo: alta } = await crear(ana);
    await crear({ nombre: 'Bruno Silva', email: 'bruno@ejemplo.com' }); // queda más nuevo que Ana
    const antes = (await listar()).cuerpo.items.map((p) => p.id);

    const { status, cuerpo } = await editar(alta.persona.id, {
      nombre: '  Ana  María Pérez ',
      email: 'ana.maria@ejemplo.com',
      telefono: '',
      version: 1,
    });
    assert.equal(status, 200);
    assert.deepEqual(cuerpo.persona, {
      id: alta.persona.id,
      nombre: 'Ana María Pérez',
      email: 'ana.maria@ejemplo.com',
      telefono: null,
      creadoEn: alta.persona.creadoEn,
      version: 2,
    });

    const despues = (await listar()).cuerpo.items;
    assert.deepEqual(despues.map((p) => p.id), antes); // mismo orden
    assert.deepEqual(despues.find((p) => p.id === alta.persona.id), cuerpo.persona); // persistió
    assert.equal((await editar(alta.persona.id, { ...ana, version: 2 })).cuerpo.persona.version, 3);
  });

  test('aplica las mismas validaciones que el alta y no cambia nada', async () => {
    const { cuerpo: alta } = await crear(ana);
    const { status, cuerpo } = await editar(alta.persona.id, { nombre: '<b>', email: 'ana@', telefono: '97680102', version: 1 });
    assert.equal(status, 422);
    assert.deepEqual(Object.keys(cuerpo.errores).sort(), ['email', 'nombre', 'telefono']);
    assert.deepEqual((await listar()).cuerpo.items[0], alta.persona);
  });

  test('no deja usar el email (sin distinguir mayúsculas) ni el teléfono de otro contacto', async () => {
    const { cuerpo: alta } = await crear(ana);
    await crear({ nombre: 'Bruno Silva', email: 'bruno@ejemplo.com', telefono: '099111222' });

    const porEmail = await editar(alta.persona.id, { ...ana, email: 'BRUNO@Ejemplo.com', version: 1 });
    assert.equal(porEmail.status, 422);
    assert.deepEqual(porEmail.cuerpo.errores, { email: 'Ese email ya está registrado.' });

    const porTelefono = await editar(alta.persona.id, { ...ana, telefono: '099111222', version: 1 });
    assert.equal(porTelefono.status, 422);
    assert.deepEqual(porTelefono.cuerpo.errores, { telefono: 'Ese teléfono ya está registrado.' });

    assert.equal((await listar({ q: 'ana' })).cuerpo.items[0].version, 1);
  });

  test('conservar su propio email y teléfono no es un duplicado, ni cambiarles mayúsculas', async () => {
    const { cuerpo: alta } = await crear(ana);
    const mismo = await editar(alta.persona.id, { ...ana, nombre: 'Ana Pérez Gómez', version: 1 });
    assert.equal(mismo.status, 200);
    const mayusculas = await editar(alta.persona.id, { ...ana, email: 'ANA@Ejemplo.com', version: 2 });
    assert.equal(mayusculas.status, 200);
    assert.equal(mayusculas.cuerpo.persona.email, 'ANA@Ejemplo.com');
    assert.equal(mayusculas.cuerpo.persona.version, 3);
  });

  test('la versión es obligatoria y tiene que ser un entero desde 1', async () => {
    const { cuerpo: alta } = await crear(ana);
    for (const version of [undefined, null, 0, -1, 1.5, '', 'abc', true, [1], {}, 2 ** 32]) {
      const { status, cuerpo } = await editar(alta.persona.id, { ...ana, version });
      assert.equal(status, 422, JSON.stringify(version));
      assert.deepEqual(cuerpo, SIN_VERSION, JSON.stringify(version));
    }
    assert.equal((await listar()).cuerpo.items[0].version, 1);
  });

  test('con una versión vieja responde 409 con los datos actuales y no pisa nada', async () => {
    const { cuerpo: alta } = await crear(ana);
    const { cuerpo: primera } = await editar(alta.persona.id, { ...ana, nombre: 'Ana Otra', version: 1 });
    const { status, cuerpo } = await editar(alta.persona.id, { ...ana, nombre: 'Ana Vieja', version: 1 });
    assert.equal(status, 409);
    assert.deepEqual(cuerpo, { errores: { general: MENSAJE_CONFLICTO }, persona: primera.persona });
    assert.equal((await listar()).cuerpo.items[0].nombre, 'Ana Otra');
  });

  test('un contacto inexistente o un id inválido responden 404', async () => {
    await crear(ana);
    for (const id of ['999', 'abc', '0', '-1', '1.5', '01', '99999999999', '9999999999', '1e3']) {
      const { status, cuerpo } = await editar(id, { ...ana, version: 1 });
      assert.equal(status, 404, id);
      assert.deepEqual(cuerpo, NO_EXISTE, id);
    }
  });

  test('editar un contacto recién eliminado responde 404', async () => {
    const { cuerpo: alta } = await crear(ana);
    await entorno.pool().execute('DELETE FROM personas WHERE id = ?', [alta.persona.id]);
    const { status, cuerpo } = await editar(alta.persona.id, { ...ana, version: 1 });
    assert.equal(status, 404);
    assert.deepEqual(cuerpo, NO_EXISTE);
  });

  test('concurrencia: dos ediciones con la misma versión, una guarda y la otra recibe 409', async () => {
    const { cuerpo: alta } = await crear(ana);
    const respuestas = await Promise.all([
      editar(alta.persona.id, { ...ana, nombre: 'Ana Uno', version: 1 }),
      editar(alta.persona.id, { ...ana, nombre: 'Ana Dos', version: 1 }),
    ]);
    const estados = respuestas.map((r) => r.status).sort();
    assert.deepEqual(estados, [200, 409]);
    const ganadora = respuestas.find((r) => r.status === 200).cuerpo.persona;
    const perdedora = respuestas.find((r) => r.status === 409).cuerpo;
    assert.equal(ganadora.version, 2);
    assert.deepEqual(perdedora.persona, ganadora);
    assert.equal((await listar()).cuerpo.items[0].nombre, ganadora.nombre);
  });

  test('concurrencia: si el control previo no lo ve, el índice frena el duplicado al editar', async () => {
    const repositorio = require('../../src/repositories/personas.repository');
    const original = repositorio.buscarPorEmailOTelefono;
    const { cuerpo: alta } = await crear(ana);
    await crear({ nombre: 'Bruno Silva', email: 'telefono@ejemplo.com', telefono: '099111222' });
    repositorio.buscarPorEmailOTelefono = async () => [];
    try {
      const porEmail = await editar(alta.persona.id, { ...ana, email: 'telefono@ejemplo.com', version: 1 });
      assert.equal(porEmail.status, 422);
      assert.deepEqual(porEmail.cuerpo.errores, { email: 'Ese email ya está registrado.' });
      const porTelefono = await editar(alta.persona.id, { ...ana, telefono: '099111222', version: 1 });
      assert.equal(porTelefono.status, 422);
      assert.deepEqual(porTelefono.cuerpo.errores, { telefono: 'Ese teléfono ya está registrado.' });
    } finally {
      repositorio.buscarPorEmailOTelefono = original;
    }
  });

  test('las ediciones tienen tope por minuto (429 con el formato de errores)', async () => {
    const { cuerpo: alta } = await crear(ana);
    const anterior = process.env.LIMITE_CAMBIOS_POR_MINUTO;
    process.env.LIMITE_CAMBIOS_POR_MINUTO = '1';
    try {
      const respuestas = [];
      for (let i = 0; i < 3; i++) respuestas.push(await editar(alta.persona.id, { ...ana, version: 1 + i }));
      assert.equal(respuestas.at(-1).status, 429);
      assert.deepEqual(respuestas.at(-1).cuerpo, {
        errores: { general: 'Demasiados cambios seguidos. Esperá un minuto y probá de nuevo.' },
      });
    } finally {
      process.env.LIMITE_CAMBIOS_POR_MINUTO = anterior;
    }
  });
});

describe('eliminación de personas', () => {
  const NO_EXISTE = { errores: { general: 'Este contacto ya no existe. Puede que otra persona lo haya eliminado.' } };

  test('borra el contacto, responde 204 sin cuerpo y la página se acomoda', async () => {
    await cargar(9); // dos páginas: 8 + 1
    const pagina1 = (await listar()).cuerpo;
    assert.equal(pagina1.paginas, 2);
    const borrado = pagina1.items[3];

    const res = await fetch(entorno.url() + '/api/personas/' + borrado.id, { method: 'DELETE' });
    assert.equal(res.status, 204);
    assert.equal(await res.text(), '');

    const despues = (await listar()).cuerpo;
    assert.equal(despues.total, 8);
    assert.equal(despues.paginas, 1);
    assert.equal(despues.items.length, 8);
    assert.ok(!despues.items.some((p) => p.id === borrado.id));
    // El que estaba en la página 2 sube a la 1; pedir la 2 ahora devuelve la 1.
    assert.equal(despues.items.at(-1).email, 'p1@ejemplo.com');
    assert.equal((await listar({ page: 2 })).cuerpo.pagina, 1);
  });

  test('libera el email y el teléfono para un alta nueva', async () => {
    const { cuerpo } = await crear(ana);
    assert.equal((await eliminar(cuerpo.persona.id)).status, 204);
    assert.equal((await crear(ana)).status, 201);
  });

  test('un contacto inexistente o un id inválido responden 404', async () => {
    await crear(ana);
    for (const id of ['999', 'abc', '0', '-1', '1.5', '99999999999']) {
      const { status, cuerpo } = await eliminar(id);
      assert.equal(status, 404, id);
      assert.deepEqual(cuerpo, NO_EXISTE, id);
    }
    assert.equal((await listar()).cuerpo.total, 1);
  });

  test('borrar dos veces: la segunda responde 404', async () => {
    const { cuerpo } = await crear(ana);
    assert.equal((await eliminar(cuerpo.persona.id)).status, 204);
    const segunda = await eliminar(cuerpo.persona.id);
    assert.equal(segunda.status, 404);
    assert.deepEqual(segunda.cuerpo, NO_EXISTE);
  });

  test('con la versión actual borra; con una vieja responde 409 con los datos actuales', async () => {
    const { cuerpo: alta } = await crear(ana);
    const { cuerpo: editada } = await editar(alta.persona.id, { ...ana, nombre: 'Ana Editada', version: 1 });

    const vieja = await eliminar(alta.persona.id, { consulta: 'version=1' });
    assert.equal(vieja.status, 409);
    assert.deepEqual(vieja.cuerpo, {
      errores: { general: 'Otra persona modificó este contacto mientras lo editabas. Se cargaron los datos actuales.' },
      persona: editada.persona,
    });
    assert.equal((await listar()).cuerpo.total, 1);

    assert.equal((await eliminar(alta.persona.id, { consulta: 'version=2' })).status, 204);
    assert.equal((await listar()).cuerpo.total, 0);
  });

  test('una versión mal formada responde 422 y no borra', async () => {
    const { cuerpo: alta } = await crear(ana);
    for (const consulta of ['version=', 'version=abc', 'version=0', 'version=-1', 'version=1.5', 'version=1&version=1']) {
      const { status, cuerpo } = await eliminar(alta.persona.id, { consulta });
      assert.equal(status, 422, consulta);
      assert.deepEqual(cuerpo, { errores: { general: 'Falta la versión del contacto. Recargá la página y probá de nuevo.' } });
    }
    assert.equal((await listar()).cuerpo.total, 1);
  });

  test('editar un contacto borrado por la API responde 404', async () => {
    const { cuerpo: alta } = await crear(ana);
    await eliminar(alta.persona.id);
    const { status, cuerpo } = await editar(alta.persona.id, { ...ana, version: 1 });
    assert.equal(status, 404);
    assert.deepEqual(cuerpo, NO_EXISTE);
  });

  test('los borrados comparten el tope de cambios con las ediciones', async () => {
    const { cuerpo: alta } = await crear(ana);
    await crear({ nombre: 'Bruno Silva', email: 'bruno@ejemplo.com' });
    const anterior = process.env.LIMITE_CAMBIOS_POR_MINUTO;
    process.env.LIMITE_CAMBIOS_POR_MINUTO = '1';
    try {
      // A lo sumo una de las tres pasa (aunque justo se reinicie la ventana).
      await editar(alta.persona.id, { ...ana, version: 1 });
      await eliminar(alta.persona.id);
      const rechazada = await eliminar(alta.persona.id);
      assert.equal(rechazada.status, 429);
      assert.deepEqual(rechazada.cuerpo, {
        errores: { general: 'Demasiados cambios seguidos. Esperá un minuto y probá de nuevo.' },
      });
    } finally {
      process.env.LIMITE_CAMBIOS_POR_MINUTO = anterior;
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

  test('con "excluir" no cuenta al propio contacto, pero sí a los demás', async () => {
    const { cuerpo: alta } = await crear(ana);
    await crear({ nombre: 'Bruno Silva', email: 'bruno@ejemplo.com', telefono: '099111222' });
    const id = String(alta.persona.id);
    assert.deepEqual((await disponibilidad({ email: 'ANA@ejemplo.com', telefono: '097680102', excluir: id })).cuerpo.duplicados, {});
    assert.deepEqual((await disponibilidad({ email: 'bruno@ejemplo.com', telefono: '099111222', excluir: id })).cuerpo.duplicados, {
      email: 'Ese email ya está registrado.',
      telefono: 'Ese teléfono ya está registrado.',
    });
  });

  test('un "excluir" inválido se ignora', async () => {
    const { cuerpo: alta } = await crear(ana);
    for (const excluir of ['abc', '0', '-1', String(alta.persona.id) + '.0', ' ' + alta.persona.id]) {
      const { status, cuerpo } = await disponibilidad({ email: 'ana@ejemplo.com', excluir });
      assert.equal(status, 200);
      assert.deepEqual(cuerpo.duplicados, { email: 'Ese email ya está registrado.' }, excluir);
    }
  });

  test('sin parámetros responde vacío', async () => {
    const { status, cuerpo } = await disponibilidad({});
    assert.equal(status, 200);
    assert.deepEqual(cuerpo.duplicados, {});
  });
});

describe('sincronización en tiempo real (SSE)', () => {
  // Abre la conexión SSE y junta lo que llegue: en "recibidos" las personas de
  // los eventos "persona-creada", y en "mensajes" todos, con su tipo e id.
  async function escuchar(cliente, { cabeceras = {}, consulta = '' } = {}) {
    const control = new AbortController();
    const parametros = new URLSearchParams(consulta);
    if (cliente) parametros.set('cliente', cliente);
    const res = await fetch(entorno.url() + '/api/personas/eventos?' + parametros, {
      signal: control.signal,
      headers: cabeceras,
    });
    const recibidos = [];
    const mensajes = [];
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
            const lineas = bloque.split('\n');
            const campo = (nombre) => {
              const linea = lineas.find((l) => l.startsWith(nombre + ': '));
              return linea ? linea.slice(nombre.length + 2) : null;
            };
            const data = campo('data');
            if (campo('event') === 'persona-creada' && data) recibidos.push(JSON.parse(data));
            if (campo('event')) mensajes.push({ tipo: campo('event'), id: campo('id'), datos: data && JSON.parse(data) });
          }
        }
      } catch (err) {
        /* conexión cerrada por la prueba */
      }
    })();
    return { res, recibidos, mensajes, cerrar: () => control.abort() };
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

  const canal = require('../../src/eventos');
  const RE_ID_EVENTO = /^[a-z0-9]{8}-\d+$/;
  const idDe = (secuencia) => canal.instancia + '-' + secuencia;
  const secuenciaDe = (id) => Number(id.split('-')[1]);

  // Manda un cambio con X-Cliente-Id, como lo hace el navegador.
  const comoCliente = (cliente) => ({ 'X-Cliente-Id': cliente });
  async function crearComo(cliente, datos) {
    const res = await fetch(entorno.url() + '/api/personas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...comoCliente(cliente) },
      body: JSON.stringify(datos),
    });
    return (await res.json()).persona;
  }

  test('al conectarse, el servidor marca desde qué evento arranca (instancia-secuencia)', async () => {
    await crear(ana);
    const conexion = await escuchar('pestana-nueva-1');
    await esperar(200);
    assert.deepEqual(conexion.mensajes[0], { tipo: 'conectado', id: idDe(canal.secuenciaActual()), datos: {} });
    assert.match(conexion.mensajes[0].id, RE_ID_EVENTO);
    conexion.cerrar();
  });

  test('cada aviso lleva la instancia y una secuencia que sube de a uno', async () => {
    const conexion = await escuchar();
    await esperar(100);
    const inicial = secuenciaDe(conexion.mensajes[0].id);
    const { cuerpo } = await crear(ana);
    await editar(cuerpo.persona.id, { ...ana, nombre: 'Ana Editada', version: 1 });
    await eliminar(cuerpo.persona.id);
    await esperar(200);
    assert.deepEqual(
      conexion.mensajes.slice(1).map((m) => [m.tipo, m.id]),
      [
        ['persona-creada', idDe(inicial + 1)],
        ['persona-actualizada', idDe(inicial + 2)],
        ['persona-eliminada', idDe(inicial + 3)],
      ]
    );
    conexion.cerrar();
  });

  test('avisa a los demás de una edición (con la persona) y de un borrado (con el id), pero no a quien lo hizo', async () => {
    const { cuerpo: alta } = await crear(ana);
    const propia = await escuchar('pestana-edita-1');
    const otra = await escuchar('pestana-mira-22');
    await esperar(100);

    const editada = await editar(alta.persona.id, { ...ana, nombre: 'Ana Editada', version: 1 }, comoCliente('pestana-edita-1'));
    assert.equal(editada.status, 200);
    const borrado = await eliminar(alta.persona.id, { cabeceras: comoCliente('pestana-edita-1') });
    assert.equal(borrado.status, 204);
    await esperar(200);

    const sinConectado = (c) => c.mensajes.filter((m) => m.tipo !== 'conectado');
    assert.deepEqual(sinConectado(propia), []);
    assert.deepEqual(
      sinConectado(otra).map((m) => [m.tipo, m.datos]),
      [
        ['persona-actualizada', editada.cuerpo.persona],
        ['persona-eliminada', { id: alta.persona.id }],
      ]
    );
    propia.cerrar();
    otra.cerrar();
  });

  test('una edición o un borrado rechazados no generan aviso', async () => {
    const { cuerpo: alta } = await crear(ana);
    const conexion = await escuchar();
    await esperar(100);
    await editar(alta.persona.id, { ...ana, nombre: '', version: 1 }); // 422
    await editar(alta.persona.id, { ...ana, version: 7 }); // 409
    await eliminar(alta.persona.id, { consulta: 'version=7' }); // 409
    await eliminar('999'); // 404
    await esperar(200);
    assert.deepEqual(conexion.mensajes.map((m) => m.tipo), ['conectado']);
    conexion.cerrar();
  });

  test('al reconectar con Last-Event-ID reenvía en orden altas, ediciones y borrados, salvo los propios', async () => {
    const { cuerpo: primero } = await crear(ana);
    const desde = idDe(canal.secuenciaActual());
    // "Desconectado": pasan cosas sin que la pestaña escuche, algunas hechas por ella.
    const { cuerpo: b } = await crear({ nombre: 'Bruno Silva', email: 'bruno@ejemplo.com' });
    const { cuerpo: editada } = await editar(primero.persona.id, { ...ana, nombre: 'Ana Editada', version: 1 });
    await crearComo('pestana-vuelve-1', { nombre: 'Propia Alta', email: 'propia@ejemplo.com' });
    await eliminar(b.persona.id);

    const conexion = await escuchar('pestana-vuelve-1', { cabeceras: { 'Last-Event-ID': desde } });
    await esperar(200);
    assert.deepEqual(
      conexion.mensajes.map((m) => [m.tipo, m.datos]),
      [
        ['persona-creada', b.persona],
        ['persona-actualizada', editada.persona],
        ['persona-eliminada', { id: b.persona.id }],
      ]
    );
    // Los ids siguen la secuencia: la propia (que no se reenvía) deja su hueco.
    assert.deepEqual(conexion.mensajes.map((m) => secuenciaDe(m.id) - secuenciaDe(desde)), [1, 2, 4]);

    // Y sigue recibiendo lo nuevo.
    const { cuerpo: d } = await crear({ nombre: 'Diego Paz', email: 'diego@ejemplo.com' });
    await esperar(200);
    assert.deepEqual(conexion.mensajes.at(-1), { tipo: 'persona-creada', id: idDe(canal.secuenciaActual()), datos: d.persona });
    conexion.cerrar();
  });

  test('también recupera con ?ultimo= (conexión nueva tras un rechazo)', async () => {
    await crear(ana);
    const desde = idDe(canal.secuenciaActual());
    const { cuerpo: b } = await crear({ nombre: 'Bruno Silva', email: 'bruno@ejemplo.com' });
    const conexion = await escuchar(null, { consulta: 'ultimo=' + desde });
    await esperar(200);
    assert.deepEqual(conexion.recibidos, [b.persona]);
    conexion.cerrar();
  });

  test('si ya tiene todo, al reconectar no recibe nada', async () => {
    await crear(ana);
    const conexion = await escuchar(null, { cabeceras: { 'Last-Event-ID': idDe(canal.secuenciaActual()) } });
    await esperar(200);
    assert.deepEqual(conexion.mensajes, []);
    conexion.cerrar();
  });

  test('si el servidor se reinició (otra instancia), pide resincronizar', async () => {
    await crear(ana);
    const otraInstancia = (canal.instancia === 'zzzzzzzz' ? 'yyyyyyyy' : 'zzzzzzzz') + '-1';
    const conexion = await escuchar(null, { cabeceras: { 'Last-Event-ID': otraInstancia } });
    await esperar(200);
    assert.deepEqual(conexion.mensajes, [{ tipo: 'resincronizar', id: idDe(canal.secuenciaActual()), datos: {} }]);
    conexion.cerrar();
  });

  test('una secuencia mayor que la actual pide resincronizar', async () => {
    const conexion = await escuchar(null, { cabeceras: { 'Last-Event-ID': idDe(canal.secuenciaActual() + 5) } });
    await esperar(200);
    assert.deepEqual(conexion.mensajes.map((m) => m.tipo), ['resincronizar']);
    conexion.cerrar();
  });

  test('si se perdieron eventos que ya salieron del búfer, pide resincronizar en vez de mandar una parte', async () => {
    const desde = canal.secuenciaActual();
    // Se publican directo en el canal: alcanza con llenar el búfer.
    for (let i = 0; i <= canal.TAMANO_BUFER; i++) canal.publicar('persona-eliminada', { id: 100000 + i }, null);

    const perdido = await escuchar(null, { cabeceras: { 'Last-Event-ID': idDe(desde) } });
    // Justo en el borde del búfer todavía se puede reconstruir.
    const enElBorde = await escuchar(null, { cabeceras: { 'Last-Event-ID': idDe(desde + 1) } });
    await esperar(300);
    assert.deepEqual(perdido.mensajes, [{ tipo: 'resincronizar', id: idDe(canal.secuenciaActual()), datos: {} }]);
    assert.equal(enElBorde.mensajes.length, canal.TAMANO_BUFER);
    assert.equal(enElBorde.mensajes[0].id, idDe(desde + 2));
    perdido.cerrar();
    enElBorde.cerrar();
  });

  test('un Last-Event-ID mal formado se toma como conexión nueva', async () => {
    await crear(ana);
    const sec = canal.secuenciaActual();
    for (const valor of ['abc', '-1', '42', '1e9', canal.instancia, canal.instancia + '-', 'ABCDEFGH-1', canal.instancia + '-1.5', 'a'.repeat(17) + '-1', canal.instancia + '-99999999999', canal.instancia + ' -1']) {
      const conexion = await escuchar(null, { cabeceras: { 'Last-Event-ID': valor } });
      await esperar(100);
      assert.deepEqual(conexion.mensajes, [{ tipo: 'conectado', id: idDe(sec), datos: {} }], valor);
      conexion.cerrar();
    }
  });

  test('limita las conexiones simultáneas por IP y libera el lugar al cerrar', async () => {
    const anterior = process.env.MAX_CONEXIONES_SSE_POR_IP;
    await esperar(200); // que se terminen de cerrar las conexiones de pruebas anteriores
    process.env.MAX_CONEXIONES_SSE_POR_IP = '2';
    const abiertas = [];
    try {
      abiertas.push(await escuchar('tope-ip-uno'), await escuchar('tope-ip-dos'));
      assert.ok(abiertas.every((c) => c.res.status === 200));

      const rechazada = await fetch(entorno.url() + '/api/personas/eventos');
      assert.equal(rechazada.status, 429);
      assert.deepEqual(Object.keys((await rechazada.json()).errores), ['general']);

      abiertas.shift().cerrar();
      await esperar(200);
      abiertas.push(await escuchar('tope-ip-tres'));
      assert.equal(abiertas.at(-1).res.status, 200);
    } finally {
      for (const c of abiertas) c.cerrar();
      process.env.MAX_CONEXIONES_SSE_POR_IP = anterior;
      await esperar(200);
    }
  });

  test('un X-Cliente-Id con formato inválido se ignora (el alta queda sin origen)', async () => {
    // Se escucha el canal interno de eventos para ver con qué origen se avisó.
    const origenes = [];
    const dejarDeEscuchar = canal.suscribir(({ origen }) => origenes.push(origen));
    try {
      for (const [i, id] of ['corto', 'con espacio 123', 'x'.repeat(65), 'pestana-valida-1'].entries()) {
        const res = await fetch(entorno.url() + '/api/personas', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Cliente-Id': id },
          body: JSON.stringify({ nombre: 'Ana Pérez', email: 'origen' + i + '@ejemplo.com' }),
        });
        assert.equal(res.status, 201, id);
      }
    } finally {
      dejarDeEscuchar();
    }
    assert.deepEqual(origenes, [null, null, null, 'pestana-valida-1']);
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

describe('filtro por fecha de registro', () => {
  // Inserta directo en la base con una fecha fija (en UTC), para no depender
  // de la hora en que se corre la prueba.
  async function insertarEn(nombre, email, creadoEnUtc) {
    await entorno.pool().execute('INSERT INTO personas (nombre, email, creado_en) VALUES (?, ?, ?)', [nombre, email, creadoEnUtc]);
  }

  beforeEach(async () => {
    await insertarEn('Primero Noviembre', 'nov@ejemplo.com', '2026-11-30 12:00:00');
    // 3 de diciembre a las 23:30 en Uruguay = 4 de diciembre 02:30 UTC.
    await insertarEn('Noche Uruguaya', 'noche@ejemplo.com', '2026-12-04 02:30:00');
    await insertarEn('Mediodia Cuatro', 'cuatro@ejemplo.com', '2026-12-04 15:00:00');
    await insertarEn('Diciembre Cinco', 'cinco@ejemplo.com', '2026-12-05 10:00:00');
  });

  // Días de Uruguay (UTC-3) como los arma el navegador: inicio del día en UTC.
  const dia = (d) => '2026-12-' + String(d).padStart(2, '0') + 'T03:00:00.000Z';

  test('filtra un día completo en hora de Uruguay, no en UTC', async () => {
    // El 3 de diciembre uruguayo va de 3/12 03:00 UTC a 4/12 03:00 UTC.
    const { status, cuerpo } = await listar({ desde: dia(3), hasta: dia(4) });
    assert.equal(status, 200);
    assert.deepEqual(cuerpo.items.map((p) => p.nombre), ['Noche Uruguaya']);
  });

  test('"desde" se incluye y "hasta" no', async () => {
    const { cuerpo } = await listar({ desde: '2026-12-04T15:00:00.000Z', hasta: '2026-12-05T10:00:00.000Z' });
    assert.deepEqual(cuerpo.items.map((p) => p.nombre), ['Mediodia Cuatro']);
  });

  test('cada extremo funciona solo', async () => {
    assert.equal((await listar({ desde: dia(4) })).cuerpo.total, 2);
    assert.equal((await listar({ hasta: dia(1) })).cuerpo.total, 1);
  });

  test('se combina con la búsqueda por texto y con el paginado', async () => {
    assert.equal((await listar({ q: 'diciembre', desde: dia(1) })).cuerpo.total, 1);
    assert.equal((await listar({ q: 'noviembre', desde: dia(1) })).cuerpo.total, 0);

    for (let i = 0; i < 9; i++) await insertarEn('Lote', 'lote' + i + '@ejemplo.com', '2026-12-10 12:00:00');
    const segunda = await listar({ desde: dia(10), page: 2 });
    assert.equal(segunda.cuerpo.total, 9);
    assert.equal(segunda.cuerpo.paginas, 2);
    assert.equal(segunda.cuerpo.items.length, 1);
  });

  test('rechaza fechas inválidas o al revés con 422, sin consultar la base', async () => {
    for (const parametros of [
      { desde: '2026-12-04' },
      { hasta: '2026-02-30T03:00:00.000Z' },
      { desde: "2026-12-04T03:00:00Z' OR 1=1 --" },
      { desde: dia(5), hasta: dia(4) },
    ]) {
      const { status, cuerpo } = await listar(parametros);
      assert.equal(status, 422, JSON.stringify(parametros));
      assert.ok(cuerpo.errores.fechas);
    }
  });

  test('una tabla de la versión anterior recibe el índice de la fecha al arrancar', async () => {
    const { prepararTabla } = require('../../src/config/db');
    const indices = async () =>
      (await entorno.pool().query("SHOW INDEX FROM personas WHERE Key_name = 'idx_personas_creado_en'"))[0].length;

    await entorno.pool().query('ALTER TABLE personas DROP INDEX idx_personas_creado_en'); // como estaba en v1
    assert.equal(await indices(), 0);
    await prepararTabla();
    assert.equal(await indices(), 1);
    await prepararTabla(); // correrlo de nuevo no rompe nada
    assert.equal(await indices(), 1);
  });

  test('una tabla sin la columna version la recibe al arrancar, sin tocar los datos', async () => {
    const { prepararTabla } = require('../../src/config/db');
    const columnas = async () =>
      (await entorno.pool().query("SHOW COLUMNS FROM personas LIKE 'version'"))[0].length;

    await entorno.pool().query('ALTER TABLE personas DROP COLUMN version'); // como estaba en v2
    assert.equal(await columnas(), 0);
    await prepararTabla();
    assert.equal(await columnas(), 1);
    await prepararTabla(); // correrlo de nuevo no rompe nada
    assert.equal(await columnas(), 1);

    // Las filas que ya estaban siguen ahí, en la versión 1, y se pueden editar.
    const { cuerpo } = await listar();
    assert.equal(cuerpo.total, 4);
    assert.ok(cuerpo.items.every((p) => p.version === 1));
    assert.equal(cuerpo.items.find((p) => p.nombre === 'Noche Uruguaya').creadoEn, '2026-12-04T02:30:00Z');
    const { status } = await editar(cuerpo.items[0].id, { nombre: 'Editado', email: cuerpo.items[0].email, version: 1 });
    assert.equal(status, 200);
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

  test('ruta /api desconocida devuelve 404 en JSON con el formato de errores de siempre', async () => {
    const res = await fetch(entorno.url() + '/api/no-existe');
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { errores: { general: 'No encontrado.' } });
  });

  test('el listado tiene tope de consultas por minuto (429 con el formato de errores)', async () => {
    const anterior = process.env.LIMITE_LISTADO_POR_MINUTO;
    process.env.LIMITE_LISTADO_POR_MINUTO = '1';
    try {
      // Con tope 1, a lo sumo una de tres pasa (aunque justo se reinicie la ventana).
      const respuestas = [await listar(), await listar(), await listar()];
      const rechazada = respuestas.at(-1);
      assert.equal(rechazada.status, 429);
      assert.deepEqual(rechazada.cuerpo, { errores: { general: 'Demasiadas consultas seguidas. Esperá un minuto.' } });
    } finally {
      process.env.LIMITE_LISTADO_POR_MINUTO = anterior;
    }
    assert.equal((await listar()).status, 200);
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

  test("la CSP solo permite estilos y fuentes propios (sin 'unsafe-inline' ni https:)", async () => {
    const res = await fetch(entorno.url() + '/');
    const directivas = Object.fromEntries(
      res.headers.get('content-security-policy').split(';').map((d) => {
        const [nombre, ...valores] = d.trim().split(/\s+/);
        return [nombre, valores.join(' ')];
      })
    );
    assert.equal(directivas['style-src'], "'self'");
    assert.equal(directivas['font-src'], "'self' data:");
  });
});
