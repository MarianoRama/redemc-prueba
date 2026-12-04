# Registro de contactos · Prueba de desarrollo redEMC

Formulario para registrar personas (nombre, email y teléfono) con validaciones, guardado por Ajax en MySQL y listado paginado que se actualiza sin recargar la página.

**Demo:** https://redemc-prueba-production-b67eb3b7.up.railway.app

## Funcionalidades

- **Validaciones con expresiones regulares**, iguales en el navegador y en el servidor:
  - Nombre obligatorio, solo letras y espacios (con tildes y ñ). Un nombre de solo espacios cuenta como vacío.
  - Email obligatorio, con formato válido y único sin distinguir mayúsculas.
  - Teléfono opcional: celular uruguayo de 9 dígitos que empieza con 09, sin espacios, guiones ni +598. Único.
- **Errores por campo**: cada mensaje aparece debajo del campo que falló y no se pierde lo cargado en los demás.
- **Guardado por Ajax** con la fecha y hora de inserción.
- **Listado** del más nuevo al más viejo: el registro recién guardado aparece primero, al instante.
- **Paginado dinámico** de 8 registros por página, sin recargar.
- Buscador por nombre, email o teléfono, tema claro y oscuro, y diseño responsive hecho con divs (sin tablas).

## Stack

- **Backend:** Node.js 20+ con Express y `mysql2`.
- **Base de datos:** MySQL 8.
- **Frontend:** HTML, CSS, Bootstrap 5 y JavaScript sin frameworks.
- **Pruebas:** `node:test`, el runner que trae Node.

El enunciado proponía PHP; se usó Node.js con la confirmación de redEMC de que se podía elegir otra tecnología.

## Estructura

```
├── server.js               Servidor: API, seguridad y arranque
├── db/schema.sql           Estructura de la tabla personas
├── public/
│   ├── index.html          Formulario y listado
│   ├── css/styles.css      Estilos (tema claro y oscuro, responsive)
│   └── js/
│       ├── validators.js   Reglas de validación, compartidas por el front y el back
│       └── app.js          Lógica del navegador: formulario, listado, paginado
├── test/                   Pruebas de las validaciones
└── docker-compose.yml      MySQL para desarrollo local
```

`validators.js` es un solo archivo que usan el navegador y el servidor, así las reglas no pueden quedar distintas en los dos lados.

## API

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/personas?page=1&q=texto` | Lista 8 registros por página, del más nuevo al más viejo. `q` es opcional. |
| `POST` | `/api/personas` | Crea una persona. Cuerpo JSON: `{ "nombre", "email", "telefono" }`. Devuelve `201` o `422` con los errores por campo. |
| `GET` | `/health` | Verifica que la app y la base respondan. |

## Correrlo en local

Requisitos: Node.js 20 o superior y Docker (o un MySQL 8 propio).

```bash
npm install
docker compose up -d                          # levanta MySQL en el puerto 3306
node --env-file=.env.example server.js        # o copiá .env.example a .env y ajustalo
```

Abrir http://localhost:3000. La tabla se crea sola al arrancar (`CREATE TABLE IF NOT EXISTS`). Para crearla a mano: `db/schema.sql`.

## Pruebas

```bash
npm test
```

Cubren las reglas del enunciado: nombres con tildes y ñ, solo espacios, formatos de email válidos e inválidos, celulares con +598, espacios, guiones o largo incorrecto, y la validación completa de una persona.

## Despliegue en Railway

1. **Nuevo proyecto desde GitHub:** en Railway, *New Project → GitHub Repository*, pegando la URL de este repositorio. Railway detecta Node.js y arranca con `npm start`.
2. **Base de datos en el mismo proyecto:** *Add → Database → MySQL*.
3. **Conectar la app con la base:** en el servicio de la app, *Variables → New Variable*, con el nombre `MYSQL_URL` y como valor la referencia `${{MySQL.MYSQL_URL}}`. Así la app usa la URL privada de la base y la contraseña nunca queda escrita en el código.
4. **Link público:** en *Settings → Networking → Generate Domain*, con el puerto `8080`, que es el que Railway le pasa a la app en la variable `PORT`.
5. **Volver a desplegar después de un cambio:** `Ctrl+K → Deploy latest commit` (o activar el despliegue automático conectando la cuenta de GitHub).

Al arrancar, el servidor crea la tabla si no existe y reintenta la conexión unos segundos, porque la base puede tardar en estar lista.

**Problema encontrado:** el primer despliegue no conectaba. MySQL 8 autentica con `caching_sha2_password` y, sin TLS, necesita enviar su clave pública; `mysql2` lo bloquea por defecto. Se habilitó `allowPublicKeyRetrieval` **solo** cuando el host termina en `.railway.internal`, la red privada de Railway que no sale a internet. Con cualquier otro host sigue bloqueado.

## Seguridad

- **Inyección SQL:** todas las consultas usan parámetros (`?`). El paginado se calcula en el servidor y en el buscador se escapan los comodines `%` y `_`.
- **XSS:** el listado se arma con `textContent`, nunca con `innerHTML`, y `helmet` agrega una política de contenido (CSP) que solo permite scripts propios.
- **Validación en el servidor:** se repite siempre, porque a la API se le puede pegar sin pasar por el formulario.
- **Duplicados:** además del control en el código, la tabla tiene índices `UNIQUE` en email y teléfono, que frenan dos altas simultáneas con el mismo dato.
- **Abuso:** máximo 30 altas por minuto por IP y cuerpos de hasta 10 KB.
- **Errores:** el usuario ve un mensaje genérico; el detalle queda solo en los logs del servidor.
- **Credenciales:** por variables de entorno. `.env` está en `.gitignore`.
- Bootstrap se sirve desde el propio proyecto, sin depender de un CDN externo.

## Decisiones

- **Fechas en UTC:** se guardan en UTC y el navegador las muestra en la hora local de quien mira.
- **Email sin distinguir mayúsculas:** lo resuelve la collation `utf8mb4_unicode_ci` de la columna, así la unicidad la garantiza la base y no solo el código.
- **Teléfono vacío como `NULL`:** varios `NULL` no chocan en un índice `UNIQUE`, así que muchas personas pueden no cargar teléfono.
- **Agregar un campo nuevo** (por ejemplo, ciudad): columna en `schema.sql`, regla en `validators.js` (queda aplicada en los dos lados), el campo en el `INSERT`/`SELECT` de `server.js` y el input en `index.html` y `app.js`.
