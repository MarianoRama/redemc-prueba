'use strict';

// Flujos principales de la aplicación, en cada navegador y tamaño de pantalla
// definidos en playwright.config.js.
const { test, expect } = require('@playwright/test');
const { marca, celular, crearPorApi } = require('./ayuda');

test.describe('formulario', () => {
  test('alta correcta: limpia el formulario y el registro aparece primero sin recargar', async ({ page }) => {
    const nombre = 'Ana ' + marca();
    const email = marca() + '@ejemplo.com';
    const telefono = celular();

    await page.goto('/');
    // Marca en la ventana: si la página se recargara, desaparecería.
    await page.evaluate(() => (window.sinRecargar = true));

    await page.getByLabel('Nombre').fill(nombre);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Teléfono').fill(telefono);
    await page.getByRole('button', { name: 'Guardar contacto' }).click();

    await expect(page.getByRole('status').filter({ hasText: 'Contacto guardado' })).toBeVisible();
    await expect(page.locator('.item').first().locator('.item__nombre')).toHaveText(nombre);
    await expect(page.locator('.item').first()).toContainText(email);
    await expect(page.locator('.item').first()).toContainText(telefono);
    await expect(page.getByLabel('Nombre')).toHaveValue('');
    expect(await page.evaluate(() => window.sinRecargar)).toBe(true);
  });

  test('errores por campo sin perder lo cargado', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Nombre').fill('Ana Pérez');
    await page.getByLabel('Email').fill('ana@');
    await page.getByLabel('Teléfono').fill('+59897680102');
    await page.getByRole('button', { name: 'Guardar contacto' }).click();

    await expect(page.locator('#error-email')).toHaveText(/email válido/);
    await expect(page.locator('#error-telefono')).toHaveText(/9 dígitos/);
    await expect(page.getByLabel('Nombre')).toHaveValue('Ana Pérez');
    await expect(page.getByLabel('Teléfono')).toHaveValue('+59897680102');
  });

  test('un nombre de solo espacios cuenta como vacío', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Nombre').fill('    ');
    await page.getByLabel('Email').fill(marca() + '@ejemplo.com');
    await page.getByRole('button', { name: 'Guardar contacto' }).click();
    await expect(page.locator('#error-nombre')).toHaveText('El nombre es obligatorio.');
  });

  test('un número pegado de más no se recorta a uno válido', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Teléfono').fill('0976801023'); // 10 dígitos
    await expect(page.getByLabel('Teléfono')).toHaveValue('0976801023');
    await page.getByLabel('Teléfono').blur();
    await expect(page.locator('#error-telefono')).toHaveText(/9 dígitos/);
  });
});

test.describe('duplicados y sugerencias', () => {
  test('avisa el email y el teléfono repetidos mientras se escribe, sin guardar', async ({ page, request }) => {
    const existente = await crearPorApi(request, {
      nombre: 'Existente ' + marca(),
      email: marca() + '@ejemplo.com',
      telefono: celular(),
    });

    await page.goto('/');
    await page.getByLabel('Email').fill(existente.email.toUpperCase());
    await expect(page.locator('#error-email')).toHaveText('Ese email ya está registrado.');
    await page.getByLabel('Teléfono').fill(existente.telefono);
    await expect(page.locator('#error-telefono')).toHaveText('Ese teléfono ya está registrado.');
  });

  test('el servidor también frena el duplicado al guardar', async ({ page, request }) => {
    const existente = await crearPorApi(request, { nombre: 'Existente ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    await page.getByLabel('Nombre').fill('Otra Persona');
    await page.getByLabel('Email').fill(existente.email);
    await page.getByRole('button', { name: 'Guardar contacto' }).click();
    await expect(page.locator('#error-email')).toHaveText('Ese email ya está registrado.');
    await expect(page.getByLabel('Nombre')).toHaveValue('Otra Persona');
  });

  test('sugiere el dominio correcto y se puede aceptar', async ({ page }) => {
    const usuario = marca();
    await page.goto('/');
    await page.getByLabel('Email').fill(usuario + '@gmial.com');
    await expect(page.locator('#sugerencia-email')).toContainText(usuario + '@gmail.com');
    await page.getByRole('button', { name: 'Usar' }).click();
    await expect(page.getByLabel('Email')).toHaveValue(usuario + '@gmail.com');
    await expect(page.locator('#sugerencia-email')).toBeHidden();
  });

  test('la sugerencia se puede ignorar', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Email').fill(marca() + '@hotmial.com');
    await expect(page.locator('#sugerencia-email')).toBeVisible();
    await page.getByRole('button', { name: 'Ignorar' }).click();
    await expect(page.locator('#sugerencia-email')).toBeHidden();
  });
});

test.describe('listado', () => {
  test('paginado dinámico de 8 por página, sin recargar', async ({ page, request }) => {
    const grupo = marca();
    for (let i = 0; i < 10; i++) {
      await crearPorApi(request, { nombre: 'Grupo ' + grupo, email: grupo + i + '@ejemplo.com' });
    }

    await page.goto('/');
    await page.evaluate(() => (window.sinRecargar = true));
    await page.getByLabel('Buscar en el listado').fill(grupo);
    await expect(page.locator('#paginado-info')).toHaveText('Página 1 de 2 · 1–8 de 10');
    await expect(page.locator('.item')).toHaveCount(8);

    await page.getByRole('button', { name: 'Siguiente' }).click();
    await expect(page.locator('#paginado-info')).toHaveText('Página 2 de 2 · 9–10 de 10');
    await expect(page.locator('.item')).toHaveCount(2);
    await expect(page.locator('.item').last()).toContainText(grupo + '0@ejemplo.com');
    expect(await page.evaluate(() => window.sinRecargar)).toBe(true);
  });

  test('se adapta a la pantalla sin scroll horizontal', async ({ page }) => {
    await page.goto('/');
    const desborde = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(desborde).toBeLessThanOrEqual(0);
    await expect(page.getByRole('button', { name: 'Guardar contacto' })).toBeVisible();
    await expect(page.locator('.item').first()).toBeVisible();
  });

  test('el maquetado no usa tablas', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('table')).toHaveCount(0);
  });
});

test.describe('tiempo real (SSE)', () => {
  test('lo que registra otro usuario aparece en la página 1 sin recargar', async ({ browser }) => {
    const otro = await browser.newContext();
    const mia = await browser.newContext();
    const paginaOtro = await otro.newPage();
    const paginaMia = await mia.newPage();
    await paginaMia.goto('/');
    await paginaOtro.goto('/');
    await expect(paginaMia.locator('.item').first()).toBeVisible();

    const nombre = 'Remoto ' + marca();
    await paginaOtro.getByLabel('Nombre').fill(nombre);
    await paginaOtro.getByLabel('Email').fill(marca() + '@ejemplo.com');
    await paginaOtro.getByRole('button', { name: 'Guardar contacto' }).click();

    await expect(paginaMia.locator('.item').first().locator('.item__nombre')).toHaveText(nombre);
    await otro.close();
    await mia.close();
  });

  test('si estoy en otra página, no mueve la lista y muestra un aviso', async ({ browser, request }) => {
    // Asegura al menos 2 páginas.
    const grupo = marca();
    for (let i = 0; i < 9; i++) await crearPorApi(request, { nombre: 'Relleno ' + grupo, email: grupo + i + '@ejemplo.com' });

    const contexto = await browser.newContext();
    const pagina = await contexto.newPage();
    await pagina.goto('/');
    await pagina.getByRole('button', { name: 'Siguiente' }).click();
    await expect(pagina.locator('#paginado-info')).toHaveText(/^Página 2 /);
    const primeroAntes = await pagina.locator('.item__nombre').first().textContent();

    await crearPorApi(request, { nombre: 'Nuevo ' + marca(), email: marca() + '@ejemplo.com' });

    await expect(pagina.locator('#aviso-nuevos')).toContainText('Hay 1 contacto nuevo');
    await expect(pagina.locator('.item__nombre').first()).toHaveText(primeroAntes);
    await pagina.getByRole('button', { name: 'Ver' }).click();
    await expect(pagina.locator('#paginado-info')).toHaveText(/^Página 1 /);
    await expect(pagina.locator('#aviso-nuevos')).toBeHidden();
    await contexto.close();
  });
});
