/* =========================================================
   TINTA ABIERTA — Lógica de la página
   Es una "aplicación de una sola página": todas las secciones
   se dibujan aquí según la dirección (#/biblioteca, #/obra/...).
   Índice:
   1. Utilidades y seguridad (escapar texto)
   2. Preferencias guardadas (modo nocturno, letra, favoritos…)
   3. Componentes reutilizables (tarjetas)
   4. Vistas (una función por sección)
   5. Enrutador (decide qué vista mostrar)
   6. Arranque
   ========================================================= */
(function () {
  "use strict";

  /* 1. UTILIDADES ---------------------------------------- */

  // SEGURIDAD: todo texto se "escapa" antes de mostrarse, para que
  // nadie pueda inyectar código en la página (ataque XSS).
  function esc(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[c]);
  }
  const $ = (sel, raiz = document) => raiz.querySelector(sel);
  const main = $("#contenido");
  const autorPorId = (id) => AUTORES.find((a) => a.id === id);
  const obraPorId = (id) => OBRAS.find((o) => o.id === id);
  const TIPOS = { poema: "Poema", escrito: "Escrito", frase: "Frase", libro: "Libro" };
  const TIPOS_PLURAL = { poema: "Poemas", escrito: "Escritos y relatos", frase: "Frases y pensamientos", libro: "Libros" };
  const REACCIONES = [
    { id: "conmovio", texto: "Me conmovió" },
    { id: "inspiro", texto: "Me inspiró" },
    { id: "encanta", texto: "Me encanta" }
  ];

  function formatoFecha(iso) {
    return new Date(iso + "T12:00:00").toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric" });
  }
  function formatoNumero(n) {
    return n >= 1000 ? (n / 1000).toFixed(1).replace(".", ",").replace(",0", "") + " mil" : String(n);
  }
  function textoCompleto(obra) {
    return obra.tipo === "libro" ? obra.capitulos.map((c) => c.texto).join(" ") : obra.texto;
  }
  // Tiempo de lectura: unas 200 palabras por minuto
  function minutosLectura(texto) {
    return Math.max(1, Math.round(texto.trim().split(/\s+/).length / 200));
  }
  function avisar(mensaje) {
    const aviso = $("#aviso");
    aviso.textContent = mensaje;
    aviso.classList.add("visible");
    clearTimeout(avisar.t);
    avisar.t = setTimeout(() => aviso.classList.remove("visible"), 2600);
  }
  async function copiar(texto, mensaje) {
    try { await navigator.clipboard.writeText(texto); avisar(mensaje); }
    catch { avisar("No se pudo copiar. Selecciona el texto y usa Ctrl+C."); }
  }

  /* 2. PREFERENCIAS (guardadas solo en este navegador) ---- */
  const almacen = {
    leer(clave, inicial) {
      try { return JSON.parse(localStorage.getItem("ta_" + clave)) ?? inicial; } catch { return inicial; }
    },
    guardar(clave, valor) {
      try { localStorage.setItem("ta_" + clave, JSON.stringify(valor)); } catch { /* modo privado */ }
    }
  };
  const ajustes = almacen.leer("ajustes", { nocturno: null, letra: 16 });
  let favoritos = almacen.leer("favoritos", []);
  let siguiendo = almacen.leer("siguiendo", []);
  let misReacciones = almacen.leer("reacciones", {});
  let progreso = almacen.leer("progreso", {});

  function aplicarAjustes() {
    // Si el usuario nunca eligió, se respeta la preferencia de su sistema
    const nocturno = ajustes.nocturno ?? window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.classList.toggle("nocturno", nocturno);
    document.documentElement.style.setProperty("--letra", ajustes.letra + "px");
    const boton = $("#modo");
    boton.textContent = nocturno ? "☀" : "☾";
    boton.setAttribute("aria-pressed", String(nocturno));
    boton.setAttribute("aria-label", nocturno ? "Cambiar a modo claro" : "Cambiar a modo de lectura nocturna");
  }
  $("#modo").addEventListener("click", () => {
    ajustes.nocturno = !document.documentElement.classList.contains("nocturno");
    almacen.guardar("ajustes", ajustes); aplicarAjustes();
  });
  $("#letra-mas").addEventListener("click", () => {
    ajustes.letra = Math.min(22, ajustes.letra + 1); almacen.guardar("ajustes", ajustes); aplicarAjustes();
    avisar("Tamaño de letra: " + ajustes.letra);
  });
  $("#letra-menos").addEventListener("click", () => {
    ajustes.letra = Math.max(13, ajustes.letra - 1); almacen.guardar("ajustes", ajustes); aplicarAjustes();
    avisar("Tamaño de letra: " + ajustes.letra);
  });

  // Menú en celulares
  const botonMenu = $("#boton-menu"), menu = $("#menu");
  botonMenu.addEventListener("click", () => {
    const abierto = menu.classList.toggle("abierto");
    botonMenu.setAttribute("aria-expanded", String(abierto));
  });

  // Aviso de almacenamiento
  if (!almacen.leer("aviso_ok", false)) $("#cookies").hidden = false;
  $("#cookies-ok").addEventListener("click", () => { almacen.guardar("aviso_ok", true); $("#cookies").hidden = true; });

  /* 3. COMPONENTES --------------------------------------- */
  function tarjetaObra(obra) {
    const autor = autorPorId(obra.autor);
    const extracto = obra.tipo === "libro" ? obra.descripcion : obra.texto.split("\n")[0];
    const etiquetaTipo = obra.coleccion && typeof COLECCIONES !== "undefined" && COLECCIONES[obra.coleccion]
      ? `${COLECCIONES[obra.coleccion].nombre} · ${TIPOS[obra.tipo]}`
      : obra.tipo !== "libro" ? TIPOS[obra.tipo]
      : obra.formato === "verso" ? `Poemario · ${obra.capitulos.length} poemas` : `Libro · ${obra.capitulos.length} capítulos`;
    return `
      <article class="tarjeta revelar">
        <a href="#/obra/${esc(obra.id)}">
          <div class="tarjeta__portada ${esc(obra.color)}" aria-hidden="true">${esNueva(obra) ? '<span class="sello sello--portada">Nuevo</span>' : ""}${esc(etiquetaTipo)}</div>
          <div class="tarjeta__cuerpo">
            <h3>${esc(obra.titulo)}</h3>
            <p class="tarjeta__extracto">«${esc(extracto.length > 110 ? extracto.slice(0, 110).trim() + "…" : extracto)}»</p>
            <p class="tarjeta__meta"><span>${esc(autor.nombre)}</span><span>${minutosLectura(textoCompleto(obra))} min${obra.lecturas ? " · " + formatoNumero(obra.lecturas) + " lecturas" : ""}</span></p>
          </div>
        </a>
      </article>`;
  }
  function tarjetaAutor(autor) {
    const obras = OBRAS.filter((o) => o.autor === autor.id).length;
    return `
      <article class="tarjeta tarjeta-autor revelar">
        <div class="autor-fila">
          <div class="avatar ${esc(autor.color)}" aria-hidden="true">${esc(autor.iniciales)}</div>
          <div>
            <h3><a href="#/autor/${esc(autor.id)}">${esc(autor.nombre)}</a></h3>
            <p class="suave" style="margin:0">${esc(autor.generos)} · ${obras} ${obras === 1 ? "obra" : "obras"}</p>
          </div>
        </div>
        <p style="margin-top:1rem">${esc(autor.bio.length > 140 ? autor.bio.slice(0, 140) + "…" : autor.bio)}</p>
      </article>`;
  }
  const rejillaObras = (lista) => lista.length
    ? `<div class="rejilla">${lista.map(tarjetaObra).join("")}</div>`
    : `<div class="vacio">No encontramos obras con esos filtros.</div>`;

  /* 4. VISTAS -------------------------------------------- */

  // ---------- INICIO ----------
  function vistaInicio(params) {
    const dia = Math.floor(Date.now() / 86400000);
    const indice = (dia + Number(params.get("frase") || 0)) % FRASES_DIA.length;
    const frase = FRASES_DIA[indice];
    // Si existe el poemario del fundador, la portada muestra su primer poema
    const poemario = obraPorId("desde-que-te-fuiste");
    const destacado = poemario
      ? { id: poemario.id + "?cap=1", autor: poemario.autor, titulo: poemario.capitulos[0].titulo, texto: poemario.capitulos[0].texto, origen: poemario.titulo }
      : OBRAS.find((o) => o.tipo !== "libro");
    const pestana = params.get("ver") || "destacadas";
    // Las obras de una colección (p. ej. «Versos al mundo») van en su propio espacio
    const generales = OBRAS.filter((o) => !o.coleccion);
    const colecciones = (typeof COLECCIONES === "undefined" ? [] : Object.keys(COLECCIONES))
      .map((id) => ({ id, ...COLECCIONES[id], obras: OBRAS.filter((o) => o.coleccion === id).sort((a, b) => b.fecha.localeCompare(a.fecha)) }))
      .filter((c) => c.obras.length);
    const ordenes = {
      destacadas: [...generales].sort((a, b) => (b.reacciones.encanta + b.reacciones.conmovio) - (a.reacciones.encanta + a.reacciones.conmovio)),
      recientes: [...generales].sort((a, b) => b.fecha.localeCompare(a.fecha)),
      leidas: [...generales].sort((a, b) => b.lecturas - a.lecturas)
    };
    const lista = (ordenes[pestana] || ordenes.destacadas).slice(0, 4);
    const fundador = autorPorId("heberto-chang");
    const delMes = AUTORES.find((a) => a.autorDelMes);
    // Pestañas y categorías solo tienen sentido cuando hay varias obras
    const variasObras = generales.length > 3;
    const categoriasConObras = Object.keys(TIPOS_PLURAL).filter((t) => OBRAS.some((o) => o.tipo === t));
    const pest = (id, texto) =>
      `<a href="#/?ver=${id}" ${pestana === id ? 'aria-current="page"' : ""}>${texto}</a>`;

    return `
      <div class="contenedor">
        <section class="portada" aria-labelledby="frase-titulo">
          <div class="revelar">
            <p class="antetitulo" id="frase-titulo">Frase del día</p>
            <blockquote class="frase-dia">“${esc(frase.texto)}”</blockquote>
            <p class="frase-autor">— ${esc(frase.autor)}</p>
            <div class="grupo-botones" style="margin-top:2rem">
              <a class="boton boton--tinta" href="#/biblioteca">Lee</a>
              <a class="boton boton--vino" href="#/publicar">Escribe</a>
              <a class="boton" href="#/estanteria">Mi estantería</a>
              <a class="boton boton--oro" href="#/?frase=${Number(params.get("frase") || 0) + 1}">Otra frase ↻</a>
            </div>
          </div>
          ${destacado ? `<article class="hoja revelar">
            <p class="antetitulo">${destacado.origen ? "Del poemario «" + esc(destacado.origen) + "»" : "Poema destacado"}</p>
            <h2><a href="#/obra/${destacado.id}">${esc(destacado.titulo)}</a></h2>
            <p class="suave">${esc(autorPorId(destacado.autor).nombre)} · ${minutosLectura(destacado.texto)} min de lectura</p>
            <p class="verso">${esc(destacado.texto.split("\n\n")[0])}</p>
            <a href="#/obra/${destacado.id}" class="boton" style="margin-top:.5rem">Seguir leyendo</a>
          </article>` : ""}
        </section>
      </div>
      <div class="ornamento" aria-hidden="true"><span>❦</span></div>

      <section class="seccion contenedor" aria-labelledby="obras-titulo">
        <div class="encabezado-seccion">
          <h2 id="obras-titulo">${variasObras ? "Obras para leer hoy" : "Obras publicadas"}</h2>
          <div class="grupo-botones">
            ${variasObras ? `<nav class="pestanas" style="margin:0" aria-label="Ordenar obras">
              ${pest("destacadas", "Destacadas")}${pest("recientes", "Más recientes")}${pest("leidas", "Más leídas")}
            </nav>` : ""}
            <button type="button" class="boton boton--oro" data-accion="sorprendeme">✦ Sorpréndeme</button>
          </div>
        </div>
        ${rejillaObras(lista)}
        ${colecciones.map((c) => `
        <div class="coleccion" aria-labelledby="col-${c.id}">
          <div class="encabezado-seccion">
            <div>
              <p class="antetitulo">Un espacio aparte</p>
              <h3 id="col-${c.id}" class="coleccion__titulo">${esc(c.nombre)}</h3>
              <p class="suave" style="margin:0">${esc(c.descripcion)}</p>
            </div>
            ${c.obras.length > 4 ? `<a class="boton" href="#/biblioteca?coleccion=${c.id}">Ver todo</a>` : ""}
          </div>
          ${rejillaObras(c.obras.slice(0, 4))}
        </div>`).join("")}
        ${categoriasConObras.length < 2 ? "" : `<div class="categorias">
          ${categoriasConObras.map((t) => `
            <a class="categoria" href="#/biblioteca?tipo=${t}">
              <strong>${TIPOS_PLURAL[t]}</strong>
              <span class="suave">${((n) => n + (n === 1 ? " obra" : " obras"))(OBRAS.filter((o) => o.tipo === t).length)}</span>
            </a>`).join("")}
        </div>`}
      </section>

      <section class="seccion seccion--papel" aria-label="Autores">
        <div class="contenedor dos-columnas">
          <div>
            <p class="antetitulo">Autor fundador</p>
            <div class="autor-fila" style="margin-bottom:1.2rem">
              <div class="avatar ${fundador.color}" aria-hidden="true">${fundador.iniciales}</div>
              <div><h2 style="margin:0">${esc(fundador.nombre)}</h2><p class="suave" style="margin:0">Fundador de Reencuentros del destino</p></div>
            </div>
            <blockquote class="cita-fundador">${esc(fundador.bio)}</blockquote>
            <p style="margin-top:1.2rem"><a href="#/autor/heberto-chang"><strong>Conoce su espacio →</strong></a></p>
          </div>
          ${delMes ? `<div class="hoja">
            <p class="antetitulo">Autor del mes</p>
            <div class="autor-fila">
              <div class="avatar ${delMes.color}" aria-hidden="true">${delMes.iniciales}</div>
              <div><h3 style="margin:0">${esc(delMes.nombre)}</h3><p class="suave" style="margin:0">${esc(delMes.generos)}</p></div>
            </div>
            <p style="margin-top:1rem;font-family:var(--serif-texto)">${esc(delMes.bio)}</p>
            <div class="grupo-botones">${botonSeguir(delMes.id)}<a class="boton" href="#/autor/${delMes.id}">Ver perfil</a></div>
          </div>` : `<div class="hoja">
            <p class="antetitulo">Tu voz también cabe aquí</p>
            <h3 style="font-size:1.6rem">¿Escribes poemas, relatos o frases?</h3>
            <p style="font-family:var(--serif-texto);font-size:1.05rem">Esta página está abierta a nuevas voces. Envía tu obra y, si encaja con el espíritu de la página, la publicaremos con tu nombre. Tú conservas todos los derechos.</p>
            <a class="boton boton--vino" href="#/publicar">Envía tu obra</a>
          </div>`}
</div>
        </div>
      </section>

      <section class="seccion contenedor dos-columnas" aria-label="Verso de la semana y encuesta" style="align-items:start">
        ${bloqueVersoSemana()}
        ${bloqueEncuesta()}
      </section>

      <section class="seccion seccion--papel" aria-labelledby="tablon-titulo">
        <div class="contenedor">
          <div class="encabezado-seccion">
            <h2 id="tablon-titulo">Tablón de anuncios</h2>
            <a class="boton" href="#/novedades">Ver todas las novedades</a>
          </div>
          <div class="rejilla">${entradasTablon().slice(0, 3).map(entradaTablon).join("")}</div>
        </div>
      </section>

      <section class="seccion contenedor dos-columnas" aria-label="Aprende y retos">
        <div>
          <h2>Rincón didáctico</h2>
          <p class="suave">Aprende mientras lees: géneros, recursos y consejos.</p>
          <div class="ficha" style="margin-bottom:1rem">
            <h3>Recurso de la semana: ${esc(APRENDE.recursos[2].nombre)}</h3>
            <p class="ejemplo">${esc(APRENDE.recursos[2].ejemplo)}</p>
          </div>
          <a class="boton" href="#/aprende">Ir al Rincón didáctico</a>
        </div>
        <div class="reto">
          <p class="antetitulo">Reto del mes · ${esc(RETO.mes || "")}</p>
          <h3 style="font-size:1.8rem">${esc(RETO.tema || RETO.enunciado)}</h3>
          ${RETO.palabra ? `<p>Palabra del mes: <strong class="palabra-mes">${esc(RETO.palabra)}</strong> · ${esc(textoPlazo())}</p>` : ""}
          <p>Envía tu texto: los mejores aparecerán en la página con tu nombre.</p>
          <a class="boton" href="#/aprende/retos">Participar en el reto</a>
        </div>
      </section>

      <section class="llamado">
        <div class="contenedor angosto">
          <h2>Toda palabra merece un lector.</h2>
          <p>¿Escribes? Envíanos tu poema, relato o frase. Si encaja con el espíritu de Reencuentros del destino, lo publicaremos con tu nombre, y tú conservas todos los derechos.</p>
          <div class="grupo-botones" style="justify-content:center">
            <a class="boton boton--oro2" href="#/publicar">Envía tu obra</a>
            <a class="boton" href="#/biblioteca">Explorar la biblioteca</a>
          </div>
        </div>
      </section>`;
  }

  // ---------- BIBLIOTECA (búsqueda y filtros) ----------
  function vistaBiblioteca(params) {
    const q = (params.get("q") || "").trim().toLowerCase();
    const tipo = params.get("tipo") || "";
    const autor = params.get("autor") || "";
    const etiqueta = params.get("etiqueta") || "";
    const coleccion = params.get("coleccion") || "";
    const listaColecciones = typeof COLECCIONES === "undefined" ? {} : COLECCIONES;
    const orden = params.get("orden") || "recientes";
    const todasEtiquetas = [...new Set(OBRAS.flatMap((o) => o.etiquetas))].sort();

    // Quita tildes para que "poesia" encuentre "poesía"
    const normal = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    let lista = OBRAS.filter((o) =>
      (!tipo || o.tipo === tipo) && (!autor || o.autor === autor) &&
      (!etiqueta || o.etiquetas.includes(etiqueta)) && (!coleccion || o.coleccion === coleccion) &&
      (!q || normal([o.titulo, o.descripcion, textoCompleto(o), autorPorId(o.autor).nombre, o.etiquetas.join(" ")].join(" ")).includes(normal(q))));
    if (orden === "populares") lista.sort((a, b) => b.lecturas - a.lecturas);
    else if (orden === "antiguas") lista.sort((a, b) => a.fecha.localeCompare(b.fecha));
    else lista.sort((a, b) => b.fecha.localeCompare(a.fecha));

    const opcion = (valor, texto, actual) => `<option value="${esc(valor)}" ${valor === actual ? "selected" : ""}>${esc(texto)}</option>`;
    return `
      <section class="seccion contenedor">
        <h1>Biblioteca</h1>
        <p class="suave">Poemas, escritos, frases y libros de toda la comunidad.</p>
        <form class="filtros" id="form-filtros" role="search">
          <div class="campo"><label for="f-q">Buscar</label><input id="f-q" name="q" type="search" value="${esc(params.get("q") || "")}" placeholder="Título, autor, palabra…"></div>
          <div class="campo"><label for="f-tipo">Categoría</label><select id="f-tipo" name="tipo">${opcion("", "Todas", tipo)}${Object.keys(TIPOS_PLURAL).map((t) => opcion(t, TIPOS_PLURAL[t], tipo)).join("")}</select></div>
          <div class="campo"><label for="f-autor">Autor</label><select id="f-autor" name="autor">${opcion("", "Todos", autor)}${AUTORES.map((a) => opcion(a.id, a.nombre, autor)).join("")}</select></div>
          <div class="campo"><label for="f-etiqueta">Etiqueta</label><select id="f-etiqueta" name="etiqueta">${opcion("", "Todas", etiqueta)}${todasEtiquetas.map((e) => opcion(e, e, etiqueta)).join("")}</select></div>
          ${Object.keys(listaColecciones).length ? `<div class="campo"><label for="f-coleccion">Espacio</label><select id="f-coleccion" name="coleccion">${opcion("", "Todos", coleccion)}${Object.keys(listaColecciones).map((c) => opcion(c, listaColecciones[c].nombre, coleccion)).join("")}</select></div>` : ""}
          <div class="campo"><label for="f-orden">Ordenar por</label><select id="f-orden" name="orden">${opcion("recientes", "Más recientes", orden)}${opcion("populares", "Más leídas", orden)}${opcion("antiguas", "Más antiguas", orden)}</select></div>
        </form>
        <p class="suave" aria-live="polite">${lista.length} ${lista.length === 1 ? "obra encontrada" : "obras encontradas"}</p>
        ${rejillaObras(lista)}
      </section>`;
  }
  function activarFiltros() {
    const form = $("#form-filtros");
    if (!form) return;
    const aplicar = () => {
      const datos = new URLSearchParams();
      new FormData(form).forEach((v, k) => { if (v) datos.set(k, v); });
      const destino = "#/biblioteca" + (datos.toString() ? "?" + datos : "");
      if (location.hash !== destino) { history.replaceState(null, "", destino); render(true); }
    };
    form.addEventListener("change", aplicar);
    form.addEventListener("submit", (e) => { e.preventDefault(); aplicar(); });
    let t; $("#f-q").addEventListener("input", () => { clearTimeout(t); t = setTimeout(aplicar, 350); });
  }

  // ---------- LECTOR DE OBRAS ----------
  function vistaObra(id, params) {
    const obra = obraPorId(id);
    if (!obra) return vista404();
    const autor = autorPorId(obra.autor);
    const esLibro = obra.tipo === "libro";
    const total = esLibro ? obra.capitulos.length : 1;
    const cap = esLibro ? Math.min(Math.max(Number(params.get("cap") || 1), 1), total) : 1;
    const texto = esLibro ? obra.capitulos[cap - 1].texto : obra.texto;
    const guardado = progreso[obra.id];
    const enFavoritos = favoritos.includes(obra.id);
    const miReaccion = misReacciones[obra.id];
    const url = location.href.split("#")[0] + "#/obra/" + obra.id;
    const nombreCap = obra.formato === "verso" ? "Poema" : "Capítulo";

    let cuerpo;
    if (esLibro && obra.formato === "verso") cuerpo = `<div class="lector__texto">${esc(texto)}</div>`;
    else if (obra.tipo === "frase") cuerpo = `<blockquote class="lector__texto lector__texto--frase">“${esc(texto)}”</blockquote>`;
    else if (obra.tipo === "poema") cuerpo = `<div class="lector__texto">${esc(texto)}</div>`;
    else cuerpo = `<div class="lector__texto lector__texto--prosa">${texto.split("\n\n").map((p) => `<p>${esc(p)}</p>`).join("")}</div>`;

    return `
      <article class="lector contenedor angosto" id="lector" data-obra="${esc(obra.id)}" data-cap="${cap}">
        ${esLibro && guardado && guardado.cap !== cap && !params.get("cap") ? `
          <div class="continuar"><span>Te quedaste en «<strong>${esc(obra.capitulos[guardado.cap - 1].titulo)}</strong>».</span>
          <a class="boton boton--vino" href="#/obra/${esc(obra.id)}?cap=${guardado.cap}">Continuar leyendo</a></div>` : ""}
        <div class="lector__portada ${esc(obra.color)}" role="img" aria-label="Ilustración de portada de ${esc(obra.titulo)}">${obra.formato === "verso" ? "Poemario" : obra.coleccion && typeof COLECCIONES !== "undefined" && COLECCIONES[obra.coleccion] ? esc(COLECCIONES[obra.coleccion].nombre + " · " + TIPOS[obra.tipo]) : esc(TIPOS[obra.tipo])}</div>
        <p class="antetitulo"><a href="#/biblioteca?tipo=${obra.tipo}">${esc(TIPOS_PLURAL[obra.tipo])}</a>${obra.coleccion && typeof COLECCIONES !== "undefined" && COLECCIONES[obra.coleccion] ? ` · <a href="#/biblioteca?coleccion=${esc(obra.coleccion)}">${esc(COLECCIONES[obra.coleccion].nombre)}</a>` : ""}</p>
        <h1 class="lector__titulo">${esc(obra.titulo)}</h1>
        <p class="lector__meta">
          <span>Por <a href="#/autor/${autor.id}"><strong>${esc(autor.nombre)}</strong></a></span>
          <span>${formatoFecha(obra.fecha)}</span>
          <span>${minutosLectura(texto)} min de lectura</span>
          ${obra.lecturas ? `<span>${formatoNumero(obra.lecturas)} lecturas</span>` : ""}
        </p>
        ${obra.descripcion ? `<p class="suave" style="font-style:italic">${esc(obra.descripcion)}</p>` : ""}

        <div class="herramientas" role="toolbar" aria-label="Herramientas de lectura">
          <button type="button" class="boton" data-accion="favorito" aria-pressed="${enFavoritos}">${enFavoritos ? "★ En mi estantería" : "☆ Guardar en mi estantería"}</button>
          <button type="button" class="boton" data-accion="compartir" data-url="${esc(url)}" data-titulo="${esc(obra.titulo)}">Compartir</button>
          <button type="button" class="boton" data-accion="copiar-frase" data-autor="${esc(autor.nombre)}">Copiar frase seleccionada</button>
        </div>

        ${esLibro ? `
          <details class="capitulos" ${cap === 1 && !guardado ? "open" : ""}>
            <summary>Índice · ${obra.formato === "verso" ? "Poema" : "Capítulo"} ${cap} de ${total}</summary>
            ${indiceCapitulos(obra, cap)}
          </details>
          ${obra.capitulos[cap - 1].parte ? `<p class="antetitulo">${esc(obra.capitulos[cap - 1].parte)}</p>` : ""}
          <h2>${esc(obra.capitulos[cap - 1].titulo)}</h2>` : ""}

        ${cuerpo}

        ${esLibro ? `
          <nav class="navegacion-capitulos" aria-label="Capítulos">
            ${cap > 1 ? `<a class="boton" href="#/obra/${esc(obra.id)}?cap=${cap - 1}">← ${nombreCap} anterior</a>` : "<span></span>"}
            ${cap < total ? `<a class="boton boton--vino" href="#/obra/${esc(obra.id)}?cap=${cap + 1}">${nombreCap} siguiente →</a>` : `<span class="suave">Fin ${obra.formato === "verso" ? "del poemario" : "de los capítulos publicados"}</span>`}
          </nav>` : ""}

        <section aria-label="Reacciones">
          <h2 style="font-size:1.3rem;margin-top:2.5rem">¿Qué te hizo sentir?</h2>
          <div class="reacciones">
            ${REACCIONES.map((r) => {
              const n = obra.reacciones[r.id] + (miReaccion === r.id ? 1 : 0);
              return `<button type="button" class="boton" data-accion="reaccion" data-reaccion="${r.id}" aria-pressed="${miReaccion === r.id}">${r.texto} · ${n}</button>`;
            }).join("")}
          </div>
        </section>

        ${seccionComentarios(obra, miReaccion)}

        <p class="derechos">© ${new Date(obra.fecha).getFullYear()} ${esc(autor.nombre)}. Todos los derechos reservados. El autor conserva los derechos de esta obra; no se permite copiarla sin su permiso.
          <a href="#/acerca/contacto?reporte=${esc(obra.id)}">Reportar contenido inapropiado</a></p>
      </article>`;
  }

  // Índice de un libro; si los capítulos tienen "parte", se agrupan por partes
  function indiceCapitulos(obra, cap) {
    const enlace = (c, i) => `<li><a href="#/obra/${esc(obra.id)}?cap=${i + 1}" ${i + 1 === cap ? 'aria-current="page"' : ""}>${esc(c.titulo)}</a></li>`;
    if (!obra.capitulos.some((c) => c.parte)) return `<ol>${obra.capitulos.map(enlace).join("")}</ol>`;
    const grupos = [];
    obra.capitulos.forEach((c, i) => {
      if (!grupos.length || grupos[grupos.length - 1].parte !== c.parte) grupos.push({ parte: c.parte, inicio: i + 1, items: [] });
      grupos[grupos.length - 1].items.push(enlace(c, i));
    });
    return grupos.map((g) => `<p class="capitulos__parte">${esc(g.parte)}</p><ol start="${g.inicio}">${g.items.join("")}</ol>`).join("");
  }

  // Barra de progreso y punto guardado del lector
  function actualizarProgreso() {
    const lector = $("#lector");
    const barra = $("#barra-progreso");
    if (!lector) { barra.style.width = "0"; return; }
    const caja = lector.getBoundingClientRect();
    const recorrido = caja.height - window.innerHeight;
    const pct = recorrido > 0 ? Math.min(100, Math.max(0, (-caja.top / recorrido) * 100)) : 100;
    barra.style.width = pct + "%";
    const obra = obraPorId(lector.dataset.obra);
    if (obra && obra.tipo === "libro") {
      progreso[obra.id] = { cap: Number(lector.dataset.cap), pct: Math.round(pct) };
      clearTimeout(actualizarProgreso.t);
      actualizarProgreso.t = setTimeout(() => almacen.guardar("progreso", progreso), 400);
    }
  }
  window.addEventListener("scroll", actualizarProgreso, { passive: true });

  // ---------- AUTORES ----------
  function botonSeguir(id) {
    const sigue = siguiendo.includes(id);
    return `<button type="button" class="boton" data-accion="seguir" data-autor="${esc(id)}" aria-pressed="${sigue}">${sigue ? "Siguiendo ✓" : "Seguir autor"}</button>`;
  }
  function vistaAutores() {
    const fundador = autorPorId("heberto-chang");
    return `
      <section class="seccion contenedor">
        <h1>Autores</h1>
        <p class="suave">Las voces que dan vida a Reencuentros del destino.</p>
        <div class="hoja" style="margin:2rem 0">
          <p class="antetitulo">Autor fundador</p>
          <div class="autor-fila">
            <div class="avatar avatar--grande ${fundador.color}" aria-hidden="true">${fundador.iniciales}</div>
            <div><h2><a href="#/autor/${fundador.id}">${esc(fundador.nombre)}</a></h2>
            <blockquote class="cita-fundador">${esc(fundador.bio)}</blockquote></div>
          </div>
        </div>
        ${AUTORES.some((a) => !a.fundador)
          ? `<div class="rejilla">${AUTORES.filter((a) => !a.fundador).map(tarjetaAutor).join("")}</div>`
          : `<div class="vacio">Pronto se sumarán nuevas voces. ¿Quieres que tu obra aparezca aquí? <a href="#/publicar"><strong>Envía tu obra</strong></a>.</div>`}
        <div id="autores-registrados"></div>
      </section>`;
  }
  function vistaAutor(id) {
    const autor = autorPorId(id);
    if (!autor) return vista404();
    const obras = OBRAS.filter((o) => o.autor === id);
    return `
      <section class="seccion contenedor">
        <div class="autor-fila" style="align-items:flex-start;flex-wrap:wrap">
          <div class="avatar avatar--grande ${esc(autor.color)}" aria-hidden="true">${esc(autor.iniciales)}</div>
          <div style="flex:1;min-width:260px">
            ${autor.fundador ? `<p class="antetitulo">Autor fundador de Reencuentros del destino</p>` : ""}
            <h1>${esc(autor.nombre)}</h1>
            <p class="suave">${esc(autor.generos)} · ${obras.length} ${obras.length === 1 ? "obra" : "obras"}</p>
            <p>${autor.insignias.map((i) => `<span class="insignia">✦ ${esc(i)}</span>`).join(" ")}</p>
            ${autor.fundador ? `<blockquote class="cita-fundador">${esc(autor.bio)}</blockquote>` : `<p style="font-family:var(--serif-texto);font-size:1.1rem">${esc(autor.bio)}</p>`}
            <div class="grupo-botones" style="margin-top:1rem">${botonSeguir(autor.id)}</div>
          </div>
        </div>
        <div class="ornamento" aria-hidden="true"><span>❦</span></div>
        <h2>Obras publicadas</h2>
        ${obras.length ? rejillaObras(obras) : `<div class="vacio">${autor.fundador ? "Muy pronto aquí aparecerán las obras de Heberto." : "Este autor aún no ha publicado obras."}</div>`}
      </section>`;
  }

  // ---------- APRENDE ----------
  function vistaAprende(sub) {
    const secciones = { generos: "Géneros literarios", recursos: "Recursos literarios", consejos: "Consejos", glosario: "Glosario", retos: "Retos de escritura" };
    sub = secciones[sub] ? sub : "generos";
    let contenido = "";
    if (sub === "generos") contenido = `<div class="rejilla">${APRENDE.generos.map((g) => `
      <div class="ficha revelar"><h3>${esc(g.nombre)}</h3><p>${esc(g.texto)}</p><p class="ejemplo">Consejo: ${esc(g.consejo)}</p></div>`).join("")}</div>`;
    if (sub === "recursos") contenido = `<div class="rejilla">${APRENDE.recursos.map((r) => `
      <div class="ficha revelar"><h3>${esc(r.nombre)}</h3><p>${esc(r.texto)}</p><p class="ejemplo">Ejemplo: ${esc(r.ejemplo)}</p></div>`).join("")}</div>`;
    if (sub === "consejos") contenido = `<ol class="angosto" style="font-family:var(--serif-texto);font-size:1.1rem;line-height:1.9">${APRENDE.consejos.map((c) => `<li>${esc(c)}</li>`).join("")}</ol>`;
    if (sub === "glosario") contenido = `<dl class="glosario angosto">${APRENDE.glosario.map((g) => `<dt>${esc(g.termino)}</dt><dd>${esc(g.def)}</dd>`).join("")}</dl>`;
    if (sub === "retos") contenido = `
      <div class="reto angosto">
        <p class="antetitulo">Reto del mes · ${esc(RETO.mes || "")} · ${esc(textoPlazo())}</p>
        <h2>${esc(RETO.tema || "")}</h2>
        ${RETO.palabra ? `<p>Palabra del mes: <strong class="palabra-mes">${esc(RETO.palabra)}</strong></p>` : ""}
        <p style="font-family:var(--serif-texto);font-size:1.15rem">${esc(RETO.enunciado)}</p>
        <ul>${RETO.reglas.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
        ${RETO.fechaLimite ? `<p>Fecha límite: <strong>${formatoFecha(RETO.fechaLimite)}</strong>. Las mejores participaciones aparecerán en la página, con el nombre de su autor.</p>` : ""}
        <a class="boton" href="#/publicar?tipo=Participación en el reto">Enviar mi participación</a>
      </div>
      <div class="angosto" style="margin-top:2.5rem">
        <h2>Participaciones publicadas</h2>
        ${(RETO.participaciones || []).length ? RETO.participaciones.map((p) => `
          <article class="ficha" style="margin-bottom:1rem"><h3>${esc(p.titulo)}</h3><div class="lector__texto" style="font-size:1.05rem">${esc(p.texto)}</div><p class="suave">— ${esc(p.nombre)}</p></article>`).join("")
          : `<div class="vacio">Aún no hay participaciones publicadas este mes. ¡La tuya puede ser la primera!</div>`}
      </div>`;
    return `
      <section class="seccion contenedor">
        <h1>Rincón didáctico</h1>
        <p class="suave">Aprende, practica y descubre nuevas formas de escribir y leer.</p>
        <nav class="pestanas" aria-label="Secciones de Aprende">
          ${Object.keys(secciones).map((k) => `<a href="#/aprende/${k}" ${k === sub ? 'aria-current="page"' : ""}>${secciones[k]}</a>`).join("")}
        </nav>
        ${contenido}
      </section>`;
  }

  // ---------- ENVÍA TU OBRA ----------
  // Los textos se envían por correo a Heberto, que revisa y publica.
  function vistaPublicar(params) {
    const tipo = params.get("tipo") || "";
    const opcion = (v, t) => `<option value="${v}" ${v === tipo ? "selected" : ""}>${t}</option>`;
    return `
      <section class="seccion contenedor angosto">
        <h1>Envía tu obra</h1>
        <p style="font-family:var(--serif-texto);font-size:1.15rem">¿Escribes poemas, relatos o frases? Compártelos con Reencuentros del destino. Leemos cada envío con cariño y, si encaja con el espíritu de la página, lo publicamos con tu nombre.</p>
        <ul>
          <li><strong>Tú conservas todos los derechos</strong> de tu obra. Puedes pedir que la retiremos cuando quieras.</li>
          <li>Envía solo textos <strong>escritos por ti</strong>.</li>
          <li>Te avisaremos por correo cuando esté publicada.</li>
        </ul>
        <form class="formulario" id="form-obra" novalidate style="margin-top:2rem">
          <div class="campo"><label for="o-nombre">Tu nombre (como quieres que aparezca)</label><input id="o-nombre" required maxlength="60" autocomplete="name"></div>
          <div class="campo"><label for="o-correo">Tu correo</label><input id="o-correo" type="email" required maxlength="120" autocomplete="email"></div>
          <div class="campo"><label for="o-titulo">Título de la obra</label><input id="o-titulo" required maxlength="120"></div>
          <div class="campo"><label for="o-tipo">Categoría</label><select id="o-tipo">${opcion("Poema", "Poema")}${opcion("Escrito o relato", "Escrito o relato")}${opcion("Frase o pensamiento", "Frase o pensamiento")}${opcion("Participación en el reto", "Participación en el reto")}</select></div>
          <div class="campo"><label for="o-texto">Tu texto</label><textarea id="o-texto" required maxlength="6000" style="min-height:260px;font-family:var(--serif-texto)"></textarea><p class="ayuda">Respeta tus saltos de verso: los conservaremos tal cual.</p></div>
          <div class="campo"><label for="o-bio">Unas líneas sobre ti (opcional)</label><textarea id="o-bio" maxlength="400" style="min-height:90px"></textarea></div>
          <label style="display:flex;gap:.6rem;align-items:flex-start"><input type="checkbox" id="o-autoria" style="min-height:auto;margin-top:.3rem"> <span>Confirmo que soy el autor o la autora de este texto y acepto las <a href="#/acerca/normas">normas</a> y los <a href="#/acerca/terminos">términos de uso</a>.</span></label>
          <p class="error" id="o-error" role="alert"></p>
          <div class="grupo-botones">
            <button class="boton boton--vino" type="submit">Enviar por correo</button>
            <button class="boton" type="button" id="o-copiar">Copiar mi envío</button>
          </div>
          <p class="ayuda">«Enviar por correo» abre tu programa de correo con todo listo. Si no se abre, pulsa «Copiar mi envío» y pégalo en un correo a <strong>${esc(CONFIG.correoContacto)}</strong>.</p>
        </form>
      </section>`;
  }
  function activarEnvioObra() {
    const form = $("#form-obra");
    if (!form) return;
    const v = (id) => $("#" + id).value.trim();
    // Revisa los campos y arma el texto del correo
    function preparar() {
      const error = $("#o-error");
      if (v("o-nombre").length < 2) { error.textContent = "Escribe tu nombre."; return null; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v("o-correo"))) { error.textContent = "Escribe un correo válido."; return null; }
      if (!v("o-titulo")) { error.textContent = "Ponle un título a tu obra."; return null; }
      if (v("o-texto").length < 10) { error.textContent = "Escribe o pega tu texto."; return null; }
      if (!$("#o-autoria").checked) { error.textContent = "Confirma que eres el autor del texto."; return null; }
      error.textContent = "";
      return {
        asunto: `Envío para Reencuentros del destino: ${v("o-titulo")}`,
        cuerpo: `Nombre: ${v("o-nombre")}\nCorreo: ${v("o-correo")}\nCategoría: ${$("#o-tipo").value}\nTítulo: ${v("o-titulo")}\n\n${$("#o-texto").value.trim()}\n\n---\nSobre mí: ${v("o-bio") || "(sin datos)"}\n\nConfirmo que soy el autor de este texto.`
      };
    }
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const envio = preparar();
      if (envio) location.href = `mailto:${CONFIG.correoContacto}?subject=${encodeURIComponent(envio.asunto)}&body=${encodeURIComponent(envio.cuerpo)}`;
    });
    $("#o-copiar").addEventListener("click", () => {
      const envio = preparar();
      if (envio) copiar(`Para: ${CONFIG.correoContacto}\nAsunto: ${envio.asunto}\n\n${envio.cuerpo}`, "Envío copiado. Pégalo en un correo.");
    });
  }

  // ---------- MI ESTANTERÍA ----------
  function vistaEstanteria() {
    const guardadas = favoritos.map(obraPorId).filter(Boolean);
    const enCurso = Object.keys(progreso).map(obraPorId).filter(Boolean);
    return `
      <section class="seccion contenedor">
        <h1>Mi estantería</h1>
        <p class="suave">Tus obras guardadas y lecturas en curso (se guardan en este navegador).</p>
        ${enCurso.length ? `<h2>Seguir leyendo</h2><div class="rejilla" style="margin-bottom:2.5rem">${enCurso.map((o) => `
          <div class="ficha"><h3><a href="#/obra/${esc(o.id)}?cap=${progreso[o.id].cap}">${esc(o.titulo)}</a></h3>
          <p class="suave" style="margin:0">${esc(o.capitulos[progreso[o.id].cap - 1].titulo)} · ${progreso[o.id].cap} de ${o.capitulos.length}</p></div>`).join("")}</div>` : ""}
        <h2>Guardadas</h2>
        ${guardadas.length ? rejillaObras(guardadas) : `<div class="vacio">Aún no guardas obras. Usa «☆ Guardar en mi estantería» mientras lees.</div>`}
      </section>`;
  }

  // ---------- ACERCA DE / CONTACTO / LEGALES ----------
  function vistaAcerca(sub, params) {
    const secciones = { historia: "Historia", normas: "Normas", contacto: "Contacto", privacidad: "Privacidad", terminos: "Términos de uso" };
    sub = secciones[sub] ? sub : "historia";
    const fundador = autorPorId("heberto-chang");
    const paginas = {
      historia: `
        <h2>Nuestra historia</h2>
        <p>Reencuentros del destino nació como un espacio de convivencia entre autores y lectores: un lugar para leer, aprender y comentar buena literatura, y donde cualquiera puede publicar su obra.</p>
        <blockquote class="cita-fundador">Soy Heberto Chang, un escritor principiante que ama la escritura. Creé este espacio para apreciar el arte que hay detrás de cada palabra.</blockquote>
        <p style="margin-top:1rem"><a href="#/autor/${fundador.id}"><strong>Conoce a Heberto Chang →</strong></a></p>
        <h2>Nuestro propósito</h2>
        <p>Que cada palabra encuentre a su lector. Que quien empieza a escribir se sienta acompañado, y que quien lee descubra voces nuevas.</p>`,
      normas: `
        <h2>Normas de la comunidad</h2>
        <ol>
          <li><strong>Respeto ante todo.</strong> Critica la obra, nunca a la persona.</li>
          <li><strong>Envía solo lo tuyo.</strong> No publicamos textos ajenos ni plagios.</li>
          <li><strong>Comentarios constructivos.</strong> Di qué te gustó y qué mejorarías.</li>
          <li><strong>Nada de odio, acoso ni spam.</strong></li>
          <li><strong>Contenido sensible:</strong> avisa al inicio si tu obra trata temas delicados.</li>
          <li><strong>Comenta con respeto:</strong> las reacciones, los comentarios y las continuaciones del verso deben ser amables con los autores y con los demás lectores.</li>
          <li><strong>Reporta</strong> lo que incumpla estas normas desde el formulario de contacto; lo revisaremos.</li>
        </ol>`,
      contacto: `
        <h2>${params.get("reporte") ? "Reportar contenido" : "Contacto"}</h2>
        <p>${params.get("reporte") ? "Cuéntanos qué incumple las normas. Revisaremos tu reporte lo antes posible." : "¿Dudas, sugerencias o propuestas? Escríbenos."}</p>
        <form class="formulario" id="form-contacto" novalidate>
          <div class="campo"><label for="c-nombre">Nombre</label><input id="c-nombre" name="nombre" required maxlength="80" autocomplete="name"></div>
          <div class="campo"><label for="c-correo">Correo electrónico</label><input id="c-correo" name="correo" type="email" required maxlength="120" autocomplete="email"></div>
          <div class="campo"><label for="c-asunto">Asunto</label><input id="c-asunto" name="asunto" maxlength="120" value="${params.get("reporte") ? "Reporte: " + esc(params.get("reporte")) : ""}"></div>
          <div class="campo"><label for="c-mensaje">Mensaje</label><textarea id="c-mensaje" name="mensaje" required maxlength="2000"></textarea></div>
          <p class="suave" id="c-error" role="alert"></p>
          <button class="boton boton--vino" type="submit">Enviar mensaje</button>
        </form>
        <p class="suave" style="margin-top:1rem">Por ahora el formulario abre tu programa de correo (si no se abre, escribe a ${esc(CONFIG.correoContacto)}).</p>`,
      privacidad: `
        <div class="texto-legal">
          <h2>Política de privacidad</h2>
          <p><em>Borrador para adaptar antes del lanzamiento.</em></p>
          <p><strong>Qué guardamos:</strong> Reencuentros del destino no tiene cuentas de usuario. Tus preferencias (modo nocturno, tamaño de letra, favoritos, autores seguidos y progreso de lectura) se guardan solo en tu navegador, mediante almacenamiento local, y puedes borrarlas limpiando los datos del sitio.</p>
          <p><strong>Cookies:</strong> no usamos cookies de publicidad ni de seguimiento. Las fuentes tipográficas se cargan desde Google Fonts.</p>
          <p><strong>Si nos escribes o envías una obra:</strong> usaremos tu nombre y tu correo solo para responderte y, si lo publicamos, para firmar tu obra con tu nombre. Nunca compartiremos ni venderemos tus datos. Puedes pedir que borremos tus mensajes o retiremos tu obra cuando quieras.</p>
          <p><strong>Comentarios, votos y continuaciones:</strong> se envían por correo desde tu propio programa de correo. Solo publicamos tu nombre y tu texto si marcas la casilla de permiso; tu dirección de correo nunca se publica. Puedes pedir que retiremos tu comentario cuando quieras. Tu voto en la encuesta y las obras nuevas que ya viste se recuerdan solo en este navegador.</p>
          <p><strong>Contacto:</strong> para cualquier asunto de privacidad, usa el formulario de contacto.</p>
        </div>`,
      terminos: `
        <div class="texto-legal">
          <h2>Términos de uso</h2>
          <p><em>Borrador para adaptar antes del lanzamiento.</em></p>
          <h2>Derechos de autor</h2>
          <p>Cada autor conserva todos los derechos sobre su obra. Al enviarla a Reencuentros del destino, solo nos autorizas a publicarla en esta página con tu nombre. Puedes pedir que la retiremos cuando quieras.</p>
          <h2>Uso aceptable</h2>
          <p>Los envíos deben respetar las normas de la comunidad. Podemos no publicar o retirar el contenido que las incumpla.</p>
          <h2>Responsabilidad</h2>
          <p>Las opiniones expresadas en las obras son de sus autores.</p>
        </div>`

    };
    return `
      <section class="seccion contenedor angosto">
        <h1>Acerca de Reencuentros del destino</h1>
        <nav class="pestanas" aria-label="Secciones de Acerca de">
          ${Object.keys(secciones).map((k) => `<a href="#/acerca/${k}" ${k === sub ? 'aria-current="page"' : ""}>${secciones[k]}</a>`).join("")}
        </nav>
        ${paginas[sub]}
      </section>`;
  }
  function activarContacto() {
    const form = $("#form-contacto");
    if (!form) return;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(form));
      const error = $("#c-error");
      if (!d.nombre.trim() || !d.mensaje.trim()) { error.textContent = "Completa tu nombre y el mensaje."; return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.correo)) { error.textContent = "Escribe un correo válido."; return; }
      error.textContent = "";
      const cuerpo = `Nombre: ${d.nombre}\nCorreo: ${d.correo}\n\n${d.mensaje}`;
      location.href = `mailto:${CONFIG.correoContacto}?subject=${encodeURIComponent(d.asunto || "Mensaje desde Reencuentros del destino")}&body=${encodeURIComponent(cuerpo)}`;
    });
  }

  function vista404() {
    return `<section class="seccion contenedor angosto"><h1>Página no encontrada</h1>
      <p>Esta página se perdió entre los estantes.</p><a class="boton" href="#/">Volver al inicio</a></section>`;
  }


  /* 4b. COMUNIDAD -----------------------------------------
     Novedades, aviso de obra nueva, verso de la semana, reto del mes,
     encuesta y espacio de lectores. Todo lo que envían los lectores llega
     por correo a Heberto, que decide qué se publica en js/datos.js. */
  const hoyISO = () => new Date().toISOString().slice(0, 10);
  const diasEntre = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
  // Una obra es "nueva" durante sus primeros 14 días
  const esNueva = (obra) => diasEntre(obra.fecha, hoyISO()) <= 14 && diasEntre(obra.fecha, hoyISO()) >= 0;
  let obrasVistas = almacen.leer("obras_vistas", []);
  let misVotos = almacen.leer("votos", {});
  const datos = {
    novedades: typeof NOVEDADES !== "undefined" ? NOVEDADES : [],
    verso: typeof VERSO_SEMANA !== "undefined" ? VERSO_SEMANA : null,
    encuesta: typeof ENCUESTA !== "undefined" ? ENCUESTA : null,
    comentarios: typeof COMENTARIOS !== "undefined" ? COMENTARIOS : [],
    lectorDelMes: typeof LECTOR_DEL_MES !== "undefined" ? LECTOR_DEL_MES : null
  };

  // Tablón: anuncios escritos a mano + una entrada automática por cada obra publicada
  function entradasTablon() {
    const obras = OBRAS.map((o) => ({
      fecha: o.fecha, obra: true,
      titulo: `Nueva obra: «${o.titulo}»`,
      texto: `${autorPorId(o.autor).nombre} publicó ${o.tipo === "libro" ? (o.formato === "verso" ? "un poemario" : "un libro") : o.tipo === "poema" ? "un poema" : o.tipo === "frase" ? "una frase" : "un escrito"}. ${o.descripcion || ""}`,
      enlace: "#/obra/" + o.id, textoEnlace: "Leer ahora"
    }));
    // Con la misma fecha, las obras nuevas van primero
    return [...obras, ...datos.novedades].sort((a, b) => b.fecha.localeCompare(a.fecha));
  }
  function entradaTablon(e) {
    return `
      <article class="anuncio revelar">
        <p class="anuncio__fecha"><time datetime="${esc(e.fecha)}">${formatoFecha(e.fecha)}</time>${e.obra ? ' · <span class="sello sello--claro">Obra nueva</span>' : ""}</p>
        <h3>${esc(e.titulo)}</h3>
        <p>${esc(e.texto)}</p>
        ${e.enlace ? `<a class="boton" href="${esc(e.enlace)}">${esc(e.textoEnlace || "Ver más")}</a>` : ""}
      </article>`;
  }
  function vistaNovedades() {
    const entradas = entradasTablon();
    return `
      <section class="seccion contenedor angosto">
        <h1>Tablón de anuncios</h1>
        <p class="suave">Las novedades de Reencuentros del destino, de la más reciente a la más antigua.</p>
        <div class="tablon">${entradas.length ? entradas.map(entradaTablon).join("") : `<div class="vacio">Aún no hay anuncios.</div>`}</div>
      </section>`;
  }

  // Aviso de obra nueva: aparece arriba mientras el lector no la haya visto
  function actualizarAvisoObra(seccion, partes) {
    const caja = $("#aviso-obra");
    if (!caja) return;
    if (seccion === "obra" && partes[1] && !obrasVistas.includes(partes[1])) {
      obrasVistas = [...obrasVistas, partes[1]];
      almacen.guardar("obras_vistas", obrasVistas);
    }
    const nueva = [...OBRAS].sort((a, b) => b.fecha.localeCompare(a.fecha)).find((o) => esNueva(o) && !obrasVistas.includes(o.id));
    if (!nueva) { caja.hidden = true; caja.innerHTML = ""; return; }
    caja.innerHTML = `
      <div class="contenedor aviso-obra__fila">
        <p><span class="sello">Obra nueva</span> <strong>«${esc(nueva.titulo)}»</strong> de ${esc(autorPorId(nueva.autor).nombre)}</p>
        <div class="grupo-botones">
          <a class="boton boton--vino" href="#/obra/${esc(nueva.id)}">Leer ahora</a>
          <button type="button" class="boton-icono" data-accion="cerrar-aviso-obra" data-obra="${esc(nueva.id)}" aria-label="Cerrar aviso">×</button>
        </div>
      </div>`;
    caja.hidden = false;
  }

  /* Formularios que se envían por correo. campos: [{ nombre, etiqueta, tipo, requerido, max, opciones, valor, ayuda }] */
  function formularioCorreo({ id, asunto, campos, boton, permiso, despues }) {
    const campo = (c) => {
      const req = c.requerido ? "required" : "";
      const fid = `${id}-${c.nombre}`;
      if (c.tipo === "textarea") return `<div class="campo"><label for="${fid}">${esc(c.etiqueta)}</label><textarea id="${fid}" name="${c.nombre}" data-etiqueta="${esc(c.etiqueta)}" maxlength="${c.max || 1500}" ${req} style="min-height:${c.alto || 120}px;font-family:var(--serif-texto)">${esc(c.valor || "")}</textarea>${c.ayuda ? `<p class="ayuda">${esc(c.ayuda)}</p>` : ""}</div>`;
      if (c.tipo === "select") return `<div class="campo"><label for="${fid}">${esc(c.etiqueta)}</label><select id="${fid}" name="${c.nombre}" data-etiqueta="${esc(c.etiqueta)}" ${req}>${c.opciones.map((o) => `<option value="${esc(o.valor)}" ${o.valor === c.valor ? "selected" : ""}>${esc(o.texto)}</option>`).join("")}</select></div>`;
      if (c.tipo === "radio") return `<fieldset class="opciones-voto"><legend>${esc(c.etiqueta)}</legend>${c.opciones.map((o, i) => `
        <label class="opcion-voto"><input type="radio" name="${c.nombre}" value="${esc(o.valor)}" data-etiqueta="${esc(c.etiqueta)}" ${i === 0 && c.requerido ? "required" : ""}> <span>${esc(o.texto)}</span></label>`).join("")}</fieldset>`;
      return `<div class="campo"><label for="${fid}">${esc(c.etiqueta)}</label><input id="${fid}" name="${c.nombre}" data-etiqueta="${esc(c.etiqueta)}" maxlength="${c.max || 80}" ${req} ${c.nombre === "nombre" ? 'autocomplete="name"' : ""}></div>`;
    };
    return `
      <form class="formulario formulario--correo" id="${id}" data-envio="correo" data-asunto="${esc(asunto)}" ${despues ? `data-despues="${esc(despues)}"` : ""} novalidate>
        ${campos.map(campo).join("")}
        ${permiso ? `<label class="permiso"><input type="checkbox" name="permiso" required> <span>${esc(permiso)}</span></label>` : ""}
        <p class="error" role="alert"></p>
        <div class="grupo-botones">
          <button class="boton boton--vino" type="submit">${esc(boton || "Enviar por correo")}</button>
          <button class="boton" type="button" data-accion="copiar-envio">Copiar</button>
        </div>
        <p class="ayuda">Se abrirá tu programa de correo con el mensaje listo para <strong>${esc(CONFIG.correoContacto)}</strong>. Si no se abre, pulsa «Copiar» y pégalo en un correo.</p>
      </form>`;
  }
  // Revisa el formulario y arma el correo; devuelve null si falta algo
  function prepararEnvio(form) {
    const error = $(".error", form);
    const lineas = [];
    for (const el of form.querySelectorAll("[name]")) {
      if (el.type === "radio" && !el.checked) continue;
      if (el.name === "permiso") continue;
      const valor = el.value.trim();
      const requerido = el.required || (el.type === "radio" && form.querySelector(`[name="${el.name}"][required]`));
      if (requerido && !valor) { error.textContent = `Completa: ${el.dataset.etiqueta}.`; el.focus(); return null; }
      if (valor) lineas.push(`${el.dataset.etiqueta}: ${el.tagName === "SELECT" ? el.options[el.selectedIndex].text : el.type === "radio" ? el.parentElement.textContent.trim() : valor}`);
    }
    if (form.querySelector('[type="radio"][required]') && !form.querySelector('[type="radio"]:checked')) {
      error.textContent = "Elige una opción."; return null;
    }
    const permiso = form.querySelector('[name="permiso"]');
    if (permiso && !permiso.checked) { error.textContent = "Marca la casilla de permiso para enviar."; return null; }
    if (permiso) lineas.push("Doy permiso para publicar mi nombre y mi texto en Reencuentros del destino.");
    error.textContent = "";
    return { asunto: form.dataset.asunto, cuerpo: lineas.join("\n\n") };
  }
  document.addEventListener("submit", (e) => {
    const form = e.target.closest('[data-envio="correo"]');
    if (!form) return;
    e.preventDefault();
    const envio = prepararEnvio(form);
    if (!envio) return;
    location.href = `mailto:${CONFIG.correoContacto}?subject=${encodeURIComponent(envio.asunto)}&body=${encodeURIComponent(envio.cuerpo)}`;
    if (form.dataset.despues === "voto") registrarVoto(form);
  });
  function registrarVoto(form) {
    const marcada = form.querySelector('[type="radio"]:checked');
    if (!marcada || !datos.encuesta) return;
    misVotos[datos.encuesta.id] = marcada.value;
    almacen.guardar("votos", misVotos);
    setTimeout(() => render(true), 400);
  }

  // Verso de la semana (portada)
  function bloqueVersoSemana() {
    const v = datos.verso;
    if (!v) return "";
    const autor = autorPorId(v.autor);
    const obra = v.obra && obraPorId(v.obra);
    return `
      <div class="hoja verso-semana">
        <p class="antetitulo">Verso de la semana · ${esc(v.semana)}</p>
        <blockquote class="verso-semana__verso">${esc(v.verso)}</blockquote>
        <p class="suave">— ${esc(autor ? autor.nombre : "")}${obra ? `, en <a href="#/obra/${esc(obra.id)}${v.cap ? "?cap=" + v.cap : ""}">${esc(obra.tipo === "libro" && v.cap ? obra.capitulos[v.cap - 1].titulo : obra.titulo)}</a>` : ""}</p>
        <h3 style="margin-top:1.5rem">¿Cómo seguirías este verso?</h3>
        <p>Escribe dos o tres versos que lo continúen. Las continuaciones más bonitas aparecerán aquí, con tu nombre.</p>
        ${v.continuaciones.length ? `<div class="continuaciones">${v.continuaciones.slice(-3).map((c) => `
          <figure class="continuacion"><blockquote>${esc(c.texto)}</blockquote><figcaption>— ${esc(c.nombre)}</figcaption></figure>`).join("")}</div>` : ""}
        <details class="desplegable">
          <summary class="boton">Continuar el verso</summary>
          ${formularioCorreo({
            id: "form-verso", asunto: "Continuación del verso de la semana",
            boton: "Enviar mi continuación",
            campos: [
              { nombre: "nombre", etiqueta: "Tu nombre", requerido: true, max: 60 },
              { nombre: "versos", etiqueta: "Tus versos", tipo: "textarea", requerido: true, max: 600 }
            ],
            permiso: "Acepto que mi nombre y mis versos se publiquen en la página si son elegidos."
          })}
        </details>
      </div>`;
  }

  // Encuesta
  function bloqueEncuesta() {
    const en = datos.encuesta;
    if (!en) return "";
    const total = en.opciones.reduce((n, o) => n + (o.votos || 0), 0);
    const cerrada = en.cierre && hoyISO() > en.cierre;
    const miVoto = misVotos[en.id];
    const resultados = total ? `
      <div class="resultados" aria-label="Resultados">
        ${en.opciones.map((o) => {
          const pct = Math.round(((o.votos || 0) / total) * 100);
          return `<div class="resultado"><div class="resultado__fila"><span>${esc(o.texto)}${miVoto === o.id ? " · tu voto" : ""}</span><strong>${pct}%</strong></div><div class="resultado__barra"><span style="width:${pct}%"></span></div></div>`;
        }).join("")}
        <p class="ayuda">${total} ${total === 1 ? "voto contado" : "votos contados"}. Los resultados se actualizan cuando Heberto cuenta los votos que llegan por correo.</p>
      </div>` : "";
    let cuerpo;
    if (cerrada) cuerpo = `<p><strong>La encuesta ya cerró.</strong> ¡Gracias por participar!</p>`;
    else if (miVoto) cuerpo = `<p><strong>¡Gracias por votar!</strong> Elegiste «${esc((en.opciones.find((o) => o.id === miVoto) || {}).texto || "")}». Si no llegaste a enviar el correo, puedes <button type="button" class="enlace" data-accion="votar-de-nuevo">votar de nuevo</button>.</p>`;
    else cuerpo = formularioCorreo({
      id: "form-encuesta", asunto: `Voto en la encuesta: ${en.pregunta}`, boton: "Enviar mi voto", despues: "voto",
      campos: [{ nombre: "voto", etiqueta: "Mi voto", tipo: "radio", requerido: true, opciones: en.opciones.map((o) => ({ valor: o.id, texto: o.texto })) },
               { nombre: "nombre", etiqueta: "Tu nombre (opcional)", max: 60 }]
    });
    return `
      <div class="hoja encuesta">
        <p class="antetitulo">Encuesta${en.cierre && !cerrada ? " · cierra el " + formatoFecha(en.cierre) : ""}</p>
        <h3 style="font-size:1.6rem">${esc(en.pregunta)}</h3>
        ${cuerpo}
        ${resultados}
      </div>`;
  }

  // Reto del mes
  function textoPlazo() {
    if (!RETO.fechaLimite) return "";
    const d = diasEntre(hoyISO(), RETO.fechaLimite);
    return d < 0 ? "Reto cerrado" : d === 0 ? "Último día" : `Quedan ${d} ${d === 1 ? "día" : "días"}`;
  }

  // Comentarios publicados de una obra, del más antiguo al más nuevo
  const comentariosDe = (id) => datos.comentarios.filter((c) => c.obra === id).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const nombreReaccion = (id) => (REACCIONES.find((r) => r.id === id) || {}).texto || "";
  function tarjetaComentario(c, sello) {
    return `
      <figure class="comentario">
        ${sello ? `<span class="sello sello--claro">${esc(sello)}</span>` : ""}
        ${c.texto ? `<blockquote>${esc(c.texto)}</blockquote>` : ""}
        <figcaption><strong>${esc(c.nombre)}</strong>${c.reaccion ? " · " + esc(nombreReaccion(c.reaccion)) : ""} · <time datetime="${esc(c.fecha)}">${formatoFecha(c.fecha)}</time>${c.obraTitulo ? ` · en <a href="#/obra/${esc(c.obra)}">${esc(c.obraTitulo)}</a>` : ""}</figcaption>
      </figure>`;
  }
  function seccionComentarios(obra, miReaccion) {
    const lista = comentariosDe(obra.id);
    const primeraReaccion = lista[0];
    const primerComentario = lista.find((c) => c.texto);
    return `
      <section class="comentarios" aria-labelledby="titulo-comentarios">
        <h2 id="titulo-comentarios" style="font-size:1.3rem;margin-top:2.5rem">Lo que dicen los lectores</h2>
        ${lista.length ? lista.map((c) => tarjetaComentario(c, c === primeraReaccion ? "Primera reacción" : c === primerComentario ? "Primer comentario" : "")).join("")
          : `<p class="suave">Todavía nadie ha comentado esta obra. <strong>¡Sé la primera reacción!</strong></p>`}
        <details class="desplegable">
          <summary class="boton">Dejar mi reacción o comentario</summary>
          ${formularioCorreo({
            id: "form-comentario", asunto: `Comentario sobre «${obra.titulo}»`, boton: "Enviar por correo",
            campos: [
              { nombre: "nombre", etiqueta: "Tu nombre", requerido: true, max: 60 },
              { nombre: "reaccion", etiqueta: "¿Qué te hizo sentir?", tipo: "select", valor: miReaccion || "conmovio", opciones: REACCIONES.map((r) => ({ valor: r.id, texto: r.texto })) },
              { nombre: "comentario", etiqueta: "Tu comentario (opcional)", tipo: "textarea", max: 1000 }
            ],
            permiso: "Acepto que mi nombre y mi comentario se publiquen en la página. Mi correo no se publicará."
          })}
        </details>
      </section>`;
  }

  // Espacio de lectores
  function vistaLectores() {
    const conTitulo = (c) => ({ ...c, obraTitulo: (obraPorId(c.obra) || {}).titulo });
    const primeras = OBRAS.map((o) => comentariosDe(o.id)[0]).filter(Boolean).map(conTitulo);
    const primerosComentarios = OBRAS.map((o) => comentariosDe(o.id).find((c) => c.texto)).filter(Boolean).map(conTitulo);
    const recientes = [...datos.comentarios].sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 6).map(conTitulo);
    const l = datos.lectorDelMes;
    return `
      <section class="seccion contenedor">
        <h1>Espacio de lectores</h1>
        <p class="suave" style="max-width:60ch">Este rincón es de quienes leen. Reacciona y comenta desde cada obra (botón «Dejar mi reacción o comentario»): los mensajes llegan a Heberto y los que tengan tu permiso se publican aquí.</p>

        <div class="dos-columnas" style="margin-top:2rem;align-items:start">
          <div class="hoja lector-mes">
            <p class="antetitulo">Mejor lector del mes</p>
            ${l ? `<div class="autor-fila"><div class="avatar color-oro" aria-hidden="true">${esc(l.nombre.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase())}</div>
                <div><h2 style="margin:0">${esc(l.nombre)}</h2><p class="suave" style="margin:0">${esc(l.mes)}</p></div></div>
                <p style="margin-top:1rem;font-family:var(--serif-texto)">${esc(l.motivo)}</p>`
              : `<h2 style="font-size:1.5rem">¡Este lugar puede ser tuyo!</h2>
                <p style="font-family:var(--serif-texto)">Cada mes reconoceremos al lector que más acompañe la página: quien comente, continúe el verso de la semana, vote en la encuesta o participe en el reto.</p>`}
          </div>
          ${bloqueEncuesta()}
        </div>

        <h2 style="margin-top:3rem">Primeras reacciones</h2>
        <p class="suave">El primer lector que reaccionó a cada obra.</p>
        ${primeras.length ? `<div class="rejilla-comentarios">${primeras.map((c) => tarjetaComentario(c, "Primera reacción")).join("")}</div>`
          : `<div class="vacio">Aún no hay reacciones publicadas. <a href="#/biblioteca"><strong>Elige una obra</strong></a> y sé el primero.</div>`}

        <h2 style="margin-top:3rem">Primeros comentarios</h2>
        <p class="suave">El primer comentario escrito sobre cada obra.</p>
        ${primerosComentarios.length ? `<div class="rejilla-comentarios">${primerosComentarios.map((c) => tarjetaComentario(c, "Primer comentario")).join("")}</div>`
          : `<div class="vacio">Aún no hay comentarios publicados. ¡El primero puede ser el tuyo!</div>`}

        ${recientes.length > 2 ? `<h2 style="margin-top:3rem">Comentarios recientes</h2><div class="rejilla-comentarios">${recientes.map((c) => tarjetaComentario(c)).join("")}</div>` : ""}

        <div class="dos-columnas" style="margin-top:3rem;align-items:start">
          ${bloqueVersoSemana()}
          <div class="reto">
            <p class="antetitulo">Reto del mes · ${esc(RETO.mes || "")}</p>
            <h2 style="font-size:1.8rem">${esc(RETO.tema || RETO.enunciado)}</h2>
            ${RETO.palabra ? `<p>Palabra del mes: <strong class="palabra-mes">${esc(RETO.palabra)}</strong></p>` : ""}
            <p>${esc(textoPlazo())}</p>
            <a class="boton" href="#/aprende/retos">Ver el reto</a>
          </div>
        </div>
      </section>`;
  }

  /* Acciones de botones (un solo "escuchador" para toda la página) */
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-accion]");
    if (!b) return;
    const accion = b.dataset.accion;
    const lector = $("#lector");
    if (accion === "sorprendeme") {
      const obra = OBRAS[Math.floor(Math.random() * OBRAS.length)];
      const cap = obra.tipo === "libro" ? "?cap=" + (1 + Math.floor(Math.random() * obra.capitulos.length)) : "";
      location.hash = "#/obra/" + obra.id + cap;
    }
    if (accion === "favorito" && lector) {
      const id = lector.dataset.obra;
      favoritos = favoritos.includes(id) ? favoritos.filter((x) => x !== id) : [...favoritos, id];
      almacen.guardar("favoritos", favoritos);
      avisar(favoritos.includes(id) ? "Guardada en tu estantería" : "Quitada de tu estantería");
      render(true);
    }
    if (accion === "reaccion" && lector) {
      const id = lector.dataset.obra;
      misReacciones[id] = misReacciones[id] === b.dataset.reaccion ? undefined : b.dataset.reaccion;
      almacen.guardar("reacciones", misReacciones);
      render(true);
    }
    if (accion === "seguir") {
      const id = b.dataset.autor;
      siguiendo = siguiendo.includes(id) ? siguiendo.filter((x) => x !== id) : [...siguiendo, id];
      almacen.guardar("siguiendo", siguiendo);
      avisar(siguiendo.includes(id) ? "Ahora sigues a " + autorPorId(id).nombre : "Dejaste de seguir a " + autorPorId(id).nombre);
      render(true);
    }
    if (accion === "compartir") {
      const datos = { title: b.dataset.titulo + " — Reencuentros del destino", url: b.dataset.url };
      if (navigator.share) navigator.share(datos).catch(() => {});
      else copiar(datos.url, "Enlace copiado. ¡Compártelo donde quieras!");
    }
    if (accion === "cerrar-aviso-obra") {
      obrasVistas = [...obrasVistas, b.dataset.obra];
      almacen.guardar("obras_vistas", obrasVistas);
      $("#aviso-obra").hidden = true;
    }
    if (accion === "copiar-envio") {
      const form = b.closest("form");
      const envio = form && prepararEnvio(form);
      if (envio) {
        copiar(`Para: ${CONFIG.correoContacto}\nAsunto: ${envio.asunto}\n\n${envio.cuerpo}`, "Mensaje copiado. Pégalo en un correo.");
        if (form.dataset.despues === "voto") registrarVoto(form);
      }
    }
    if (accion === "votar-de-nuevo" && datos.encuesta) {
      delete misVotos[datos.encuesta.id];
      almacen.guardar("votos", misVotos);
      render(true);
    }
    if (accion === "copiar-frase") {
      const seleccion = String(window.getSelection() || "").trim();
      if (!seleccion) { avisar("Primero selecciona una frase del texto."); return; }
      copiar(`“${seleccion}” — ${b.dataset.autor}, en Reencuentros del destino`, "Frase copiada con su autor");
    }
  });

  /* Puntos de extensión: otros archivos pueden agregar
     secciones nuevas y acciones que se ejecutan tras dibujar la página. */
  const vistasExtra = {};
  const alDibujar = [];
  window.TA = { esc, avisar, almacen, render: (m) => render(m), vistas: vistasExtra, alDibujar, autorPorId };

  /* 5. ENRUTADOR ----------------------------------------- */
  function render(mantenerScroll) {
    const hash = location.hash.replace(/^#\/?/, "");
    const [ruta, consulta] = hash.split("?");
    const partes = ruta.split("/").filter(Boolean).map(decodeURIComponent);
    const params = new URLSearchParams(consulta || "");
    const seccion = partes[0] || "";
    const vistas = {
      "": () => vistaInicio(params),
      biblioteca: () => vistaBiblioteca(params),
      obra: () => vistaObra(partes[1], params),
      autores: () => vistaAutores(),
      autor: () => vistaAutor(partes[1]),
      aprende: () => vistaAprende(partes[1]),
      publicar: () => vistaPublicar(params),
      estanteria: () => vistaEstanteria(),
      acerca: () => vistaAcerca(partes[1], params),
      novedades: () => vistaNovedades(),
      lectores: () => vistaLectores()
    };
    const y = window.scrollY;
    const extra = vistasExtra[seccion];
    main.innerHTML = vistas[seccion] ? vistas[seccion]() : extra ? extra(partes, params) : vista404();

    // Marca la sección actual en el menú (accesibilidad)
    const activa = seccion === "obra" ? "biblioteca" : seccion === "autor" ? "autores" : seccion;
    document.querySelectorAll("#menu a").forEach((a) => {
      const destino = a.getAttribute("href").replace("#/", "");
      if (destino === activa) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    const h1 = $("h1", main);
    document.title = (h1 && seccion ? h1.textContent + " — " : "") + "Reencuentros del destino";
    menu.classList.remove("abierto"); botonMenu.setAttribute("aria-expanded", "false");

    activarFiltros(); activarContacto(); activarEnvioObra();
    actualizarAvisoObra(seccion, partes);
    alDibujar.forEach((fn) => { try { fn(seccion, partes, params); } catch (err) { console.error(err); } });
    if (mantenerScroll) window.scrollTo(0, y);
    else { window.scrollTo(0, 0); if (seccion) main.focus({ preventScroll: true }); }
    actualizarProgreso();
  }
  window.addEventListener("hashchange", () => render(false));

  /* 6. ARRANQUE ------------------------------------------ */
  aplicarAjustes();
  // Se dibuja cuando todos los archivos terminaron de cargar
  if (document.readyState === "complete") render(false);
  else window.addEventListener("load", () => render(false));
})();
