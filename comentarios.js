/*
 * Comentarios del blog: sección al final de cada artículo (/blog/NN-blog).
 *
 * Se carga en todas las páginas, porque entre la portada, /blog y los artículos se navega
 * del lado del cliente (next/link) y el HTML del artículo no se vuelve a cargar. La sección
 * se monta fuera del árbol de React, y solo cuando React ya hidrató el <article>.
 *
 * Lee los comentarios de /.netlify/functions/comentarios y envía los nuevos a Netlify Forms
 * (formulario "comentarios"). El texto de los lectores se pinta siempre con textContent.
 */
(function () {
  "use strict";

  // Interruptor: con false la página no monta la sección. Apaga los comentarios sin tocar el
  // HTML de las páginas (SKILL.md §8).
  var ACTIVOS = true;

  var NOMBRE_MAX = 60;
  var COMENTARIO_MAX = 1500;
  var ID = "comentarios-blog";
  var RUTA_ARTICULO = /^\/blog\/(\d{2,}-blog)(?:\.html)?\/?$/;
  // Misma idea que netlify/lib/comentarios.mjs: lo que allí se oculta, aquí se avisa antes.
  var ENLACE = /https?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|net|org|io|co|info|biz|xyz|ru|top|site|online|shop|link|ly)\b/i;

  function articuloDeRuta(pathname) {
    var m = RUTA_ARTICULO.exec(pathname);
    return m ? m[1] : null;
  }

  function validarComentario(nombre, comentario) {
    var n = String(nombre).trim();
    var c = String(comentario).trim();
    if (!n) return "Escribe tu nombre.";
    if (n.length > NOMBRE_MAX) return "El nombre admite hasta 60 caracteres.";
    if (!c) return "Escribe tu comentario.";
    if (c.length > COMENTARIO_MAX) return "El comentario admite hasta 1500 caracteres.";
    if (ENLACE.test(n) || ENLACE.test(c)) return "Quita los enlaces: los comentarios con enlaces no se publican.";
    return null;
  }

  function cuerpoEnvio(articulo, nombre, comentario, trampa) {
    return new URLSearchParams({
      "form-name": "comentarios",
      articulo: articulo,
      nombre: String(nombre).trim(),
      comentario: String(comentario).trim(),
      "bot-field": trampa || "",
    }).toString();
  }

  function formatearFecha(iso) {
    return new Date(iso).toLocaleDateString("es-ES", { year: "numeric", month: "long", day: "numeric" });
  }

  // Lo que envió el lector se guarda unos minutos en sessionStorage: la CDN y la función tardan
  // hasta 3 minutos en servir la lista con su comentario, y si recarga o vuelve al artículo no
  // debe parecerle que se perdió. Más tiempo que eso solo lo duplicaría si se borró.
  var PENDIENTES_CLAVE = "comentarios-blog-enviados";
  var PENDIENTES_MS = 5 * 60 * 1000;

  function leerPendientes(almacen, ahora) {
    if (!almacen) return [];
    try {
      var lista = JSON.parse(almacen.getItem(PENDIENTES_CLAVE) || "[]");
      if (!Array.isArray(lista)) return [];
      return lista.filter(function (p) { return p && typeof p.enviado === "number" && ahora - p.enviado < PENDIENTES_MS; });
    } catch (error) {
      // Sin sessionStorage (modo privado, bloqueado) solo se pierde que sobreviva a recargar.
      console.warn("comentarios: no se pudo leer sessionStorage (" + error.message + ")");
      return [];
    }
  }

  function recordarEnviado(almacen, articulo, c, ahora) {
    if (!almacen) return;
    var lista = leerPendientes(almacen, ahora);
    lista.push({ articulo: articulo, nombre: c.nombre, comentario: c.comentario, fecha: c.fecha, enviado: ahora });
    try {
      almacen.setItem(PENDIENTES_CLAVE, JSON.stringify(lista));
    } catch (error) {
      console.warn("comentarios: no se pudo guardar en sessionStorage (" + error.message + ")");
    }
  }

  function pendientesDe(almacen, articulo, ahora) {
    return leerPendientes(almacen, ahora)
      .filter(function (p) { return p.articulo === articulo; })
      .map(function (p) { return { nombre: p.nombre, comentario: p.comentario, fecha: p.fecha }; });
  }

  // Misma normalización que claveRepetido en netlify/lib/comentarios.mjs.
  function claveComentario(c) {
    var limpiar = function (t) { return String(t).toLowerCase().replace(/\s+/g, " ").trim(); };
    return limpiar(c.nombre) + "\n" + limpiar(c.comentario);
  }

  function mezclarPendientes(recibidos, pendientes) {
    var vistos = {};
    recibidos.forEach(function (c) { vistos[claveComentario(c)] = true; });
    return recibidos.concat(pendientes.filter(function (p) {
      var clave = claveComentario(p);
      if (vistos[clave]) return false;
      vistos[clave] = true;
      return true;
    }));
  }

  var api = {
    articuloDeRuta: articuloDeRuta,
    validarComentario: validarComentario,
    cuerpoEnvio: cuerpoEnvio,
    formatearFecha: formatearFecha,
    recordarEnviado: recordarEnviado,
    pendientesDe: pendientesDe,
    mezclarPendientes: mezclarPendientes,
  };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
    return;
  }
  if (typeof document === "undefined" || !ACTIVOS) return;

  var almacen = null;
  try {
    almacen = window.sessionStorage;
  } catch (error) {
    console.warn("comentarios: sessionStorage no disponible (" + error.message + ")");
  }

  var ESTILOS = [
    "#comentarios-blog{margin-top:2.5rem;padding-top:1.5rem;border-top:1px solid #e2e8f0;color:#1e293b;line-height:1.6}",
    "#comentarios-blog h2{font-size:1.25rem;font-weight:700;margin:0 0 1rem;color:#1e293b}",
    "#comentarios-blog h3{font-size:1.05rem;font-weight:700;margin:1.75rem 0 .5rem;color:#1e293b}",
    "#comentarios-blog ol{list-style:none;margin:0;padding:0}",
    "#comentarios-blog li{margin:0;padding:.75rem 0;border-bottom:1px solid #f1f5f9}",
    "#comentarios-blog .cb-meta{font-size:.875rem;color:#64748b;margin-bottom:.25rem}",
    "#comentarios-blog .cb-meta strong{color:#334155}",
    "#comentarios-blog .cb-texto{white-space:pre-line;overflow-wrap:anywhere;margin:0}",
    "#comentarios-blog .cb-aviso{color:#64748b;margin:0}",
    "#comentarios-blog label{display:block;font-weight:600;font-size:.9rem;margin:.75rem 0 .25rem}",
    "#comentarios-blog input,#comentarios-blog textarea{display:block;width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:.5rem;padding:.5rem .75rem;font:inherit;color:inherit;background:#fff}",
    "#comentarios-blog textarea{min-height:7rem;resize:vertical}",
    "#comentarios-blog input:focus,#comentarios-blog textarea:focus{outline:2px solid #3b82f6;outline-offset:1px;border-color:#3b82f6}",
    "#comentarios-blog .cb-nota{font-size:.85rem;color:#64748b;margin:.5rem 0 0}",
    "#comentarios-blog button{margin-top:.75rem;background:#2563eb;color:#fff;border:0;border-radius:.5rem;padding:.6rem 1.1rem;font:inherit;font-weight:600;cursor:pointer}",
    "#comentarios-blog button:hover{background:#1d4ed8}",
    "#comentarios-blog button:disabled{opacity:.6;cursor:wait}",
    "#comentarios-blog .cb-estado{margin:.5rem 0 0;font-size:.9rem;min-height:1.4em}",
    "#comentarios-blog .cb-error{color:#b91c1c}",
    "#comentarios-blog .cb-ok{color:#15803d}",
    "#comentarios-blog .cb-trampa{position:absolute;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden}",
  ].join("\n");

  function el(tag, props, hijos) {
    var nodo = document.createElement(tag);
    Object.keys(props || {}).forEach(function (clave) {
      if (clave === "texto") nodo.textContent = props[clave];
      else nodo.setAttribute(clave, props[clave]);
    });
    (hijos || []).forEach(function (hijo) { nodo.appendChild(hijo); });
    return nodo;
  }

  function itemComentario(c) {
    var meta = el("div", { class: "cb-meta" }, [el("strong", { texto: c.nombre })]);
    meta.appendChild(document.createTextNode(" · " + formatearFecha(c.fecha)));
    return el("li", {}, [meta, el("p", { class: "cb-texto", texto: c.comentario })]);
  }

  function crearSeccion(articulo) {
    var titulo = el("h2", { id: "cb-titulo", texto: "💬 Comentarios" });
    var aviso = el("p", { class: "cb-aviso", texto: "Cargando comentarios…" });
    var lista = el("ol", { class: "cb-lista" });
    lista.hidden = true;
    var nombre = el("input", { id: "cb-nombre", name: "nombre", maxlength: String(NOMBRE_MAX), autocomplete: "name" });
    var comentario = el("textarea", { id: "cb-comentario", name: "comentario", maxlength: String(COMENTARIO_MAX) });
    var trampa = el("input", { name: "bot-field", tabindex: "-1", autocomplete: "off" });
    var boton = el("button", { type: "submit", texto: "Publicar comentario" });
    var estado = el("p", { class: "cb-estado", role: "status", "aria-live": "polite" });
    var form = el("form", { novalidate: "" }, [
      el("h3", { texto: "Deja tu comentario" }),
      el("label", { for: "cb-nombre", texto: "Nombre" }), nombre,
      el("label", { for: "cb-comentario", texto: "Comentario" }), comentario,
      el("div", { class: "cb-trampa", "aria-hidden": "true" }, [el("label", { texto: "No rellenar" }, [trampa])]),
      el("p", { class: "cb-nota", texto: "Tu nombre y tu comentario serán públicos en esta página." }),
      boton, estado,
    ]);
    var seccion = el("section", { id: ID, "data-articulo": articulo, "aria-labelledby": "cb-titulo" },
                     [el("style", { texto: ESTILOS }), titulo, aviso, lista, form]);

    var total = 0;
    // Enviados por este lector y aún no servidos por la CDN; el repintado no debe borrarlos.
    var locales = pendientesDe(almacen, articulo, Date.now());

    function agregar(c) {
      lista.appendChild(itemComentario(c));
      total += 1;
      lista.hidden = false;
      titulo.textContent = "💬 Comentarios (" + total + ")";
      if (aviso.dataset.tipo !== "error") aviso.hidden = true;
    }

    function mostrarError(nodo, texto) {
      nodo.textContent = texto;
      nodo.className = nodo === estado ? "cb-estado cb-error" : "cb-aviso cb-error";
    }

    fetch("/.netlify/functions/comentarios?articulo=" + encodeURIComponent(articulo),
          { headers: { Accept: "application/json" } })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (recibidos) {
        if (!Array.isArray(recibidos)) throw new Error("la respuesta no es una lista");
        if (!seccion.isConnected) return;
        lista.textContent = "";
        total = 0;
        mezclarPendientes(recibidos, locales).forEach(agregar);
        if (total === 0) {
          titulo.textContent = "💬 Comentarios (0)";
          aviso.textContent = "Todavía no hay comentarios. Sé el primero en comentar.";
        }
      })
      .catch(function (error) {
        console.error("comentarios: no se pudieron cargar (" + error.message + ")");
        if (!seccion.isConnected) return;
        aviso.hidden = false;
        aviso.dataset.tipo = "error";
        mostrarError(aviso, "No se pudieron cargar los comentarios. Inténtalo más tarde.");
      });

    var enviando = false;
    form.addEventListener("submit", function (evento) {
      evento.preventDefault();
      if (enviando) return;
      var problema = validarComentario(nombre.value, comentario.value);
      if (problema) {
        mostrarError(estado, problema);
        return;
      }
      enviando = true;
      boton.disabled = true;
      estado.textContent = "";
      fetch("/", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: cuerpoEnvio(articulo, nombre.value, comentario.value, trampa.value),
      })
        .then(function (r) {
          if (!r.ok) throw new Error("HTTP " + r.status);
          var nuevo = { nombre: nombre.value.trim(), comentario: comentario.value.trim(), fecha: new Date().toISOString() };
          locales.push(nuevo);
          recordarEnviado(almacen, articulo, nuevo, Date.now());
          agregar(nuevo);
          nombre.value = "";
          comentario.value = "";
          estado.className = "cb-estado cb-ok";
          // Netlify responde 200 también a lo que su filtro marca como spam: no se promete más.
          estado.textContent = "Comentario enviado. Los demás lectores lo verán en unos minutos.";
        })
        .catch(function (error) {
          console.error("comentarios: no se pudo enviar (" + error.message + ")");
          mostrarError(estado, "No se pudo publicar el comentario. Inténtalo de nuevo.");
        })
        .then(function () {
          enviando = false;
          boton.disabled = false;
        });
    });

    return seccion;
  }

  var ESPERA_MAX = 10000;
  var inicio = Date.now();

  function hidratado(nodo) {
    return Object.keys(nodo).some(function (clave) { return clave.indexOf("__reactFiber$") === 0; });
  }

  // Devuelve true cuando ya no hay nada que esperar en esta ruta.
  function asegurar() {
    var articulo = articuloDeRuta(location.pathname);
    var actual = document.getElementById(ID);
    if (!articulo) {
      if (actual) actual.remove();
      return true;
    }
    var nodo = document.querySelector("article");
    if (!nodo) return false;
    if (!hidratado(nodo) && Date.now() - inicio < ESPERA_MAX) return false;
    if (actual && actual.getAttribute("data-articulo") === articulo && nodo.contains(actual)) return true;
    if (actual) actual.remove();
    nodo.appendChild(crearSeccion(articulo));
    return true;
  }

  var programado = false;
  function programar() {
    if (programado) return;
    programado = true;
    requestAnimationFrame(function () {
      programado = false;
      asegurar();
    });
  }

  new MutationObserver(programar).observe(document.body, { childList: true, subtree: true });
  window.addEventListener("popstate", programar);
  var sondeo = setInterval(function () {
    if (asegurar() || Date.now() - inicio > ESPERA_MAX) clearInterval(sondeo);
  }, 200);
  asegurar();
})();
