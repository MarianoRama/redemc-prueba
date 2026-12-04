# Proceso de desarrollo con IA

## Herramientas utilizadas

Para realizar la prueba utilicé ChatGPT, Codex y Claude Code. Principalmente los usé para discutir ideas, implementar funcionalidades, revisar el código y encontrar posibles errores.

Si bien la letra pedía PHP, lo consulté con Elías y me confirmó que podía utilizar otra tecnología. Elegí Node.js con Express porque es una tecnología con la que ya había trabajado y me sentía cómodo para desarrollar este tipo de aplicación.

Dividí el desarrollo en dos etapas. En la primera me enfoqué en cumplir con los requisitos de la letra. Una vez que tuve esa parte funcionando, empecé a pensar qué funcionalidades podía agregar y qué cosas podía mejorar tanto en el código como en la experiencia del usuario.

Dejé ambas versiones identificadas en el repositorio mediante las etiquetas `v1.0.0` y `v2.0.0`, para que se puedan consultar y comparar los cambios realizados en cada etapa.

## Prompts principales

Estos son algunos de los prompts que utilicé durante el desarrollo, resumidos para este documento.

### 1. Desarrollo inicial

Tengo que desarrollar una aplicación web para registrar y listar personas. Para esto voy a utilizar Node.js con Express, MySQL, HTML, CSS, Bootstrap y JavaScript.

La idea es tener un formulario donde el usuario pueda ingresar nombre, email y teléfono, siendo este último opcional. Los campos deben cumplir con las validaciones de la letra y tanto el email como el teléfono deben ser únicos.

Quiero que las validaciones se realicen tanto en el frontend como en el backend. Si algún dato es incorrecto, se debe indicar cuál es el problema sin perder los demás datos ingresados.

Una vez que los datos sean válidos, se deben guardar mediante AJAX en la base de datos junto con la fecha de registro. Luego se debe limpiar el formulario y mostrar la nueva persona al principio del listado sin recargar la página.

El listado debe tener una paginación de ocho registros por página y el diseño debe ser responsive, utilizando divs en lugar de tablas HTML.

Por ahora quiero limitarme a lo que pide la letra, ya que más adelante tengo pensado agregar algunas funcionalidades.

### 2. Funcionalidades adicionales y mejoras

Ahora que ya tengo funcionando lo que pide la letra, quiero agregar algunas funcionalidades y mejorar otras que ya están implementadas.

Por ejemplo, estaría bueno que si el usuario ingresa un correo o teléfono que ya existe, se le avise en ese momento sin tener que esperar a que intente guardar el contacto.

También quiero agregar sugerencias para cuando el usuario escribe mal el dominio de un correo, incorporar un filtro por fecha que se pueda combinar con el buscador y hacer que, si hay varias personas utilizando la aplicación, cuando una registre un contacto se les actualice el listado a las demás.

En cuanto al código, quiero reorganizar el backend porque actualmente tengo demasiadas responsabilidades dentro de server.js. También quiero ampliar las pruebas, utilizar Playwright para probar la aplicación en distintos navegadores y configurar GitHub Actions para automatizar su ejecución.

Antes de empezar, decime qué te parecen estas ideas, si cambiarías algo o si considerás que alguna es innecesaria para este proyecto.

### 3. Revisión de errores y pruebas

Revisá el código y fijate si encontrás algún error o alguna situación que no haya tenido en cuenta. Prestale especial atención a las validaciones y al manejo de duplicados.

También me interesa probar qué pasa si dos usuarios intentan registrar los mismos datos al mismo tiempo y asegurarme de que las validaciones se cumplan aunque las peticiones se hagan directamente al backend.

Decime qué otras pruebas agregarías y por qué.

## Decisiones y correcciones

Una de las cosas que corregí de la implementación inicial propuesta por la IA fue la validación del teléfono. Se utilizaba `maxlength="9"` para limitar la cantidad de caracteres que podía ingresar el usuario.

Al principio me pareció bien, pero al revisar esta validación vi que, si alguien pegaba un número de diez dígitos, el navegador podía eliminar el último y terminar aceptando un teléfono distinto al que había ingresado.

También decidí quitar el `trim()`, ya que permitía ingresar números con espacios al principio o al final y la letra especificaba que el teléfono no podía contener espacios.

Otra decisión que tomé fue utilizar Server-Sent Events (SSE) en lugar de WebSockets para la actualización del listado, porque solamente necesitaba que el servidor avisara a los usuarios cuando se registraba un nuevo contacto.

En este caso también tuve que considerar qué hacer si el usuario estaba consultando otra página del listado o tenía algún filtro aplicado. Decidí mostrarle un aviso indicando que hay nuevos contactos para evitar modificar el listado mientras lo está consultando.

## Qué aprendí realizando la prueba

Una de las cosas que aprendí fue la diferencia entre los algoritmos de Levenshtein y Damerau-Levenshtein. Llegué a ellos buscando una forma de sugerir correcciones cuando el usuario se equivoca al escribir un correo.

Inicialmente tenía pensado utilizar Levenshtein, pero terminó pareciéndome más adecuado Damerau-Levenshtein, ya que considera el intercambio de dos caracteres consecutivos como una sola operación. Esto resulta útil para errores comunes como escribir `gmial.com` en lugar de `gmail.com`.

También me resultó interesante el tema de las zonas horarias al implementar el filtro por fecha. Como los registros se guardan en UTC, un contacto ingresado en Uruguay a las 23:30 queda almacenado con la fecha del día siguiente. Para solucionarlo, tuve que tener en cuenta la hora local del usuario al calcular el rango de fechas de la búsqueda.

En general, la IA me ayudó bastante a avanzar con el desarrollo y a considerar alternativas que quizás no se me hubieran ocurrido. Algunas propuestas las utilicé directamente y otras las fui modificando a medida que probaba la aplicación y encontraba cosas que se podían mejorar.
