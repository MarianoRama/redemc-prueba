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

  test('mientras guarda, los campos no se pueden editar', async ({ page }) => {
    let liberar;
    const retenida = new Promise((resolve) => (liberar = resolve));
    await page.route('**/api/personas', async (ruta) => {
      if (ruta.request().method() === 'POST') await retenida;
      await ruta.continue();
    });

    await page.goto('/');
    await page.getByLabel('Nombre').fill('Ana ' + marca());
    await page.getByLabel('Email').fill(marca() + '@ejemplo.com');
    await page.getByRole('button', { name: 'Guardar contacto' }).click();

    await expect(page.getByRole('button', { name: 'Guardando...' })).toBeDisabled();
    for (const campo of ['Nombre', 'Email', 'Teléfono']) await expect(page.getByLabel(campo)).not.toBeEditable();

    liberar();
    await expect(page.getByRole('status').filter({ hasText: 'Contacto guardado' })).toBeVisible();
    for (const campo of ['Nombre', 'Email', 'Teléfono']) await expect(page.getByLabel(campo)).toBeEditable();
    await expect(page.getByLabel('Nombre')).toHaveValue('');
    await page.unroute('**/api/personas');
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

  test('el check verde del email aparece solo cuando el servidor confirma que está libre', async ({ page }) => {
    // Se retiene la respuesta del servidor para ver qué muestra mientras tanto.
    let liberar;
    const retenida = new Promise((resolve) => (liberar = resolve));
    await page.route('**/api/personas/disponibilidad*', async (ruta) => {
      await retenida;
      await ruta.continue();
    });

    await page.goto('/');
    const email = page.getByLabel('Email');
    await email.fill(marca() + '@ejemplo.com');
    await email.blur();
    await page.waitForTimeout(700); // pasó la espera de 500 ms y la consulta está en curso
    await expect(email).not.toHaveClass(/is-valid/);

    liberar();
    await expect(email).toHaveClass(/is-valid/);

    // Al cambiar el valor, la confirmación anterior se quita al instante.
    await email.press('End');
    await email.pressSequentially('x');
    await expect(email).not.toHaveClass(/is-valid/);
    await page.unroute('**/api/personas/disponibilidad*');
  });

  test('un email repetido nunca muestra el check verde', async ({ page, request }) => {
    const existente = await crearPorApi(request, { nombre: 'Existente ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    await page.getByLabel('Email').fill(existente.email);
    await page.getByLabel('Email').blur();
    await expect(page.locator('#error-email')).toHaveText('Ese email ya está registrado.');
    await expect(page.getByLabel('Email')).not.toHaveClass(/is-valid/);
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

// Fecha local del navegador en formato de <input type="date">, corrida n días.
async function diaLocal(page, n = 0) {
  return page.evaluate((dias) => {
    const f = new Date();
    f.setDate(f.getDate() + dias);
    const dos = (x) => String(x).padStart(2, '0');
    return f.getFullYear() + '-' + dos(f.getMonth() + 1) + '-' + dos(f.getDate());
  }, n);
}

test.describe('filtro por fecha', () => {
  test('filtra por fecha de registro sin recargar y se combina con la búsqueda', async ({ page, request }) => {
    const grupo = marca();
    for (let i = 0; i < 2; i++) await crearPorApi(request, { nombre: 'Fecha ' + grupo, email: grupo + i + '@ejemplo.com' });

    await page.goto('/');
    await page.evaluate(() => (window.sinRecargar = true));
    await page.getByLabel('Buscar en el listado').fill(grupo);
    await expect(page.locator('.item')).toHaveCount(2);

    const hoy = await diaLocal(page);
    await page.getByLabel('Desde').fill(hoy);
    await page.getByLabel('Hasta').fill(hoy);
    await expect(page.locator('.item')).toHaveCount(2);

    // Hasta ayer: lo registrado hoy queda afuera.
    await page.getByLabel('Desde').fill('');
    await page.getByLabel('Hasta').fill(await diaLocal(page, -1));
    await expect(page.locator('.item')).toHaveCount(0);
    await expect(page.locator('#lista-vacia')).toBeVisible();

    await page.getByRole('button', { name: 'Quitar fechas' }).click();
    await expect(page.locator('.item')).toHaveCount(2);
    await expect(page.getByLabel('Hasta')).toHaveValue('');
    expect(await page.evaluate(() => window.sinRecargar)).toBe(true);
  });

  test('"Desde" posterior a "Hasta" muestra el error y no toca la lista', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.item').first()).toBeVisible();
    // "Desde ayer" solo ya es un filtro válido y se aplica.
    await page.getByLabel('Desde').fill(await diaLocal(page, -1));
    await expect(page.locator('#btn-limpiar-fechas')).toBeVisible();
    const antes = await page.locator('#paginado-info').textContent();

    // "Hasta anteayer" lo deja al revés: error, y la lista queda como estaba.
    await page.getByLabel('Hasta').fill(await diaLocal(page, -2));
    await expect(page.locator('#error-fechas')).toHaveText('La fecha "Desde" no puede ser posterior a "Hasta".');
    await expect(page.getByLabel('Hasta')).toHaveClass(/is-invalid/);
    await expect(page.locator('#paginado-info')).toHaveText(antes);
  });

  test('en tiempo real, un contacto fuera del rango elegido no entra en la lista', async ({ page, request }) => {
    await crearPorApi(request, { nombre: 'Base ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    await page.getByLabel('Hasta').fill(await diaLocal(page, -1));
    await expect(page.locator('.item')).toHaveCount(0);

    await crearPorApi(request, { nombre: 'Fuera ' + marca(), email: marca() + '@ejemplo.com' });
    await expect(page.locator('#aviso-nuevos')).toContainText('Hay 1 contacto nuevo');
    await expect(page.locator('.item')).toHaveCount(0);

    await page.getByRole('button', { name: 'Ver' }).click();
    await expect(page.getByLabel('Hasta')).toHaveValue('');
    await expect(page.locator('.item').first()).toBeVisible();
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

  test('si pierdo la conexión, al volver recupero lo que se registró mientras tanto', async ({ browser, request }) => {
    const contexto = await browser.newContext();
    const pagina = await contexto.newPage();
    await pagina.goto('/');
    await expect(pagina.locator('.item').first()).toBeVisible();
    await pagina.waitForTimeout(500); // que la conexión SSE quede abierta

    await contexto.setOffline(true);
    await pagina.waitForTimeout(500);
    const nombre = 'Offline ' + marca();
    await crearPorApi(request, { nombre, email: marca() + '@ejemplo.com' });
    await contexto.setOffline(false);

    // EventSource reconecta solo (a los 3 s) y el servidor reenvía lo perdido.
    await expect(pagina.locator('.item').first().locator('.item__nombre')).toHaveText(nombre, { timeout: 15000 });
    await contexto.close();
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

  test('un aviso que llega justo después de apretar "Siguiente" no pisa el clic', async ({ browser, request }) => {
    const grupo = marca();
    for (let i = 0; i < 9; i++) await crearPorApi(request, { nombre: 'Relleno ' + grupo, email: grupo + i + '@ejemplo.com' });

    const contexto = await browser.newContext();
    const pagina = await contexto.newPage();
    await pagina.goto('/');
    await expect(pagina.locator('#paginado-info')).toHaveText(/^Página 1 /);
    await pagina.waitForTimeout(500); // que la conexión SSE quede abierta

    // La respuesta de la página 2 se demora hasta que llegue el aviso.
    let liberar;
    const retenida = new Promise((resolve) => (liberar = resolve));
    await pagina.route('**/api/personas?page=2*', async (ruta) => {
      await retenida;
      await ruta.continue();
    });
    await pagina.getByRole('button', { name: 'Siguiente' }).click();
    await crearPorApi(request, { nombre: 'Nuevo ' + marca(), email: marca() + '@ejemplo.com' });
    await expect(pagina.locator('#aviso-nuevos')).toContainText('Hay 1 contacto nuevo');
    liberar();

    await expect(pagina.locator('#paginado-info')).toHaveText(/^Página 2 /);
    await contexto.close();
  });

  test('con la lista vacía, el paginado no muestra rangos raros', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Buscar en el listado').fill('nadie-' + marca());
    await expect(page.locator('#paginado-info')).toHaveText('Sin registros');
  });
});

// --- Editar y eliminar --------------------------------------------------------
const { editarPorApi, eliminarPorApi } = require('./ayuda');

// Fila de una persona en el listado, por su id.
const fila = (pagina, persona) => pagina.locator('.item[data-id="' + persona.id + '"]');

test.describe('editar contacto', () => {
  test('carga el contacto en el formulario y guarda sin recargar, en el mismo lugar', async ({ page, request }) => {
    const persona = await crearPorApi(request, { nombre: 'Editar ' + marca(), email: marca() + '@ejemplo.com' });
    const otra = await crearPorApi(request, { nombre: 'Encima ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    await page.evaluate(() => (window.sinRecargar = true));
    const posicion = await page.locator('.item').evaluateAll((items, id) => items.findIndex((i) => i.dataset.id === String(id)), persona.id);

    await fila(page, persona).getByRole('button', { name: 'Editar ' + persona.nombre }).click();
    await expect(page.locator('#titulo-form')).toHaveText('Editar contacto');
    await expect(page.locator('#btn-guardar')).toHaveText('Guardar cambios');
    await expect(page.locator('#btn-cancelar-edicion')).toBeVisible();
    await expect(page.getByLabel('Nombre')).toHaveValue(persona.nombre);
    await expect(page.getByLabel('Email')).toHaveValue(persona.email);
    await expect(fila(page, persona)).toHaveClass(/item--editando/);

    const nuevoNombre = 'Editado ' + marca();
    const telefono = celular();
    await page.getByLabel('Nombre').fill(nuevoNombre);
    await page.getByLabel('Teléfono').fill(telefono);
    await page.locator('#btn-guardar').click();

    await expect(page.getByRole('status').filter({ hasText: 'Contacto actualizado' })).toBeVisible();
    await expect(fila(page, persona).locator('.item__nombre')).toHaveText(nuevoNombre);
    await expect(fila(page, persona)).toContainText(telefono);
    const posicionDespues = await page.locator('.item').evaluateAll((items, id) => items.findIndex((i) => i.dataset.id === String(id)), persona.id);
    expect(posicionDespues).toBe(posicion);
    await expect(fila(page, otra)).toBeVisible();
    // Vuelve al modo alta.
    await expect(page.locator('#titulo-form')).toHaveText('Nuevo contacto');
    await expect(page.locator('#btn-guardar')).toHaveText('Guardar contacto');
    await expect(page.locator('#btn-cancelar-edicion')).toBeHidden();
    await expect(page.getByLabel('Nombre')).toHaveValue('');
    expect(await page.evaluate(() => window.sinRecargar)).toBe(true);
  });

  test('Cancelar vuelve al modo alta sin guardar nada', async ({ page, request }) => {
    const persona = await crearPorApi(request, { nombre: 'Cancelar ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    await fila(page, persona).locator('[data-accion="editar"]').click();
    await page.getByLabel('Nombre').fill('Otro Nombre');
    await page.locator('#btn-cancelar-edicion').click();

    await expect(page.locator('#titulo-form')).toHaveText('Nuevo contacto');
    await expect(page.getByLabel('Nombre')).toHaveValue('');
    await expect(fila(page, persona)).not.toHaveClass(/item--editando/);
    await expect(fila(page, persona).locator('.item__nombre')).toHaveText(persona.nombre);
  });

  test('su propio email no cuenta como repetido, el de otro contacto sí', async ({ page, request }) => {
    const persona = await crearPorApi(request, { nombre: 'Propio ' + marca(), email: marca() + '@ejemplo.com' });
    const otra = await crearPorApi(request, { nombre: 'Ajeno ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    await fila(page, persona).locator('[data-accion="editar"]').click();

    await page.getByLabel('Email').fill(persona.email.toUpperCase());
    await expect(page.getByLabel('Email')).toHaveClass(/is-valid/);
    await expect(page.locator('#error-email')).toHaveText('');

    await page.getByLabel('Email').fill(otra.email);
    await expect(page.locator('#error-email')).toHaveText('Ese email ya está registrado.');
    await page.locator('#btn-guardar').click();
    await expect(page.locator('#error-email')).toHaveText('Ese email ya está registrado.');
    await expect(page.locator('#titulo-form')).toHaveText('Editar contacto');
  });

  test('si otra persona lo modifica mientras edito, avisa y no pisa sus cambios', async ({ page, request }) => {
    const persona = await crearPorApi(request, { nombre: 'Choque ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    await page.waitForTimeout(500); // que la conexión SSE quede abierta
    await fila(page, persona).locator('[data-accion="editar"]').click();
    await page.getByLabel('Nombre').fill('Mi Version');

    const nombreAjeno = 'Ajeno ' + marca();
    await editarPorApi(request, persona, { nombre: nombreAjeno });
    await expect(page.locator('#aviso-edicion')).toBeVisible();
    await expect(page.locator('#aviso-edicion-texto')).toHaveText('Otra persona modificó este contacto.');

    // Guardar igual: el servidor responde 409 y se cargan los datos actuales.
    await page.locator('#btn-guardar').click();
    await expect(page.locator('#error-general')).toContainText('Otra persona modificó este contacto');
    await expect(page.getByLabel('Nombre')).toHaveValue(nombreAjeno);
    await expect(page.locator('#titulo-form')).toHaveText('Editar contacto');

    // Con la versión actualizada, el segundo intento se guarda.
    await page.getByLabel('Nombre').fill('Mi Version');
    await page.locator('#btn-guardar').click();
    await expect(page.getByRole('status').filter({ hasText: 'Contacto actualizado' })).toBeVisible();
    await expect(fila(page, persona).locator('.item__nombre')).toHaveText('Mi Version');
  });

  test('"Cargar datos nuevos" trae lo que guardó la otra persona', async ({ page, request }) => {
    const persona = await crearPorApi(request, { nombre: 'Recargar ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    await page.waitForTimeout(500);
    await fila(page, persona).locator('[data-accion="editar"]').click();

    const email = marca() + '@ejemplo.com';
    await editarPorApi(request, persona, { email });
    await page.locator('#aviso-edicion-cargar').click();
    await expect(page.getByLabel('Email')).toHaveValue(email);
    await expect(page.locator('#aviso-edicion')).toBeHidden();
  });

  test('si otra persona lo elimina mientras edito, sale del modo edición con un aviso', async ({ page, request }) => {
    const persona = await crearPorApi(request, { nombre: 'Borrado ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    await page.waitForTimeout(500);
    await fila(page, persona).locator('[data-accion="editar"]').click();
    await eliminarPorApi(request, persona);

    await expect(page.locator('#toast')).toContainText('Este contacto fue eliminado por otra persona.');
    await expect(page.locator('#titulo-form')).toHaveText('Nuevo contacto');
    await expect(fila(page, persona)).toHaveCount(0);
  });

  test('si se eliminó antes de que llegue el aviso, al guardar informa que ya no existe', async ({ page, request }) => {
    const persona = await crearPorApi(request, { nombre: 'Tarde ' + marca(), email: marca() + '@ejemplo.com' });
    // Sin tiempo real, para que el aviso del borrado no llegue antes de guardar.
    await page.route('**/api/personas/eventos*', (ruta) => ruta.abort());
    await page.goto('/');
    await fila(page, persona).locator('[data-accion="editar"]').click();
    await eliminarPorApi(request, persona);

    await page.locator('#btn-guardar').click();
    await expect(page.locator('#toast')).toContainText('ya no existe');
    await expect(page.locator('#titulo-form')).toHaveText('Nuevo contacto');
  });
});

test.describe('eliminar contacto', () => {
  test('pide confirmación con el nombre y Cancelar no borra', async ({ page, request }) => {
    const persona = await crearPorApi(request, { nombre: 'Confirmar ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    await fila(page, persona).getByRole('button', { name: 'Eliminar ' + persona.nombre }).click();

    const dialogo = page.locator('#dialogo-eliminar');
    await expect(dialogo).toBeVisible();
    await expect(page.locator('#dialogo-eliminar-nombre')).toHaveText(persona.nombre);
    await expect(page.locator('#dialogo-eliminar-cancelar')).toBeFocused();
    await page.locator('#dialogo-eliminar-cancelar').click();
    await expect(dialogo).toBeHidden();
    await expect(fila(page, persona)).toBeVisible();

    // Esc también cierra sin borrar.
    await fila(page, persona).locator('[data-accion="eliminar"]').click();
    await expect(dialogo).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialogo).toBeHidden();
    await expect(fila(page, persona)).toBeVisible();
  });

  test('confirmar borra sin recargar y actualiza el contador', async ({ page, request }) => {
    const persona = await crearPorApi(request, { nombre: 'Borrar ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    await page.evaluate(() => (window.sinRecargar = true));
    await expect(fila(page, persona)).toBeVisible();
    const totalAntes = Number(await page.locator('#total').textContent());

    await fila(page, persona).locator('[data-accion="eliminar"]').click();
    await page.locator('#dialogo-eliminar-confirmar').click();

    await expect(page.locator('#dialogo-eliminar')).toBeHidden();
    await expect(page.getByRole('status').filter({ hasText: 'Contacto eliminado' })).toBeVisible();
    await expect(fila(page, persona)).toHaveCount(0);
    await expect(page.locator('#total')).toHaveText(String(totalAntes - 1));
    expect(await page.evaluate(() => window.sinRecargar)).toBe(true);

    // El email queda libre para un alta nueva.
    await crearPorApi(request, { nombre: 'Reuso ' + marca(), email: persona.email });
  });

  test('borrar el único contacto de la última página vuelve a la anterior', async ({ page, request }) => {
    const grupo = marca();
    const creadas = [];
    for (let i = 0; i < 9; i++) creadas.push(await crearPorApi(request, { nombre: 'Pagina ' + grupo, email: grupo + i + '@ejemplo.com' }));
    await page.goto('/');
    await page.getByLabel('Buscar en el listado').fill(grupo);
    await expect(page.locator('#paginado-info')).toHaveText(/^Página 1 de 2 ·/);
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await expect(page.locator('#paginado-info')).toHaveText(/^Página 2 de 2 ·/);
    await expect(page.locator('.item')).toHaveCount(1);

    await page.locator('.item [data-accion="eliminar"]').click();
    await page.locator('#dialogo-eliminar-confirmar').click();

    await expect(page.locator('#paginado-info')).toHaveText(/^Página 1 de 1 ·/);
    await expect(page.locator('.item')).toHaveCount(8);
    await expect(page.locator('#total')).toHaveText('8');
  });

  test('si otra persona ya lo eliminó, avisa en vez de dar error', async ({ page, request }) => {
    const persona = await crearPorApi(request, { nombre: 'Doble ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    await page.route('**/api/personas/eventos*', (ruta) => ruta.abort()); // que el aviso no llegue antes
    await page.reload();
    await fila(page, persona).locator('[data-accion="eliminar"]').click();
    await eliminarPorApi(request, persona);
    await page.locator('#dialogo-eliminar-confirmar').click();

    await expect(page.locator('#toast')).toContainText('Ese contacto ya había sido eliminado.');
    await expect(fila(page, persona)).toHaveCount(0);
  });

  test('si otra persona le cambió el nombre, pide confirmar de nuevo con el nombre actual', async ({ page, request }) => {
    const persona = await crearPorApi(request, { nombre: 'Viejo ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    await page.route('**/api/personas/eventos*', (ruta) => ruta.abort());
    await page.reload();
    await fila(page, persona).locator('[data-accion="eliminar"]').click();
    const nuevoNombre = 'Nuevo ' + marca();
    await editarPorApi(request, persona, { nombre: nuevoNombre });

    await page.locator('#dialogo-eliminar-confirmar').click();
    await expect(page.locator('#dialogo-eliminar-error')).toContainText('Confirmá de nuevo');
    await expect(page.locator('#dialogo-eliminar-nombre')).toHaveText(nuevoNombre);
    await page.locator('#dialogo-eliminar-confirmar').click();
    await expect(page.getByRole('status').filter({ hasText: 'Contacto eliminado' })).toBeVisible();
    await expect(fila(page, persona)).toHaveCount(0);
  });

  test('borrar el contacto que se está editando sale del modo edición', async ({ page, request }) => {
    const persona = await crearPorApi(request, { nombre: 'Mismo ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    await fila(page, persona).locator('[data-accion="editar"]').click();
    await expect(page.locator('#titulo-form')).toHaveText('Editar contacto');
    await fila(page, persona).locator('[data-accion="eliminar"]').click();
    await page.locator('#dialogo-eliminar-confirmar').click();
    await expect(page.locator('#titulo-form')).toHaveText('Nuevo contacto');
    await expect(page.getByLabel('Nombre')).toHaveValue('');
  });
});

test.describe('editar y eliminar en tiempo real', () => {
  test('lo que edita y borra otra persona se refleja sin recargar', async ({ page, request }) => {
    const editada = await crearPorApi(request, { nombre: 'Vivo ' + marca(), email: marca() + '@ejemplo.com' });
    const borrada = await crearPorApi(request, { nombre: 'Chau ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    await page.evaluate(() => (window.sinRecargar = true));
    await expect(fila(page, borrada)).toBeVisible();
    await page.waitForTimeout(500);

    const nombre = 'Cambiado ' + marca();
    await editarPorApi(request, editada, { nombre });
    await expect(fila(page, editada).locator('.item__nombre')).toHaveText(nombre);

    await eliminarPorApi(request, borrada);
    await expect(fila(page, borrada)).toHaveCount(0);
    expect(await page.evaluate(() => window.sinRecargar)).toBe(true);
  });

  test('si pierdo la conexión, al volver recupero las ediciones y borrados', async ({ browser, request }) => {
    const editada = await crearPorApi(request, { nombre: 'Lejos ' + marca(), email: marca() + '@ejemplo.com' });
    const borrada = await crearPorApi(request, { nombre: 'Ido ' + marca(), email: marca() + '@ejemplo.com' });
    const contexto = await browser.newContext();
    const pagina = await contexto.newPage();
    await pagina.goto('/');
    await expect(fila(pagina, borrada)).toBeVisible();
    await pagina.waitForTimeout(500);

    await contexto.setOffline(true);
    await pagina.waitForTimeout(500);
    const nombre = 'Recuperado ' + marca();
    await editarPorApi(request, editada, { nombre });
    await eliminarPorApi(request, borrada);
    await contexto.setOffline(false);

    await expect(fila(pagina, editada).locator('.item__nombre')).toHaveText(nombre, { timeout: 15000 });
    await expect(fila(pagina, borrada)).toHaveCount(0, { timeout: 15000 });
    await contexto.close();
  });

  test('los botones de cada fila tienen un área cómoda para tocar', async ({ page, request }) => {
    const persona = await crearPorApi(request, { nombre: 'Tocar ' + marca(), email: marca() + '@ejemplo.com' });
    await page.goto('/');
    for (const accion of ['editar', 'eliminar']) {
      const caja = await fila(page, persona).locator('[data-accion="' + accion + '"]').boundingBox();
      expect(caja.width).toBeGreaterThanOrEqual(page.viewportSize().width < 768 ? 44 : 32);
      expect(caja.height).toBeGreaterThanOrEqual(page.viewportSize().width < 768 ? 44 : 32);
    }
    const anchoDocumento = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(anchoDocumento).toBeLessThanOrEqual(page.viewportSize().width);
  });
});
