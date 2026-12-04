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

- **Editar y eliminar contactos:** cada registro tiene un lápiz, que carga el contacto en el mismo formulario, y una papelera, que pide confirmación con el nombre antes de borrar. Si otra persona lo modificó o lo eliminó mientras tanto, se avisa en vez de pisar sus cambios.
- **Duplicados mientras se escribe:** el aviso de email o teléfono repetido aparece sin apretar *Guardar*.
- **Sugerencia de email:** si el dominio parece un error de tipeo (`gmial.com`), propone el correcto con *Usar* e *Ignorar*.
- **Tiempo real:** las altas, ediciones y borrados de otra persona aparecen en el listado de los demás sin recargar, y si alguien pierde la conexión, al volver recupera lo que pasó mientras tanto.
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
│   ├── errores.js       Errores de validación (422), no encontrado (404) y conflicto (409)
│   ├── eventos.js       Canal interno que numera cada alta, edición y borrado para el tiempo real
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
| `PUT` | `/api/personas/:id` | Edita una persona: `{ "nombre", "email", "telefono", "version" }`. Devuelve `200`, `422`, `404` si ya no existe o `409` si otra persona la modificó antes (con los datos actuales). |
| `DELETE` | `/api/personas/:id` | Elimina una persona. Opcional `?version=`. Devuelve `204`, `404` si ya no existe o `409` si cambió. |
| `GET` | `/api/personas/disponibilidad` | `?email=...&telefono=...`: qué datos ya están registrados. Con `excluir=<id>` no cuenta al contacto que se está editando. |
| `GET` | `/api/personas/eventos` | Server-Sent Events: avisa de cada alta, edición y borrado. Al reconectar con `Last-Event-ID` reenvía lo que se perdió. |
| `GET` | `/health` | Verifica que la app y la base respondan. |

## Correrlo en local y probarlo

Requisitos: Node.js 20.6 o superior y Docker (o un MySQL 8 propio).

```bash
npm install
docker compose up -d                       # MySQL en el puerto 3306
node --env-file=.env.example server.js     # http://localhost:3000

npm test                     # unitarias (31), sin base
npm run test:integracion     # API contra MySQL (85), en la base aparte redemc_test
npx playwright install       # una sola vez
npm run test:e2e             # 38 flujos en Chromium, Firefox y WebKit, escritorio y celular (228 corridas)
```

Las pruebas de integración cubren, entre otras cosas, **10 altas simultáneas con el mismo dato** (se guarda una sola). GitHub Actions corre todas en cada push.

## Seguridad

- **Inyección SQL:** consultas con parámetros (`?`); en el buscador se escapan los comodines `%` y `_`.
- **XSS:** el listado se arma con `textContent`, nunca con `innerHTML`, y `helmet` agrega una política de contenido (CSP) que solo permite scripts y estilos propios.
- **Duplicados simultáneos:** los frenan los índices `UNIQUE` de la base, además del control en el código.
- **Abuso:** por IP, 30 altas, 30 ediciones o borrados, 120 consultas de disponibilidad y 300 listados por minuto, y hasta 20 conexiones de tiempo real; cuerpos de hasta 10 KB.
- **Errores y credenciales:** el usuario ve un mensaje genérico y el detalle queda en los logs; las credenciales van por variables de entorno.

## Decisiones técnicas

- **Teléfono sin `maxlength` ni `trim()`:** con `maxlength="9"`, pegar `0976801023` se recortaba a un número válido distinto, sin avisar. Y un espacio al principio o al final se informa como error en vez de corregirse en silencio.
- **Damerau-Levenshtein para las sugerencias:** a diferencia de Levenshtein, cuenta el intercambio de dos letras vecinas como un solo error (`gmial` → `gmail`), así alcanza con un umbral bajo.
- **SSE y no WebSocket:** la comunicación es de un solo sentido y el navegador reconecta solo. Si el registro nuevo no entra en la página o los filtros que estás mirando, la lista no se mueve: aparece "Hay N contactos nuevos · Ver".
- **Fechas en UTC y filtro en hora local:** el navegador convierte el inicio del día elegido a UTC, así un contacto cargado a las 23:30 en Uruguay no cae en el día siguiente.
- **Check verde solo con confirmación del servidor:** en el email y el teléfono, que el formato sea correcto no alcanza; el check aparece cuando el servidor confirma que el dato está libre, y se quita apenas el valor cambia.
- **Ediciones simultáneas con número de versión:** cada contacto tiene una columna `version` que sube con cada cambio. Al guardar se manda la versión que se cargó, y el servidor actualiza solo si sigue siendo la misma; si no, responde `409` con los datos actuales y el formulario los muestra. La fecha de creación y el id no cambian, así que el contacto conserva su lugar en el listado.
- **Reconexión del tiempo real:** cada aviso lleva un número de orden y el servidor guarda los últimos 200 en memoria. Si se corta la conexión, el navegador reconecta solo, manda el último número que recibió y el servidor le reenvía lo que se perdió. Si se perdió más que eso, o el servidor se reinició, le pide que vuelva a cargar la página que estaba mirando.
- **Borrado físico:** el registro se elimina de la base, así que su email y su teléfono quedan libres para un alta nueva. Si se borra el último contacto de una página, el listado pasa a la anterior.
