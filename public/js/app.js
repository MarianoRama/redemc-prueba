/*
 * JavaScript del navegador: conecta el formulario y el listado con la API.
 *
 * Partes:
 *   1. Referencias a la pantalla y estado
 *   2. Comunicación con la API (Ajax con fetch)
 *   3. Formulario: validación, errores por campo y modo edición
 *   4. Listado: dibujar los registros y el paginado
 *   5. Buscador y filtro por fecha
 *   6. Tema claro / oscuro
 *   7. Aviso flotante (toast)
 *   8. Sincronización en tiempo real (SSE)
 *
 * Regla de seguridad: todo lo que viene de la base se muestra con textContent,
 * nunca con innerHTML, para que un nombre como "<script>" se vea como texto
 * y no se ejecute (protección contra XSS).
 */
(function () {
  'use strict';

  const V = window.Validadores; // reglas compartidas con el servidor (validators.js)

  // -------------------------------------------------------------------------
  // 1. Referencias a la pantalla y estado
  // -------------------------------------------------------------------------

  const $ = (id) => document.getElementById(id);

  const form = $('form');
  const campos = { nombre: $('nombre'), email: $('email'), telefono: $('telefono') };
  const validadores = { nombre: V.validarNombre, email: V.validarEmail, telefono: V.validarTelefono };
  const errorGeneral = $('error-general');
  const btnGuardar = $('btn-guardar');
  const panelForm = $('panel-form');
  const tituloForm = $('titulo-form');
  const btnCancelarEdicion = $('btn-cancelar-edicion');
  const avisoEdicion = $('aviso-edicion');

  const lista = $('lista');
  const listaVacia = $('lista-vacia');
  const total = $('total');
  const buscar = $('buscar');
  const btnAnterior = $('btn-anterior');
  const btnSiguiente = $('btn-siguiente');
  const paginadoInfo = $('paginado-info');
  const desde = $('desde');
  const hasta = $('hasta');
  const errorFechas = $('error-fechas');
  const btnLimpiarFechas = $('btn-limpiar-fechas');

  // Identificador de esta pestaña: viaja en cada alta para que el servidor no le
  // reenvíe por SSE su propio registro (ya lo dibuja al recibir la respuesta).
  const CLIENTE =
    window.crypto && crypto.randomUUID
      ? crypto.randomUUID()
      : 'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

  const estado = {
    pagina: 1,
    paginas: 1,
    busqueda: '',
    rango: { desde: null, hasta: null }, // instantes ISO en UTC, o null
    // Página que se pidió y todavía puede estar en camino. El tiempo real decide
    // con esta y no con "pagina": si el usuario apretó "Siguiente" y llega un
    // aviso antes que la respuesta, no se le pisa el clic recargando la 1.
    paginaPedida: 1,
    pedido: 0, // número del último pedido del listado, para descartar respuestas viejas
    // Contactos de la página dibujada, por id. De acá salen los datos (y la
    // versión) cuando se toca el lápiz, sin volver a pedirlos al servidor.
    enPantalla: new Map(),
    // Contacto que se está editando en el formulario: { id, version }, o null
    // en modo alta. La versión viaja en el PUT para que el servidor detecte si
    // otra persona lo cambió mientras tanto (bloqueo optimista).
    edicion: null,
    // Versión más nueva que llegó por SSE mientras se edita, a la espera de que
    // el usuario toque "Cargar datos nuevos".
    edicionPendiente: null,
    guardando: false,
  };

  // -------------------------------------------------------------------------
  // 2. Comunicación con la API
  // -------------------------------------------------------------------------

  // Hace el pedido y devuelve { ok, status, datos }. Si no hay conexión,
  // devuelve un error general en vez de romper la pantalla.
  async function pedir(url, opciones) {
    try {
      const res = await fetch(url, opciones);
      const datos = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, datos };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        datos: { errores: { general: 'No se pudo conectar con el servidor. Revisá tu conexión.' } },
      };
    }
  }

  // -------------------------------------------------------------------------
  // 3. Formulario
  // -------------------------------------------------------------------------

  function mostrarError(campo, mensaje) {
    const input = campos[campo];
    const caja = $('error-' + campo);
    if (mensaje) {
      input.classList.add('is-invalid');
      input.classList.remove('is-valid');
      input.setAttribute('aria-invalid', 'true');
      caja.textContent = mensaje;
    } else {
      input.classList.remove('is-invalid');
      input.removeAttribute('aria-invalid');
      caja.textContent = '';
    }
  }

  function mostrarErrorGeneral(mensaje) {
    errorGeneral.textContent = mensaje || '';
    errorGeneral.hidden = !mensaje;
  }

  // Último duplicado que informó el servidor para cada campo: { valor, mensaje }.
  // Mientras el campo tenga ese mismo valor, se sigue mostrando el error.
  const duplicados = { email: null, telefono: null };

  // Último valor que el servidor confirmó como libre para cada campo. El email
  // y el teléfono solo muestran el check verde si el valor actual es ese: que el
  // formato sea correcto no alcanza, también tiene que no estar registrado.
  const disponibles = { email: null, telefono: null };

  // Valida un campo y marca el resultado. Devuelve true si está bien.
  function validarCampo(campo) {
    const valor = campos[campo].value;
    let { error } = validadores[campo](valor);
    const duplicado = duplicados[campo];
    if (!error && duplicado && duplicado.valor === valor) error = duplicado.mensaje;
    mostrarError(campo, error);
    // El check verde solo si el campo tiene algo escrito, es válido y, para el
    // email y el teléfono, el servidor ya confirmó que ese valor está libre.
    const confirmado = !(campo in disponibles) || disponibles[campo] === valor;
    campos[campo].classList.toggle('is-valid', !error && valor.trim() !== '' && confirmado);
    return !error;
  }

  // Valida al salir del campo y, si ya tenía un error, también mientras escribe,
  // así el mensaje desaparece apenas se corrige.
  Object.keys(campos).forEach((campo) => {
    campos[campo].addEventListener('blur', () => validarCampo(campo));
    campos[campo].addEventListener('input', () => {
      if (campos[campo].classList.contains('is-invalid')) validarCampo(campo);
    });
  });

  // --- Duplicados en tiempo real -------------------------------------------
  // Mientras se escribe el email o el teléfono, se espera 500 ms desde la última
  // tecla (debounce) y se le pregunta al servidor si ya está registrado. Solo se
  // consulta si el formato es válido. El control definitivo sigue siendo al
  // guardar (y el índice UNIQUE de la base).
  const esperasDisponibilidad = {};
  const consultaVigente = { email: 0, telefono: 0 };

  async function comprobarDisponibilidad(campo) {
    const valor = campos[campo].value;
    if (valor === '' || validadores[campo](valor).error) return;

    const numero = ++consultaVigente[campo];
    const parametros = new URLSearchParams({ [campo]: valor });
    // Editando, el servidor no cuenta al propio contacto: dejar el mismo email
    // o teléfono que ya tenía no es un duplicado.
    const idEdicion = estado.edicion ? estado.edicion.id : null;
    if (idEdicion !== null) parametros.set('excluir', idEdicion);
    const { ok, datos } = await pedir('/api/personas/disponibilidad?' + parametros);
    // Si mientras tanto se siguió escribiendo (o se pasó a editar otro contacto,
    // o se volvió al alta), la respuesta ya no sirve.
    const idActual = estado.edicion ? estado.edicion.id : null;
    if (!ok || numero !== consultaVigente[campo] || campos[campo].value !== valor || idActual !== idEdicion) return;

    const mensaje = datos.duplicados && datos.duplicados[campo];
    duplicados[campo] = mensaje ? { valor, mensaje } : null;
    disponibles[campo] = mensaje ? null : valor;
    validarCampo(campo);
  }

  ['email', 'telefono'].forEach((campo) => {
    campos[campo].addEventListener('input', () => {
      // El valor cambió: la confirmación anterior ya no vale hasta volver a consultar.
      if (disponibles[campo] !== campos[campo].value) campos[campo].classList.remove('is-valid');
      clearTimeout(esperasDisponibilidad[campo]);
      esperasDisponibilidad[campo] = setTimeout(() => {
        comprobarDisponibilidad(campo);
        if (campo === 'email') actualizarSugerencia();
      }, 500);
    });
  });

  // --- Sugerencia de email (Damerau-Levenshtein, ver sugerencias.js) --------
  const cajaSugerencia = $('sugerencia-email');
  const textoSugerencia = $('sugerencia-email-texto');
  const ignoradas = new Set(); // emails para los que el usuario eligió "Ignorar"
  let sugerenciaActual = null;

  function actualizarSugerencia() {
    const escrito = campos.email.value.trim();
    const sugerida = validadores.email(escrito).error ? null : window.Sugerencias.sugerirEmail(escrito);
    sugerenciaActual = sugerida && !ignoradas.has(escrito) ? sugerida : null;
    textoSugerencia.textContent = sugerenciaActual || '';
    cajaSugerencia.hidden = !sugerenciaActual;
  }

  campos.email.addEventListener('blur', actualizarSugerencia);

  $('sugerencia-usar').addEventListener('click', () => {
    if (!sugerenciaActual) return;
    campos.email.value = sugerenciaActual;
    actualizarSugerencia();
    validarCampo('email');
    comprobarDisponibilidad('email');
    campos.email.focus();
  });

  $('sugerencia-ignorar').addEventListener('click', () => {
    ignoradas.add(campos.email.value.trim());
    actualizarSugerencia();
    campos.email.focus();
  });

  // Texto del botón de enviar según el modo (alta o edición).
  function textoBotonGuardar() {
    return estado.edicion ? 'Guardar cambios' : 'Guardar contacto';
  }

  // Mientras se guarda, los campos quedan de solo lectura: si el usuario
  // siguiera escribiendo, lo nuevo se perdería al limpiar el formulario después
  // del guardado. Se usa readOnly y no disabled para que el texto se siga
  // leyendo bien y el foco no salte.
  function ocupado(si) {
    estado.guardando = si;
    Object.values(campos).forEach((campo) => (campo.readOnly = si));
    $('sugerencia-usar').disabled = si;
    $('sugerencia-ignorar').disabled = si;
    $('aviso-edicion-cargar').disabled = si;
    btnCancelarEdicion.disabled = si;
    form.setAttribute('aria-busy', String(si));
    btnGuardar.disabled = si;
    btnGuardar.querySelector('.boton-guardar__spinner').hidden = !si;
    btnGuardar.querySelector('.boton-guardar__texto').textContent = si ? 'Guardando...' : textoBotonGuardar();
  }

  // Deja los campos sin errores, sin checks y sin confirmaciones del servidor.
  // Se usa al cambiar de modo: un email que en el alta era "ya registrado"
  // puede ser el del propio contacto al editarlo, y al revés.
  function limpiarMarcas() {
    duplicados.email = duplicados.telefono = null;
    disponibles.email = disponibles.telefono = null;
    consultaVigente.email++; // descarta consultas de disponibilidad en camino
    consultaVigente.telefono++;
    clearTimeout(esperasDisponibilidad.email);
    clearTimeout(esperasDisponibilidad.telefono);
    Object.keys(campos).forEach((c) => {
      mostrarError(c, null);
      campos[c].classList.remove('is-valid');
    });
    mostrarErrorGeneral('');
  }

  // --- Modo edición ----------------------------------------------------------
  // Se reutiliza el mismo formulario: cambian el título y el botón, aparece
  // "Cancelar" y la fila del contacto queda marcada en el listado.

  function ocultarAvisoEdicion() {
    estado.edicionPendiente = null;
    avisoEdicion.hidden = true;
  }

  // Otra pestaña guardó una versión más nueva del contacto que se edita. No se
  // pisa lo que el usuario está escribiendo: se avisa y él decide.
  function mostrarAvisoEdicion(persona) {
    estado.edicionPendiente = persona;
    avisoEdicion.hidden = false;
  }

  // Versión más nueva que ya se conoce del contacto que se edita (la cargada en
  // el formulario o la que espera en el aviso). Sirve para ignorar avisos
  // repetidos o viejos, por ejemplo los que se reenvían al reconectar.
  function versionConocida() {
    const pendiente = estado.edicionPendiente ? estado.edicionPendiente.version : 0;
    return Math.max(estado.edicion ? estado.edicion.version : 0, pendiente);
  }

  // Carga los datos de un contacto en el formulario y guarda su versión.
  function cargarEnFormulario(persona) {
    estado.edicion = { id: persona.id, version: persona.version };
    ocultarAvisoEdicion();
    limpiarMarcas();
    campos.nombre.value = persona.nombre;
    campos.email.value = persona.email;
    campos.telefono.value = persona.telefono || '';
    actualizarSugerencia();
    // El check verde del email y el teléfono sigue necesitando la confirmación
    // del servidor (con "excluir", sus propios valores cuentan como libres).
    comprobarDisponibilidad('email');
    comprobarDisponibilidad('telefono');
  }

  function entrarEdicion(persona) {
    if (estado.guardando) return; // no se cambia el formulario a mitad de un guardado
    cargarEnFormulario(persona);
    tituloForm.textContent = 'Editar contacto';
    btnGuardar.querySelector('.boton-guardar__texto').textContent = textoBotonGuardar();
    btnCancelarEdicion.hidden = false;
    marcarFilaEditada();

    // En celular (o con la lista muy abajo) el formulario queda fuera de la
    // vista: se lleva hasta él. Si ya se ve, no se mueve nada. El foco se pone
    // sin desplazar para que el scroll suave no pegue un salto.
    campos.nombre.focus({ preventScroll: true });
    const caja = campos.nombre.getBoundingClientRect();
    if (caja.top < 0 || caja.bottom > window.innerHeight) {
      const suave = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      panelForm.scrollIntoView({ behavior: suave ? 'smooth' : 'auto', block: 'start' });
    }
  }

  // Vuelve al modo alta con el formulario vacío.
  function salirEdicion() {
    estado.edicion = null;
    ocultarAvisoEdicion();
    form.reset();
    limpiarMarcas();
    actualizarSugerencia();
    tituloForm.textContent = 'Nuevo contacto';
    btnGuardar.querySelector('.boton-guardar__texto').textContent = textoBotonGuardar();
    btnCancelarEdicion.hidden = true;
    marcarFilaEditada();
  }

  // Después de salir de la edición, el foco vuelve al lápiz del contacto (si
  // sigue en pantalla), así quien usa teclado no pierde el lugar en la lista.
  function enfocarLapiz(id) {
    const fila = filaDe(id);
    const lapiz = fila && fila.querySelector('.item__accion--editar');
    (lapiz || campos.nombre).focus();
  }

  btnCancelarEdicion.addEventListener('click', () => {
    const id = estado.edicion && estado.edicion.id;
    salirEdicion();
    enfocarLapiz(id);
  });

  $('aviso-edicion-cargar').addEventListener('click', () => {
    if (!estado.edicionPendiente) return;
    cargarEnFormulario(estado.edicionPendiente);
    campos.nombre.focus();
  });

  form.addEventListener('submit', async (evento) => {
    evento.preventDefault(); // sin esto el navegador recarga la página
    if (estado.guardando) return;
    mostrarErrorGeneral('');

    // Se validan los tres campos (no se corta en el primero) para mostrar todos los errores juntos.
    const validos = Object.keys(campos).map(validarCampo);
    if (validos.includes(false)) {
      const primero = Object.keys(campos).find((c) => campos[c].classList.contains('is-invalid'));
      campos[primero].focus();
      return;
    }

    const editando = estado.edicion;
    const cuerpo = {
      nombre: campos.nombre.value,
      email: campos.email.value,
      telefono: campos.telefono.value,
    };
    if (editando) cuerpo.version = editando.version;

    ocupado(true);
    const { ok, status, datos } = await pedir(editando ? '/api/personas/' + editando.id : '/api/personas', {
      method: editando ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Cliente-Id': CLIENTE },
      body: JSON.stringify(cuerpo),
    });
    ocupado(false);

    if (editando && status === 404) {
      // Lo borraron mientras se editaba: no hay nada que guardar.
      salirEdicion();
      avisar((datos.errores && datos.errores.general) || 'Este contacto ya no existe.', 'alerta');
      campos.nombre.focus();
      cargarLista(estado.paginaPedida);
      return;
    }

    if (editando && status === 409 && datos.persona) {
      // Otra persona lo cambió antes: se cargan los datos actuales (con su
      // versión) y el usuario decide si vuelve a guardar lo suyo.
      cargarEnFormulario(datos.persona);
      aplicarActualizacion(datos.persona);
      mostrarErrorGeneral(
        (datos.errores && datos.errores.general) ||
          'Otra persona modificó este contacto mientras lo editabas. Se cargaron los datos actuales.'
      );
      campos.nombre.focus();
      return;
    }

    if (!ok) {
      // Errores del servidor (por ejemplo, email repetido). Los datos del
      // formulario no se tocan, así el usuario solo corrige lo que falló.
      const errores = (datos && datos.errores) || { general: 'Ocurrió un error inesperado.' };
      ['email', 'telefono'].forEach((c) => {
        if (errores[c]) {
          duplicados[c] = { valor: campos[c].value, mensaje: errores[c] };
          disponibles[c] = null;
        }
      });
      Object.keys(campos).forEach((c) => mostrarError(c, errores[c]));
      mostrarErrorGeneral(errores.general);
      const primero = Object.keys(campos).find((c) => errores[c]);
      if (primero) campos[primero].focus();
      return;
    }

    if (editando) {
      // Edición guardada: se vuelve al alta y la fila se actualiza en su lugar,
      // sin perder la página ni los filtros.
      salirEdicion();
      avisar('Contacto actualizado');
      aplicarActualizacion(datos.persona);
      enfocarLapiz(datos.persona.id);
      return;
    }

    // Guardado: se limpia el formulario y se vuelve a la primera página sin
    // filtro, para que el registro nuevo aparezca primero en la lista.
    form.reset();
    limpiarMarcas();
    actualizarSugerencia();
    campos.nombre.focus();
    avisar('Contacto guardado');

    conocidos.add(datos.persona.id); // si llega de nuevo por SSE (al reconectar), se ignora
    quitarFiltros();
    await cargarLista(1, datos.persona.id);
  });

  // -------------------------------------------------------------------------
  // 4. Listado
  // -------------------------------------------------------------------------

  // Iniciales para el círculo: "María Núñez" -> "MN".
  function iniciales(nombre) {
    const partes = nombre.trim().split(/\s+/);
    const letras = partes.length > 1 ? partes[0][0] + partes[partes.length - 1][0] : partes[0].slice(0, 2);
    return letras.toUpperCase();
  }

  // Color del círculo derivado del nombre: la misma persona siempre tiene el mismo color.
  function colorDe(texto) {
    let hash = 0;
    for (const letra of texto) hash = (hash * 31 + letra.charCodeAt(0)) % 360;
    return 'hsl(' + hash + ', 55%, 45%)';
  }

  const formatoFecha = new Intl.DateTimeFormat('es-UY', { dateStyle: 'short', timeStyle: 'short' });

  // Crea un elemento con una clase y un texto (siempre con textContent).
  function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
  }

  // Íconos de los botones de cada fila. Son SVG armados con el DOM (sin
  // imágenes externas ni innerHTML) y toman el color del botón (currentColor).
  const SVG = 'http://www.w3.org/2000/svg';
  const ICONOS = {
    // Lápiz
    editar: ['M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z', 'M15 5l4 4'],
    // Papelera
    eliminar: ['M3 6h18', 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6', 'M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2', 'M10 11v6', 'M14 11v6'],
  };

  function crearIcono(nombre) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true'); // el nombre accesible lo da el botón
    svg.setAttribute('focusable', 'false');
    ICONOS[nombre].forEach((d) => {
      const trazo = document.createElementNS(SVG, 'path');
      trazo.setAttribute('d', d);
      svg.append(trazo);
    });
    return svg;
  }

  // Botón de ícono de una fila. El texto ("Editar María Núñez") va en
  // aria-label para los lectores de pantalla y en title para quien pasa el mouse.
  function crearBotonAccion(accion, texto) {
    const boton = crear('button', 'item__accion item__accion--' + accion);
    boton.type = 'button';
    boton.dataset.accion = accion;
    boton.setAttribute('aria-label', texto);
    boton.title = texto;
    boton.append(crearIcono(accion));
    return boton;
  }

  function crearItem(persona, esNuevo) {
    const item = crear('div', 'item' + (esNuevo ? ' item--nuevo' : ''));
    item.dataset.id = persona.id;

    const avatar = crear('div', 'item__avatar', iniciales(persona.nombre));
    avatar.style.background = colorDe(persona.nombre);
    avatar.setAttribute('aria-hidden', 'true');

    const cuerpo = crear('div', 'item__cuerpo');
    cuerpo.append(crear('div', 'item__nombre', persona.nombre));
    cuerpo.append(crear('div', 'item__detalle', persona.email));
    if (persona.telefono) cuerpo.append(crear('div', 'item__detalle', persona.telefono));

    const fecha = new Date(persona.creadoEn);
    const cuando = crear('time', 'item__fecha', formatoFecha.format(fecha));
    cuando.dateTime = persona.creadoEn;

    const acciones = crear('div', 'item__acciones');
    acciones.append(
      crearBotonAccion('editar', 'Editar ' + persona.nombre),
      crearBotonAccion('eliminar', 'Eliminar ' + persona.nombre)
    );

    item.append(avatar, cuerpo, cuando, acciones);
    if (estado.edicion && estado.edicion.id === persona.id) item.classList.add('item--editando');
    return item;
  }

  // Fila en pantalla de un contacto, o null si no está en la página actual.
  function filaDe(id) {
    return Array.from(lista.children).find((fila) => fila.dataset.id === String(id)) || null;
  }

  // Marca la fila del contacto que se edita (y desmarca las demás).
  function marcarFilaEditada() {
    const id = estado.edicion ? String(estado.edicion.id) : null;
    Array.from(lista.children).forEach((fila) => fila.classList.toggle('item--editando', fila.dataset.id === id));
  }

  // Reemplaza una fila por la versión nueva del contacto, en el mismo lugar. Si
  // el foco estaba en uno de sus botones, pasa al mismo botón de la fila nueva.
  function reemplazarFila(persona) {
    const vieja = filaDe(persona.id);
    if (!vieja) return;
    const enfocado = vieja.contains(document.activeElement) ? document.activeElement.dataset.accion : null;
    const nueva = crearItem(persona, false);
    vieja.replaceWith(nueva);
    estado.enPantalla.set(persona.id, persona);
    if (enfocado) {
      const boton = nueva.querySelector('[data-accion="' + enfocado + '"]');
      if (boton) boton.focus();
    }
  }

  // Un contacto cambió (lo guardó esta pestaña u otra). Si está en pantalla y
  // no hay búsqueda de texto, se actualiza la fila en su lugar. Con búsqueda,
  // el cambio puede sacarlo (o meterlo) en los resultados: se recarga la página.
  function aplicarActualizacion(persona) {
    if (filaDe(persona.id) && !estado.busqueda) reemplazarFila(persona);
    else recargarPagina();
  }

  // Botones de las filas: un solo escuchador en la lista (las filas se
  // redibujan seguido y así no hay que engancharlos uno por uno).
  lista.addEventListener('click', (evento) => {
    const boton = evento.target.closest('.item__accion');
    if (!boton || !lista.contains(boton)) return;
    const persona = estado.enPantalla.get(Number(boton.closest('.item').dataset.id));
    if (!persona) return;
    if (boton.dataset.accion === 'editar') entrarEdicion(persona);
    else if (boton.dataset.accion === 'eliminar') pedirConfirmacionEliminar(persona, boton);
  });

  function dibujarLista(respuesta, idNuevo) {
    // Si el foco estaba en un botón de una fila, se recuerda para no perderlo
    // al redibujar (por ejemplo, después de eliminar o de un aviso por SSE).
    const activo = document.activeElement;
    const filaActiva = lista.contains(activo) && activo.dataset.accion ? activo.closest('.item') : null;
    const foco = filaActiva
      ? { id: filaActiva.dataset.id, accion: activo.dataset.accion, indice: Array.from(lista.children).indexOf(filaActiva) }
      : null;

    lista.replaceChildren(...respuesta.items.map((p) => crearItem(p, p.id === idNuevo)));
    estado.enPantalla = new Map(respuesta.items.map((p) => [p.id, p]));

    // El foco vuelve al mismo botón del mismo contacto; si ya no está (lo
    // borraron), al de la fila que quedó en su lugar; con la lista vacía, al buscador.
    if (foco) {
      const fila = filaDe(foco.id) || lista.children[Math.min(foco.indice, lista.children.length - 1)];
      const boton = fila && fila.querySelector('[data-accion="' + foco.accion + '"]');
      (boton || buscar).focus();
    }

    // Si el contacto que se edita vino con una versión más nueva (por ejemplo,
    // después de resincronizar), se avisa igual que con el SSE.
    const editado = estado.edicion && estado.enPantalla.get(estado.edicion.id);
    if (editado && editado.version > versionConocida()) mostrarAvisoEdicion(editado);

    total.textContent = respuesta.total;
    estado.pagina = estado.paginaPedida = respuesta.pagina; // el servidor puede ajustarla
    estado.paginas = respuesta.paginas;
    // En la página 1 sin filtro ya se ve todo lo nuevo: el aviso sobra.
    if (estado.pagina === 1 && !hayFiltros()) ocultarAvisoNuevos();

    if (respuesta.items.length === 0) {
      if (estado.busqueda) listaVacia.textContent = 'No hay resultados para "' + estado.busqueda + '".';
      else if (hayFiltros()) listaVacia.textContent = 'No hay contactos registrados en esas fechas.';
      else listaVacia.textContent = 'Todavía no hay contactos. Cargá el primero.';
      listaVacia.hidden = false;
    } else {
      listaVacia.hidden = true;
    }

    const desde = (respuesta.pagina - 1) * respuesta.porPagina + 1;
    const hasta = (respuesta.pagina - 1) * respuesta.porPagina + respuesta.items.length;
    paginadoInfo.textContent =
      respuesta.total === 0
        ? 'Sin registros'
        : 'Página ' + respuesta.pagina + ' de ' + respuesta.paginas + ' · ' + desde + '–' + hasta + ' de ' + respuesta.total;
    btnAnterior.disabled = respuesta.pagina <= 1;
    btnSiguiente.disabled = respuesta.pagina >= respuesta.paginas;
  }

  async function cargarLista(pagina, idNuevo) {
    const numero = ++estado.pedido;
    estado.paginaPedida = pagina;
    lista.setAttribute('aria-busy', 'true');

    const parametros = new URLSearchParams({ page: pagina });
    if (estado.busqueda) parametros.set('q', estado.busqueda);
    if (estado.rango.desde) parametros.set('desde', estado.rango.desde);
    if (estado.rango.hasta) parametros.set('hasta', estado.rango.hasta);
    const { ok, datos } = await pedir('/api/personas?' + parametros);

    // Si mientras tanto se hizo otro pedido (por ejemplo, se siguió escribiendo
    // en el buscador), esta respuesta ya no sirve y se descarta.
    if (numero !== estado.pedido) return;
    lista.setAttribute('aria-busy', 'false');

    if (!ok) {
      listaVacia.textContent = 'No se pudo cargar el listado. Probá de nuevo en un momento.';
      listaVacia.hidden = false;
      return;
    }
    dibujarLista(datos, idNuevo);
  }

  btnAnterior.addEventListener('click', () => cargarLista(estado.pagina - 1));
  btnSiguiente.addEventListener('click', () => cargarLista(estado.pagina + 1));

  // --- Eliminación -----------------------------------------------------------
  // La papelera abre un <dialog> nativo de confirmación. El borrado viaja con
  // la versión que se ve en pantalla: si otra persona cambió el contacto
  // mientras tanto, el servidor no lo borra y se pide confirmar de nuevo con
  // los datos actuales (así nadie borra algo distinto de lo que vio).
  const dialogo = $('dialogo-eliminar');
  const dialogoNombre = $('dialogo-eliminar-nombre');
  const dialogoError = $('dialogo-eliminar-error');
  const dialogoCancelar = $('dialogo-eliminar-cancelar');
  const dialogoConfirmar = $('dialogo-eliminar-confirmar');

  let aEliminar = null; // { id, version } del contacto del modal abierto
  let abridorDialogo = null; // botón que abrió el modal, para devolverle el foco
  let eliminando = false;

  function mostrarErrorDialogo(mensaje) {
    dialogoError.textContent = mensaje || '';
    dialogoError.hidden = !mensaje;
  }

  function dialogoOcupado(si) {
    eliminando = si;
    dialogoCancelar.disabled = si;
    dialogoConfirmar.disabled = si;
    dialogoConfirmar.textContent = si ? 'Eliminando...' : 'Eliminar';
    dialogo.setAttribute('aria-busy', String(si));
  }

  function pedirConfirmacionEliminar(persona, boton) {
    aEliminar = { id: persona.id, version: persona.version };
    abridorDialogo = boton;
    dialogoNombre.textContent = persona.nombre; // textContent: el nombre nunca se interpreta como HTML
    mostrarErrorDialogo('');
    dialogo.showModal();
    // Foco inicial en Cancelar: un Enter apurado no borra nada.
    dialogoCancelar.focus();
  }

  function cerrarDialogo() {
    if (dialogo.open) dialogo.close();
  }

  // Al cerrar (Cancelar, Esc, clic afuera o después de borrar), el foco vuelve
  // a la papelera que abrió el modal. Si esa fila se redibujó, a la papelera
  // del mismo contacto; si ya no está, a la primera de la lista o al buscador.
  dialogo.addEventListener('close', () => {
    const id = aEliminar && aEliminar.id;
    aEliminar = null;
    let destino = abridorDialogo && abridorDialogo.isConnected ? abridorDialogo : null;
    if (!destino) {
      const fila = filaDe(id);
      destino = (fila && fila.querySelector('.item__accion--eliminar')) || lista.querySelector('.item__accion') || buscar;
    }
    abridorDialogo = null;
    destino.focus();
  });

  // Mientras se está borrando, Esc no cierra: la respuesta decide qué pasa.
  dialogo.addEventListener('cancel', (evento) => {
    if (eliminando) evento.preventDefault();
  });

  // Clic en el fondo oscuro: el relleno está en un contenedor interno, así que
  // el propio <dialog> solo es el destino del clic cuando se toca afuera.
  dialogo.addEventListener('click', (evento) => {
    if (evento.target === dialogo && !eliminando) cerrarDialogo();
  });

  dialogoCancelar.addEventListener('click', cerrarDialogo);

  dialogoConfirmar.addEventListener('click', async () => {
    if (!aEliminar || eliminando) return;
    const { id, version } = aEliminar;
    mostrarErrorDialogo('');
    dialogoOcupado(true);
    const { ok, status, datos } = await pedir('/api/personas/' + id + '?' + new URLSearchParams({ version }), {
      method: 'DELETE',
      headers: { 'X-Cliente-Id': CLIENTE },
    });
    dialogoOcupado(false);
    if (!aEliminar || aEliminar.id !== id) return; // el modal se cerró mientras tanto

    if (ok || status === 404) {
      // Borrado (o ya lo había borrado otro): si era el que se editaba, el
      // formulario vuelve al alta. Se recarga la página con los mismos
      // filtros; si quedó vacía, el servidor devuelve la anterior.
      if (estado.edicion && estado.edicion.id === id) salirEdicion();
      cerrarDialogo();
      if (ok) avisar('Contacto eliminado');
      else avisar('Ese contacto ya había sido eliminado.', 'alerta');
      cargarLista(estado.paginaPedida);
      return;
    }

    if (status === 409 && datos.persona) {
      // Otra persona lo cambió: se muestra cómo quedó y se pide confirmar de
      // nuevo, ahora con la versión actual.
      aEliminar.version = datos.persona.version;
      dialogoNombre.textContent = datos.persona.nombre;
      mostrarErrorDialogo('Otra persona modificó este contacto. Confirmá de nuevo si querés eliminarlo.');
      aplicarActualizacion(datos.persona);
      if (estado.edicion && estado.edicion.id === id && datos.persona.version > versionConocida()) {
        mostrarAvisoEdicion(datos.persona);
      }
      dialogoCancelar.focus();
      return;
    }

    // Límite de intentos, sin conexión u otro error: el modal queda abierto.
    mostrarErrorDialogo((datos.errores && datos.errores.general) || 'Ocurrió un error inesperado.');
    dialogoConfirmar.focus();
  });

  // -------------------------------------------------------------------------
  // 5. Buscador y filtro por fecha
  // -------------------------------------------------------------------------

  function hayFiltros() {
    return Boolean(estado.busqueda || estado.rango.desde || estado.rango.hasta);
  }

  function quitarFiltros() {
    buscar.value = '';
    estado.busqueda = '';
    desde.value = hasta.value = '';
    actualizarFechas();
  }

  // Espera 300 ms desde la última tecla antes de pedir al servidor (debounce),
  // para no hacer un pedido por cada letra.
  let esperaBusqueda;
  buscar.addEventListener('input', () => {
    clearTimeout(esperaBusqueda);
    esperaBusqueda = setTimeout(() => {
      estado.busqueda = buscar.value.trim();
      cargarLista(1);
    }, 300);
  });

  // Fecha "AAAA-MM-DD" de un <input type="date"> al instante en que empieza ese
  // día en la hora local de quien mira, expresado en UTC. Así "hoy" es el hoy
  // de Uruguay y no el de Londres: la base guarda en UTC (3 horas adelante).
  function inicioDelDia(valor, diasDespues) {
    const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
    if (!partes) return null;
    const fecha = new Date(2000, Number(partes[2]) - 1, Number(partes[3]) + diasDespues);
    // setFullYear y no el constructor: new Date(50, ...) daría 1950, no el año 50.
    // Un año así después lo rechaza la validación (menor que 1000).
    fecha.setFullYear(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]) + diasDespues);
    return isNaN(fecha.getTime()) ? null : fecha.toISOString();
  }

  // Lee los dos campos y, si son válidos, aplica el filtro. "Hasta" incluye el
  // día entero: se manda el inicio del día siguiente y el servidor usa "<".
  // Devuelve true si el filtro cambió.
  function actualizarFechas() {
    const valorDesde = desde.value ? inicioDelDia(desde.value, 0) || 'invalida' : null;
    const valorHasta = hasta.value ? inicioDelDia(hasta.value, 1) || 'invalida' : null;
    const rango = V.validarRangoFechas({ desde: valorDesde, hasta: valorHasta });

    errorFechas.textContent = rango.error || '';
    [desde, hasta].forEach((campo) => campo.classList.toggle('is-invalid', Boolean(rango.error)));
    btnLimpiarFechas.hidden = !desde.value && !hasta.value;
    if (rango.error) return false;

    const anterior = estado.rango;
    estado.rango = { desde: valorDesde, hasta: valorHasta };
    return anterior.desde !== valorDesde || anterior.hasta !== valorHasta;
  }

  // Los navegadores no avisan igual: unos disparan "change" al elegir del
  // calendario, otros solo "input" mientras se escribe. Se escuchan los dos; el
  // "input" espera medio segundo para no filtrar con un año a medio escribir.
  let esperaFechas;
  function aplicarFechas() {
    clearTimeout(esperaFechas);
    if (actualizarFechas()) cargarLista(1);
  }
  [desde, hasta].forEach((campo) => {
    campo.addEventListener('change', aplicarFechas);
    campo.addEventListener('input', () => {
      clearTimeout(esperaFechas);
      esperaFechas = setTimeout(aplicarFechas, 500);
    });
  });

  btnLimpiarFechas.addEventListener('click', () => {
    desde.value = hasta.value = '';
    if (actualizarFechas()) cargarLista(1);
    desde.focus();
  });

  // -------------------------------------------------------------------------
  // 6. Tema claro / oscuro
  // -------------------------------------------------------------------------

  const btnTema = $('btn-tema');
  const textoTema = $('btn-tema-texto');

  function aplicarTema(tema) {
    document.documentElement.setAttribute('data-bs-theme', tema);
    textoTema.textContent = tema === 'dark' ? 'Modo claro' : 'Modo oscuro';
  }

  function leerTemaGuardado() {
    try {
      return localStorage.getItem('tema');
    } catch (err) {
      return null; // algunos navegadores bloquean localStorage en modo privado
    }
  }

  const temaInicial =
    leerTemaGuardado() || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  aplicarTema(temaInicial);

  btnTema.addEventListener('click', () => {
    const nuevo = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
    aplicarTema(nuevo);
    try {
      localStorage.setItem('tema', nuevo);
    } catch (err) {
      /* sin localStorage el tema funciona igual, solo no se recuerda */
    }
  });

  // -------------------------------------------------------------------------
  // 7. Aviso flotante
  // -------------------------------------------------------------------------

  const toast = $('toast');
  let esperaToast;
  // tipo 'alerta' para lo que no es un éxito (por ejemplo, el contacto ya no existe).
  function avisar(mensaje, tipo) {
    toast.textContent = mensaje;
    toast.classList.toggle('toast-aviso--alerta', tipo === 'alerta');
    toast.hidden = false;
    clearTimeout(esperaToast);
    esperaToast = setTimeout(() => (toast.hidden = true), tipo === 'alerta' ? 4000 : 2500);
  }

  // -------------------------------------------------------------------------
  // 8. Sincronización en tiempo real (SSE)
  // -------------------------------------------------------------------------

  // Cuando otra persona registra un contacto, el servidor avisa por SSE.
  // - Si estoy en la página 1 y lo nuevo entra en lo que estoy mirando (sin
  //   filtros, o con filtros de texto y fecha que coinciden), la lista se
  //   actualiza sola.
  // - Si estoy en otra página o buscando otra cosa, NO se mueve la lista debajo
  //   mío: aparece un aviso "Hay N contactos nuevos · Ver".
  // Cuando otra persona edita un contacto, si su fila está a la vista se
  // actualiza en su lugar; si es el que estoy editando, se avisa en el
  // formulario en vez de pisar lo que estoy escribiendo.
  const avisoNuevos = $('aviso-nuevos');
  const avisoNuevosTexto = $('aviso-nuevos-texto');
  let nuevos = 0;

  function ocultarAvisoNuevos() {
    nuevos = 0;
    avisoNuevos.hidden = true;
  }

  // Misma idea que la búsqueda del servidor: sin distinguir mayúsculas ni tildes.
  const normalizar = (texto) =>
    String(texto || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // saca las tildes
      .toLowerCase();

  // ¿La persona entra en los filtros que estoy mirando? Mismo criterio que el
  // servidor: texto en nombre, email o teléfono, y fecha en [desde, hasta).
  function coincide(persona) {
    if (estado.busqueda) {
      const buscado = normalizar(estado.busqueda);
      const textos = [persona.nombre, persona.email, persona.telefono];
      if (!textos.some((texto) => normalizar(texto).includes(buscado))) return false;
    }
    const creado = Date.parse(persona.creadoEn);
    if (estado.rango.desde && creado < Date.parse(estado.rango.desde)) return false;
    if (estado.rango.hasta && creado >= Date.parse(estado.rango.hasta)) return false;
    return true;
  }

  // Ids de contactos cuya alta esta pestaña ya conoce: los que dio de alta y los
  // que ya llegaron por SSE. Al reconectar, el servidor puede mandar alguno de
  // nuevo; se ignora. Solo sirve para las altas: un mismo contacto puede llegar
  // muchas veces como "actualizado" y cada vez trae algo nuevo.
  const conocidos = new Set();

  // Si llegan varios avisos seguidos (por ejemplo, al reconectar), la página se
  // vuelve a pedir una sola vez. Se pide la página que se está mirando (o la
  // que se pidió y viene en camino), con los mismos filtros.
  let esperaRecarga;
  let idResaltar;
  function recargarPagina(idNuevo) {
    if (idNuevo !== undefined) idResaltar = idNuevo;
    clearTimeout(esperaRecarga);
    esperaRecarga = setTimeout(() => {
      const resaltar = idResaltar;
      idResaltar = undefined;
      cargarLista(estado.paginaPedida, resaltar);
    }, 150);
  }

  function mostrarAvisoNuevos(texto) {
    avisoNuevosTexto.textContent = texto;
    avisoNuevos.hidden = false;
  }

  function alRecibirPersona(evento) {
    const persona = JSON.parse(evento.data);
    if (conocidos.has(persona.id)) return;
    conocidos.add(persona.id);

    if (estado.paginaPedida === 1 && coincide(persona)) {
      recargarPagina(persona.id);
      return;
    }
    nuevos++;
    mostrarAvisoNuevos(nuevos === 1 ? 'Hay 1 contacto nuevo' : 'Hay ' + nuevos + ' contactos nuevos');
  }

  // Otra pestaña editó un contacto.
  function alActualizarPersona(evento) {
    const persona = JSON.parse(evento.data);

    // Si es el que estoy editando, no se pisa el formulario: se avisa.
    if (estado.edicion && estado.edicion.id === persona.id && persona.version > versionConocida()) {
      mostrarAvisoEdicion(persona);
    }

    // Un reenvío de algo que ya se ve (misma versión o más vieja) no cambia nada.
    const actual = estado.enPantalla.get(persona.id);
    if (actual && actual.version >= persona.version) return;
    aplicarActualizacion(persona);
  }

  // Otra pestaña eliminó un contacto: se recarga la página actual (con los
  // mismos filtros), porque los de las páginas siguientes se corren. Si era el
  // que estaba editando o a punto de borrar, se avisa.
  function alEliminarPersona(evento) {
    const id = Number(JSON.parse(evento.data).id);
    if (estado.edicion && estado.edicion.id === id) {
      salirEdicion();
      avisar('Este contacto fue eliminado por otra persona.', 'alerta');
    }
    if (aEliminar && aEliminar.id === id && !eliminando) {
      cerrarDialogo();
      avisar('Ese contacto ya había sido eliminado.', 'alerta');
    }
    recargarPagina();
  }

  // Se perdieron demasiados mientras estaba desconectado para mandarlos uno por
  // uno: se vuelve a pedir la página actual. Fuera de la página 1, además, se
  // avisa sin número (puede haber altas que no entran en lo que se mira).
  function alResincronizar() {
    recargarPagina();
    if (estado.paginaPedida !== 1) mostrarAvisoNuevos('Hay contactos nuevos');
  }

  $('aviso-nuevos-ver').addEventListener('click', () => {
    quitarFiltros();
    cargarLista(1);
  });

  // Si se corta la conexión, EventSource reconecta solo y le manda al servidor
  // el último id recibido (cabecera Last-Event-ID), y el servidor reenvía lo que
  // se perdió. Si el servidor rechaza la conexión (por ejemplo, reinicio con
  // error), EventSource se da por vencido: ahí se abre una nueva a los 5 s,
  // pasando ese último id a mano.
  //
  // El id de cada mensaje es un texto "<instancia>-<secuencia>" (por ejemplo
  // "k3f9a2bq-17"), no el id de un contacto: se guarda tal cual, sin
  // convertirlo a número. URLSearchParams lo codifica al armar la dirección.
  let ultimoEventoId = null;
  function conectarEventos() {
    const parametros = new URLSearchParams({ cliente: CLIENTE });
    if (ultimoEventoId !== null) parametros.set('ultimo', ultimoEventoId);
    const fuente = new EventSource('/api/personas/eventos?' + parametros);
    const recordarId = (evento) => {
      if (evento.lastEventId) ultimoEventoId = evento.lastEventId;
    };
    // Cada tipo de evento con su función; todos recuerdan el id antes.
    const manejadores = {
      conectado: () => {},
      'persona-creada': alRecibirPersona,
      'persona-actualizada': alActualizarPersona,
      'persona-eliminada': alEliminarPersona,
      resincronizar: alResincronizar,
    };
    Object.keys(manejadores).forEach((tipo) => {
      fuente.addEventListener(tipo, (evento) => {
        recordarId(evento);
        manejadores[tipo](evento);
      });
    });
    fuente.addEventListener('error', () => {
      if (fuente.readyState === EventSource.CLOSED) setTimeout(conectarEventos, 5000);
    });
  }

  if (window.EventSource) conectarEventos();


  // Arranque: se carga la primera página.
  cargarLista(1);
})();
