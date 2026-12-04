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
  for (const nombre of ['', '   ', '\t', undefined, null]) {
    assert.equal(validarNombre(nombre).error, 'El nombre es obligatorio.');
  }
});

test('nombre: rechaza números, símbolos y etiquetas HTML', () => {
  for (const nombre of ['Ana2', 'Ana-María', 'Ana_', 'O\'Neil', '<script>', 'Ana@']) {
    assert.ok(!esValido(validarNombre(nombre)), nombre);
  }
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
