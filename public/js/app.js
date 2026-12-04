/*
 * JavaScript del navegador: conecta el formulario y el listado con la API.
 *
 * Partes:
 *   1. Referencias a la pantalla y estado
 *   2. Comunicación con la API (Ajax con fetch)
 *   3. Formulario: validación y errores por campo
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
    const { ok, datos } = await pedir('/api/personas/disponibilidad?' + new URLSearchParams({ [campo]: valor }));
    // Si mientras tanto se siguió escribiendo, la respuesta ya no sirve.
    if (!ok || numero !== consultaVigente[campo] || campos[campo].value !== valor) return;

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

  // Mientras se guarda, los campos quedan de solo lectura: si el usuario
  // siguiera escribiendo, lo nuevo se perdería al limpiar el formulario después
  // del guardado. Se usa readOnly y no disabled para que el texto se siga
  // leyendo bien y el foco no salte.
  function ocupado(si) {
    Object.values(campos).forEach((campo) => (campo.readOnly = si));
    $('sugerencia-usar').disabled = si;
    $('sugerencia-ignorar').disabled = si;
    form.setAttribute('aria-busy', String(si));
    btnGuardar.disabled = si;
    btnGuardar.querySelector('.boton-guardar__spinner').hidden = !si;
    btnGuardar.querySelector('.boton-guardar__texto').textContent = si ? 'Guardando...' : 'Guardar contacto';
  }

  form.addEventListener('submit', async (evento) => {
    evento.preventDefault(); // sin esto el navegador recarga la página
    mostrarErrorGeneral('');

    // Se validan los tres campos (no se corta en el primero) para mostrar todos los errores juntos.
    const validos = Object.keys(campos).map(validarCampo);
    if (validos.includes(false)) {
      const primero = Object.keys(campos).find((c) => campos[c].classList.contains('is-invalid'));
      campos[primero].focus();
      return;
    }

    ocupado(true);
    const { ok, datos } = await pedir('/api/personas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Cliente-Id': CLIENTE },
      body: JSON.stringify({
        nombre: campos.nombre.value,
        email: campos.email.value,
        telefono: campos.telefono.value,
      }),
    });
    ocupado(false);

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

    // Guardado: se limpia el formulario y se vuelve a la primera página sin
    // filtro, para que el registro nuevo aparezca primero en la lista.
    form.reset();
    duplicados.email = duplicados.telefono = null;
    disponibles.email = disponibles.telefono = null;
    actualizarSugerencia();
    Object.keys(campos).forEach((c) => {
      mostrarError(c, null);
      campos[c].classList.remove('is-valid');
    });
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

  function crearItem(persona, esNuevo) {
    const item = crear('div', 'item' + (esNuevo ? ' item--nuevo' : ''));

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

    item.append(avatar, cuerpo, cuando);
    return item;
  }

  function dibujarLista(respuesta, idNuevo) {
    lista.replaceChildren(...respuesta.items.map((p) => crearItem(p, p.id === idNuevo)));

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
  function avisar(mensaje) {
    toast.textContent = mensaje;
    toast.hidden = false;
    clearTimeout(esperaToast);
    esperaToast = setTimeout(() => (toast.hidden = true), 2500);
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

  // Ids que esta pestaña ya conoce: los que dio de alta y los que ya llegaron
  // por SSE. Al reconectar, el servidor puede mandar alguno de nuevo; se ignora.
  const conocidos = new Set();

  // Si llegan varios seguidos (por ejemplo, al reconectar), la página 1 se
  // vuelve a pedir una sola vez.
  let esperaRecarga;
  function recargarPrimera(idNuevo) {
    clearTimeout(esperaRecarga);
    esperaRecarga = setTimeout(() => {
      if (estado.paginaPedida === 1) cargarLista(1, idNuevo); // si mientras tanto cambió de página, no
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
      recargarPrimera(persona.id);
      return;
    }
    nuevos++;
    mostrarAvisoNuevos(nuevos === 1 ? 'Hay 1 contacto nuevo' : 'Hay ' + nuevos + ' contactos nuevos');
  }

  // Se perdieron demasiados mientras estaba desconectado para mandarlos uno por
  // uno: en la página 1 se vuelve a pedir; en otra, se avisa sin número.
  function alResincronizar() {
    if (estado.paginaPedida === 1) recargarPrimera();
    else mostrarAvisoNuevos('Hay contactos nuevos');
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
  let ultimoEventoId = null;
  function conectarEventos() {
    const parametros = new URLSearchParams({ cliente: CLIENTE });
    if (ultimoEventoId !== null) parametros.set('ultimo', ultimoEventoId);
    const fuente = new EventSource('/api/personas/eventos?' + parametros);
    const recordarId = (evento) => {
      if (evento.lastEventId) ultimoEventoId = evento.lastEventId;
    };
    fuente.addEventListener('conectado', recordarId);
    fuente.addEventListener('persona-creada', (evento) => {
      recordarId(evento);
      alRecibirPersona(evento);
    });
    fuente.addEventListener('resincronizar', (evento) => {
      recordarId(evento);
      alResincronizar();
    });
    fuente.addEventListener('error', () => {
      if (fuente.readyState === EventSource.CLOSED) setTimeout(conectarEventos, 5000);
    });
  }

  if (window.EventSource) conectarEventos();

  // Arranque: se carga la primera página.
  cargarLista(1);
})();
