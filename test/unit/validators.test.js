'use strict';

// Pruebas de las reglas del enunciado. Se corren con: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { validarNombre, validarEmail, validarTelefono, validarPersona } = require('../../public/js/validators');

const esValido = (r) => r.error === null;

test('nombre: acepta letras, espacios, tildes y ñ', () => {
  for (const nombre of ['Ana', 'María Núñez', 'José Peña', 'Ñandú Güemes', 'ana lucía']) {
    assert.ok(esValido(validarNombre(nombre)), nombre);
  }
});

test('nombre: es obligatorio y solo espacios cuenta como vacío', () => {
  for (const nombre of ['', '   ', undefined, null]) {
    assert.equal(validarNombre(nombre).error, 'El nombre es obligatorio.');
  }
});

test('nombre: solo acepta el espacio común, no tabulaciones ni saltos de línea', () => {
  for (const nombre of ['Ana\tPérez', 'Ana\nPérez', 'Ana\r\nPérez', '\tAna', 'Ana\n', '\t', 'Ana Pérez']) {
    assert.equal(validarNombre(nombre).error, 'El nombre solo puede contener letras y espacios.', JSON.stringify(nombre));
  }
});

test('nombre: rechaza números, símbolos y etiquetas HTML', () => {
  for (const nombre of ['Ana2', 'Ana-María', 'Ana_', 'O\'Neil', '<script>', 'Ana@']) {
    assert.ok(!esValido(validarNombre(nombre)), nombre);
  }
});

test('nombre: acepta tildes que llegan separadas de la letra (copiadas de una Mac o un PDF)', () => {
  const r = validarNombre('José Pérez Muñoz');
  assert.equal(r.error, null);
  assert.equal(r.valor, 'José Pérez Muñoz'.normalize('NFC'));
});

test('nombre: junta espacios repetidos y recorta los bordes', () => {
  assert.equal(validarNombre('  María   Núñez  ').valor, 'María Núñez');
});

test('nombre: no puede superar los 100 caracteres', () => {
  assert.ok(esValido(validarNombre('a'.repeat(100))));
  assert.ok(!esValido(validarNombre('a'.repeat(101))));
});

test('email: acepta formatos válidos', () => {
  for (const email of ['ana@dominio.com', 'ana.perez@sub.dominio.com.uy', 'ana+test@x.io', 'A_B-c@ejemplo.org']) {
    assert.ok(esValido(validarEmail(email)), email);
  }
});

test('email: acepta símbolos permitidos por el estándar en la parte local', () => {
  for (const email of [
    "o'brien@ejemplo.com",
    '_ana@ejemplo.com',
    'ana__perez@ejemplo.com',
    'ana+-ventas@ejemplo.com',
    'ana-@ejemplo.com',
    'a!b#c$d%e&f*g=h?i^j`k{l|m}n~o/p@ejemplo.com',
    '1234@ejemplo.com',
    'ana@123.ejemplo.com',
    'ana@ejemplo.museum',
    'ana@xn--80ak6aa92e.xn--p1ai', // dominio internacional codificado
  ]) {
    assert.ok(esValido(validarEmail(email)), email);
  }
});

test('email: respeta los límites de largo del estándar', () => {
  const dominio = '@ejemplo.com';
  assert.ok(esValido(validarEmail('a'.repeat(64) + dominio)), 'parte local de 64');
  assert.ok(!esValido(validarEmail('a'.repeat(65) + dominio)), 'parte local de 65');

  assert.ok(esValido(validarEmail('ana@' + 'b'.repeat(63) + '.com')), 'etiqueta de 63');
  assert.ok(!esValido(validarEmail('ana@' + 'b'.repeat(64) + '.com')), 'etiqueta de 64');

  // 254 en total: 64 + @ + 3 etiquetas de 61 con su punto + "com" = 254.
  const largo = 'a'.repeat(64) + '@' + ('c'.repeat(61) + '.').repeat(3) + 'com';
  assert.equal(largo.length, 254);
  assert.ok(esValido(validarEmail(largo)), 'total de 254');
  assert.ok(!esValido(validarEmail(largo.replace('@', '@d'))), 'total de 255');
});

test('email: una cadena muy larga se rechaza rápido (sin backtracking excesivo)', () => {
  const inicio = Date.now();
  validarEmail('a'.repeat(5000) + '@' + 'b.'.repeat(2000));
  validarEmail('a.'.repeat(3000) + '@x');
  assert.ok(Date.now() - inicio < 200);
});

test('email: es obligatorio', () => {
  assert.equal(validarEmail('').error, 'El email es obligatorio.');
  assert.equal(validarEmail('   ').error, 'El email es obligatorio.');
});

test('email: rechaza formatos inválidos', () => {
  const invalidos = [
    'ana', // sin arroba
    'ana@', // sin dominio
    '@dominio.com', // sin usuario
    'ana@dominio', // sin terminación
    'ana@dominio.c', // terminación de una letra
    'ana@@dominio.com', // dos arrobas
    'ana perez@dominio.com', // con espacio
    '.ana@dominio.com', // punto al inicio
    'ana.@dominio.com', // punto al final del usuario
    'ana..perez@dominio.com', // puntos seguidos
    'ana@-dominio.com', // dominio que empieza con guion
    'ana@dominio-.com', // etiqueta que termina con guion
    'ana@dominio..com', // etiqueta vacía
    'ana@dominio.com.', // punto final
    'ana@dominio.c0m', // terminación con números
    'ana@[192.168.0.1]', // IP entre corchetes: válido en el estándar, pero no se acepta
    '"ana perez"@dominio.com', // parte local entre comillas: tampoco
    'ana(comentario)@dominio.com', // paréntesis
    'aña@dominio.com', // letras fuera de ASCII en la parte local
    'ana@dominio.com\nx', // salto de línea en el medio
  ];
  for (const email of invalidos) {
    assert.ok(!esValido(validarEmail(email)), email);
  }
});

test('teléfono: es opcional (vacío es válido y se guarda como null)', () => {
  for (const telefono of ['', undefined, null]) {
    const r = validarTelefono(telefono);
    assert.ok(esValido(r));
    assert.equal(r.valor, null);
  }
});

test('teléfono: un valor que no es texto es un error, no un teléfono vacío', () => {
  for (const telefono of [97680102, 0, true, false, {}, [], ['097680102'], NaN]) {
    const r = validarTelefono(telefono);
    assert.ok(!esValido(r), String(telefono));
    assert.match(r.error, /9 dígitos/);
  }
});

test('teléfono: acepta celulares uruguayos de 9 dígitos que empiezan con 09', () => {
  for (const telefono of ['097680102', '091234567', '099999999']) {
    assert.ok(esValido(validarTelefono(telefono)), telefono);
  }
});

test('teléfono: rechaza otros formatos', () => {
  const invalidos = [
    '+59897680102', // con código de país
    '59897680102', // código de país sin +
    '97680102', // 8 dígitos, sin el 0
    '0976801023', // 10 dígitos
    '09768010', // 8 dígitos
    '097 680 102', // con espacios
    '097-680-102', // con guiones
    '087680102', // no empieza con 09
    '09768010a', // con una letra
    ' 097680102', // espacio al inicio: no se recorta, se informa
    '097680102 ', // espacio al final
    '   ', // solo espacios
  ];
  for (const telefono of invalidos) {
    assert.ok(!esValido(validarTelefono(telefono)), telefono);
  }
});

test('persona: devuelve un error por cada campo inválido, no solo el primero', () => {
  const { errores } = validarPersona({ nombre: '', email: 'mal', telefono: '123' });
  assert.deepEqual(Object.keys(errores).sort(), ['email', 'nombre', 'telefono']);
});

test('persona: datos válidos no tienen errores y quedan limpios', () => {
  const { valores, errores } = validarPersona({ nombre: ' Ana  Pérez ', email: ' ana@x.com ', telefono: '' });
  assert.deepEqual(errores, {});
  assert.deepEqual(valores, { nombre: 'Ana Pérez', email: 'ana@x.com', telefono: null });
});

test('persona: tolera cuerpos raros sin romperse', () => {
  for (const cuerpo of [undefined, null, 'texto', 42, [], { nombre: 123, email: {} }]) {
    const { errores } = validarPersona(cuerpo);
    assert.ok(errores.nombre && errores.email);
  }
});

// --- Rango de fechas del filtro del listado ---------------------------------
const { validarRangoFechas } = require('../../public/js/validators');

test('fechas: los dos extremos son opcionales', () => {
  assert.deepEqual(validarRangoFechas({}), { desde: null, hasta: null, error: null });
  assert.equal(validarRangoFechas({ desde: '', hasta: '' }).error, null);
  assert.equal(validarRangoFechas(undefined).error, null);
  const soloDesde = validarRangoFechas({ desde: '2026-12-04T03:00:00.000Z' });
  assert.equal(soloDesde.error, null);
  assert.equal(soloDesde.desde.toISOString(), '2026-12-04T03:00:00.000Z');
  assert.equal(soloDesde.hasta, null);
});

test('fechas: acepta instantes ISO en UTC, con o sin milisegundos', () => {
  const r = validarRangoFechas({ desde: '2026-12-01T03:00:00Z', hasta: '2026-12-05T03:00:00.000Z' });
  assert.equal(r.error, null);
  assert.ok(r.desde < r.hasta);
});

test('fechas: rechaza formatos y días que no existen', () => {
  for (const malo of ['2026-12-04', '04/12/2026', '2026-02-30T00:00:00.000Z', '2026-13-01T00:00:00Z',
    '2026-12-04T03:00:00', '0999-01-01T00:00:00Z', '+275760-01-01T00:00:00.000Z', 'hoy', 42, ['x']]) {
    assert.equal(validarRangoFechas({ desde: malo }).error, 'Alguna de las fechas no es válida.', String(malo));
  }
});

test('fechas: "desde" tiene que ser anterior a "hasta"', () => {
  const error = 'La fecha "Desde" no puede ser posterior a "Hasta".';
  assert.equal(validarRangoFechas({ desde: '2026-12-05T03:00:00Z', hasta: '2026-12-04T03:00:00Z' }).error, error);
  assert.equal(validarRangoFechas({ desde: '2026-12-04T03:00:00Z', hasta: '2026-12-04T03:00:00Z' }).error, error);
});
