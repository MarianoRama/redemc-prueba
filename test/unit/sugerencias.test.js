'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { distancia, sugerirEmail } = require('../../public/js/sugerencias');

test('distancia: casos básicos', () => {
  assert.equal(distancia('', ''), 0);
  assert.equal(distancia('gmail', 'gmail'), 0);
  assert.equal(distancia('', 'abc'), 3);
  assert.equal(distancia('gmal', 'gmail'), 1); // falta una letra
  assert.equal(distancia('gmaill', 'gmail'), 1); // sobra una letra
  assert.equal(distancia('gnail', 'gmail'), 1); // letra cambiada
});

test('distancia: intercambiar dos letras vecinas cuesta 1 (Damerau), no 2', () => {
  assert.equal(distancia('gmial', 'gmail'), 1);
  assert.equal(distancia('hotmial', 'hotmail'), 1);
  assert.equal(distancia('ab', 'ba'), 1);
});

test('distancia: es simétrica', () => {
  assert.equal(distancia('outlok', 'outlook'), distancia('outlook', 'outlok'));
});

test('sugiere el dominio correcto ante errores típicos', () => {
  const casos = {
    'ana@gmial.com': 'ana@gmail.com',
    'ana@gamil.com': 'ana@gmail.com',
    'ana@gmail.con': 'ana@gmail.com',
    'ana@gmail.co': 'ana@gmail.com',
    'ana@hotmial.com': 'ana@hotmail.com',
    'ana@hotmal.com': 'ana@hotmail.com',
    'ana@outlok.com': 'ana@outlook.com',
    'ana@yaho.com': 'ana@yahoo.com',
    'ana@adinet.con.uy': 'ana@adinet.com.uy',
    'Ana.Perez@GMIAL.COM': 'Ana.Perez@gmail.com',
  };
  for (const [escrito, esperado] of Object.entries(casos)) {
    assert.equal(sugerirEmail(escrito), esperado, escrito);
  }
});

test('no sugiere nada si el dominio ya es correcto', () => {
  for (const email of ['ana@gmail.com', 'ana@HOTMAIL.com', 'ana@adinet.com.uy', 'ana@mail.com']) {
    assert.equal(sugerirEmail(email), null, email);
  }
});

test('no sugiere nada para dominios propios que no se parecen', () => {
  for (const email of ['ana@empresa.com', 'ana@ort.edu.uy', 'ana@redemc.net', 'ana@gub.uy']) {
    assert.equal(sugerirEmail(email), null, email);
  }
});

test('no se rompe con entradas incompletas o raras', () => {
  for (const email of ['', 'ana', 'ana@', '@gmail.com', null, undefined, 42]) {
    assert.equal(sugerirEmail(email), null, String(email));
  }
});
