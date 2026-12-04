// @ts-check
'use strict';

// Pruebas de punta a punta (end-to-end) en Chromium, Firefox y WebKit, en
// escritorio y en celular. Levantan su propio servidor contra una base
// independiente (redemc_e2e_test). Se corren con: npm run test:e2e
const { defineConfig, devices } = require('@playwright/test');

const PUERTO = Number(process.env.PUERTO_E2E) || 3100;

const escritorio = { viewport: { width: 1280, height: 800 } };
const celular = { viewport: { width: 390, height: 844 }, hasTouch: true };

module.exports = defineConfig({
  testDir: './e2e',
  // Un solo worker: todas las pruebas comparten la base, y así "el registro
  // nuevo aparece primero" no depende de lo que haga otra prueba en paralelo.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 30 * 1000,
  use: {
    baseURL: 'http://127.0.0.1:' + PUERTO,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium-escritorio', use: { ...devices['Desktop Chrome'], ...escritorio } },
    { name: 'firefox-escritorio', use: { ...devices['Desktop Firefox'], ...escritorio } },
    { name: 'webkit-escritorio', use: { ...devices['Desktop Safari'], ...escritorio } },
    { name: 'chromium-celular', use: { ...devices['Desktop Chrome'], ...celular } },
    { name: 'firefox-celular', use: { ...devices['Desktop Firefox'], ...celular } },
    { name: 'webkit-celular', use: { ...devices['Desktop Safari'], ...celular } },
  ],
  webServer: {
    command: 'node --env-file=.env.example e2e/servidor.js',
    url: 'http://127.0.0.1:' + PUERTO + '/health',
    reuseExistingServer: false,
    timeout: 60 * 1000,
    env: { PORT: String(PUERTO) },
  },
});
