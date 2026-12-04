# Registro de contactos · Prueba de desarrollo redEMC

[![Pruebas](https://github.com/MarianoRama/redemc-prueba/actions/workflows/pruebas.yml/badge.svg)](https://github.com/MarianoRama/redemc-prueba/actions/workflows/pruebas.yml)

Aplicación web para registrar personas (nombre, email y teléfono) con validaciones en el navegador y en el servidor, guardado por Ajax en MySQL y un listado paginado que se actualiza sin recargar la página.

**Demo:** https://redemc-prueba-production-b67eb3b7.up.railway.app

La letra proponía PHP; se usó Node.js con Express, con la confirmación de redEMC de que se podía elegir otra tecnología. La estructura de la tabla está en [`db/schema.sql`](db/schema.sql).

## Despliegue en Railway

1. **Nuevo proyecto desde GitHub:** en Railway, *New Project → GitHub Repository*, pegando la URL de este repositorio. Railway detecta Node.js y arranca con `npm start`.
2. **Base de datos en el mismo proyecto:** *Add → Database → MySQL*.
3. **Conectar la app con la base:** en el servicio de la app, *Variables → New Variable*, con el nombre `MYSQL_URL` y como valor la referencia `${{MySQL.MYSQL_URL}}`. Así la app usa la URL privada de la base y la contraseña nunca queda escrita en el código.
4. **Link público:** en *Settings → Networking → Generate Domain*, con el puerto `8080`, que es el que Railway le pasa a la app en la variable `PORT`.
5. **Volver a desplegar después de un cambio:** `Ctrl+K → Deploy latest commit` (o activar el despliegue automático conectando la cuenta de GitHub).

No hace falta crear la tabla a mano: al arrancar, el servidor ejecuta `db/schema.sql` (`CREATE TABLE IF NOT EXISTS`), agrega lo que falte si la tabla viene de una versión anterior y reintenta la conexión unos segundos, porque la base puede tardar en estar lista.

**Problema encontrado:** el primer despliegue no conectaba. MySQL 8 autentica con `caching_sha2_password` y, sin TLS, necesita enviar su clave pública; `mysql2` lo bloquea por defecto. Se habilitó `allowPublicKeyRetrieval` **solo** cuando el host termina en `.railway.internal`, la red privada de Railway que no sale a internet. Con cualquier otro host sigue bloqueado.

## Versiones

| Versión | Qué incluye |
|---|---|
| [`v1.0.0`](https://github.com/MarianoRama/redemc-prueba/tree/v1.0.0) | Solo lo que pide la letra. |
| [`v2.0.0`](https://github.com/MarianoRama/redemc-prueba/tree/v2.0.0) | Lo anterior más las mejoras de la segunda etapa. |

`main` tiene la última versión estable, que es la publicada en Railway. Lo nuevo se desarrolla en `develop` y pasa a `main` cuando las pruebas están en verde.

## Lo que pide la letra y cómo se resolvió

| Requisito | Solución |
|---|---|
| Nombre obligatorio, solo letras y espacios (con tildes y ñ); solo espacios cuenta como vacío | Expresión regular y normalización de espacios |
| Email obligatorio, formato estricto y único sin distinguir mayúsculas | Expresión regular según el estándar (RFC 5322, con los límites de 64 caracteres antes del @, 63 por parte del dominio y 254 en total) e índice `UNIQUE` con collation `utf8mb4_unicode_ci` |
| Teléfono opcional: 9 dígitos, empieza con 09, sin espacios, guiones ni +598, único | `^09\d{7}$` e índice `UNIQUE` (el vacío se guarda como `NULL`) |
| Error claro por campo, sin perder lo cargado | Cada mensaje aparece debajo de su campo; el formulario no se borra |
| Guardar por Ajax en MySQL con la fecha de inserción | `fetch` a `POST /api/personas`; la fecha la pone MySQL en UTC |
| El registro nuevo aparece primero, sin recargar | Se vuelve a pedir la página 1 y el nuevo aparece resaltado |
| Máximo 8 por página, paginado dinámico | El servidor calcula la página; el navegador cambia sin recargar |
| Sin tablas, responsive y cross-browser | Divs con Grid y Flexbox sobre Bootstrap 5; probado en Chromium, Firefox y WebKit, con tamaño de escritorio y de celular |

Las reglas viven en un solo archivo, `public/js/validators.js`, que usan el navegador (para avisar al instante) y el servidor (que valida siempre, porque a la API se le puede pegar sin pasar por el formulario).

## Lo que se agregó

- **Duplicados mientras se escribe:** el aviso de email o teléfono repetido aparece sin apretar *Guardar*.
- **Sugerencia de email:** si el dominio parece un error de tipeo (`gmial.com`), propone el correcto con *Usar* e *Ignorar*.
- **Tiempo real:** lo que registra otra persona aparece en el listado de los demás sin recargar, y si alguien pierde la conexión, al volver recupera lo que se registró mientras tanto.
- **Buscador** por nombre, email o teléfono, y **filtro por fecha** de registro (*Desde* y *Hasta*).
- **Tema claro y oscuro.**
- **Backend en capas, pruebas de integración y de punta a punta, y GitHub Actions.**

## Estructura

```
├── server.js            Punto de entrada: prepara la tabla y levanta el servidor
├── db/schema.sql        Estructura de la tabla personas
├── src/
│   ├── app.js           Arma Express: middlewares, archivos estáticos y rutas
│   ├── config/db.js     Conexión a MySQL (Railway o local)
│   ├── routes/          Qué URL va a qué controller
│   ├── controllers/     Traduce HTTP: lee la petición y arma la respuesta
│   ├── services/        Reglas: validación, duplicados, paginado y filtros
│   ├── repositories/    Todo el SQL, siempre con parámetros
│   ├── middlewares/     Seguridad y manejo de errores
│   ├── errores.js       Error de validación, que se responde como 422
│   ├── eventos.js       Canal interno que avisa cada alta al tiempo real
│   └── cliente.js       Valida el identificador de cada pestaña
├── public/
│   ├── index.html       Formulario y listado
│   ├── css/styles.css   Estilos
│   └── js/              validators.js, sugerencias.js y app.js
├── test/                Pruebas unitarias y de integración
├── e2e/                 Pruebas de punta a punta con Playwright
└── docker-compose.yml   MySQL para desarrollo local
```

El service no sabe de HTTP y el controller no escribe SQL. Las reglas de validación son las mismas del navegador (`public/js/validators.js`).

## API

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/personas` | 8 registros por página, del más nuevo al más viejo. Opcionales: `page`, `q`, `desde` y `hasta` (ISO 8601 en UTC). |
| `POST` | `/api/personas` | Crea una persona: `{ "nombre", "email", "telefono" }`. Devuelve `201`, o `422` con los errores por campo. |
| `GET` | `/api/personas/disponibilidad` | `?email=...&telefono=...`: qué datos ya están registrados. |
| `GET` | `/api/personas/eventos` | Server-Sent Events: avisa de cada alta. Al reconectar con `Last-Event-ID` reenvía lo que se perdió. |
| `GET` | `/health` | Verifica que la app y la base respondan. |

## Correrlo en local y probarlo

Requisitos: Node.js 20.6 o superior y Docker (o un MySQL 8 propio).

```bash
npm install
docker compose up -d                       # MySQL en el puerto 3306
node --env-file=.env.example server.js     # http://localhost:3000

npm test                     # unitarias (31), sin base
npm run test:integracion     # API contra MySQL (57), en la base aparte redemc_test
npx playwright install       # una sola vez
npm run test:e2e             # 22 flujos en Chromium, Firefox y WebKit, escritorio y celular (132 corridas)
```

Las pruebas de integración cubren, entre otras cosas, **10 altas simultáneas con el mismo dato** (se guarda una sola). GitHub Actions corre todas en cada push.

## Seguridad

- **Inyección SQL:** consultas con parámetros (`?`); en el buscador se escapan los comodines `%` y `_`.
- **XSS:** el listado se arma con `textContent`, nunca con `innerHTML`, y `helmet` agrega una política de contenido (CSP) que solo permite scripts y estilos propios.
- **Duplicados simultáneos:** los frenan los índices `UNIQUE` de la base, además del control en el código.
- **Abuso:** por IP, 30 altas, 120 consultas de disponibilidad y 300 listados por minuto, y hasta 20 conexiones de tiempo real; cuerpos de hasta 10 KB.
- **Errores y credenciales:** el usuario ve un mensaje genérico y el detalle queda en los logs; las credenciales van por variables de entorno.

## Decisiones técnicas

- **Teléfono sin `maxlength` ni `trim()`:** con `maxlength="9"`, pegar `0976801023` se recortaba a un número válido distinto, sin avisar. Y un espacio al principio o al final se informa como error en vez de corregirse en silencio.
- **Damerau-Levenshtein para las sugerencias:** a diferencia de Levenshtein, cuenta el intercambio de dos letras vecinas como un solo error (`gmial` → `gmail`), así alcanza con un umbral bajo.
- **SSE y no WebSocket:** la comunicación es de un solo sentido y el navegador reconecta solo. Si el registro nuevo no entra en la página o los filtros que estás mirando, la lista no se mueve: aparece "Hay N contactos nuevos · Ver".
- **Fechas en UTC y filtro en hora local:** el navegador convierte el inicio del día elegido a UTC, así un contacto cargado a las 23:30 en Uruguay no cae en el día siguiente.
- **Check verde solo con confirmación del servidor:** en el email y el teléfono, que el formato sea correcto no alcanza; el check aparece cuando el servidor confirma que el dato está libre, y se quita apenas el valor cambia.
- **Reconexión del tiempo real:** cada aviso lleva el id de la persona. Si se corta la conexión, el navegador reconecta solo, manda el último id que recibió y el servidor le reenvía lo que se perdió (si son más de 100, le pide que vuelva a cargar el listado).
- **Sin edición de contactos:** la aplicación es pública y no tiene usuarios, así que cualquiera podría modificar los datos de otros. Se prefirió no agregarla antes que sumar un riesgo; con autenticación sería el siguiente paso natural.
