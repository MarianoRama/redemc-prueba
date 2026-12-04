'use strict';

// Utilidades de las pruebas e2e.

// Texto aleatorio solo con letras (el nombre no acepta números), para que cada
// prueba use datos propios y no choque con otras.
function marca() {
  const letras = 'abcdefghijklmnopqrstuvwxyz';
  let texto = '';
  for (let i = 0; i < 10; i++) texto += letras[Math.floor(Math.random() * letras.length)];
  return texto;
}

// Celular uruguayo aleatorio válido (09 + 7 dígitos).
function celular() {
  return '09' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
}

// Alta directa por la API (para preparar datos sin pasar por el formulario).
async function crearPorApi(request, datos) {
  const res = await request.post('/api/personas', { data: datos });
  if (res.status() !== 201) throw new Error('No se pudo crear: ' + (await res.text()));
  return (await res.json()).persona;
}

module.exports = { marca, celular, crearPorApi };
