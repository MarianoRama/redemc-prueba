'use strict';

// Arma la aplicación Express: middlewares, archivos estáticos y rutas.
const path = require('path');
const express = require('express');
const { cabeceras } = require('./middlewares/seguridad');
const { noEncontrado, manejarErrores } = require('./middlewares/errores');
const personasRoutes = require('./routes/personas.routes');
const saludRoutes = require('./routes/salud.routes');
const eventosRoutes = require('./routes/eventos.routes');

const raiz = path.join(__dirname, '..');

const app = express();
app.set('trust proxy', 1); // detrás del proxy de Railway, para identificar bien la IP
app.disable('x-powered-by');

app.use(cabeceras);
app.use(express.json({ limit: '10kb' }));

// Bootstrap se sirve desde el propio proyecto (sin CDN): la política de
// seguridad del navegador puede ser estricta ('self') y no hay dependencia externa.
app.use('/vendor/bootstrap', express.static(path.join(raiz, 'node_modules', 'bootstrap', 'dist')));
app.use(express.static(path.join(raiz, 'public')));

app.use('/health', saludRoutes);
app.use('/api/personas/eventos', eventosRoutes);
app.use('/api/personas', personasRoutes);
app.use('/api', noEncontrado);
app.use(manejarErrores);

module.exports = app;
