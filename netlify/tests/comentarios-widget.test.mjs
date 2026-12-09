import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { contieneEnlace, comentariosPublicos, ARTICULO_RE } from "../lib/comentarios.mjs";
const w = createRequire(import.meta.url)("../../comentarios.js");

test("reconoce solo rutas de artículo", () => {
  for (const [p, r] of [["/blog/13-blog", "13-blog"], ["/blog/13-blog/", "13-blog"], ["/blog/13-blog.html", "13-blog"],
                        ["/blog/105-blog", "105-blog"], ["/blog", null], ["/pages/2", null], ["/blog/abc", null], ["/", null]])
    assert.equal(w.articuloDeRuta(p), r, p);
});

test("valida nombre y comentario con los mensajes exactos", () => {
  assert.equal(w.validarComentario("  ", "hola"), "Escribe tu nombre.");
  assert.equal(w.validarComentario("N".repeat(61), "hola"), "El nombre admite hasta 60 caracteres.");
  assert.equal(w.validarComentario("Ana", " \n "), "Escribe tu comentario.");
  assert.equal(w.validarComentario("Ana", "C".repeat(1501)), "El comentario admite hasta 1500 caracteres.");
  assert.equal(w.validarComentario(" Ana ", "C".repeat(1500)), null);
});

test("avisa antes de enviar un comentario que la función ocultaría por traer enlaces", () => {
  const aviso = "Quita los enlaces: los comentarios con enlaces no se publican.";
  assert.equal(w.validarComentario("Ana", "mira www.ejemplo.com"), aviso);
  assert.equal(w.validarComentario("spam.shop", "hola"), aviso);
  assert.equal(w.validarComentario("Ana", "La versión 3.5 (v.2) me gustó"), null);
});

test("arma el cuerpo del envío para Netlify Forms", () => {
  const p = new URLSearchParams(w.cuerpoEnvio("13-blog", " Ana ", " Hola & adiós ", ""));
  assert.deepEqual(Object.fromEntries(p), { "form-name": "comentarios", articulo: "13-blog", nombre: "Ana",
                                            comentario: "Hola & adiós", "bot-field": "" });
});

// Las reglas están copiadas en comentarios.js y en netlify/lib/comentarios.mjs: si se separan, el
// lector ve un comentario aceptado que la función oculta, o un aviso para uno que se publicaría.
test("el widget avisa exactamente de lo que la función oculta", () => {
  const aviso = "Quita los enlaces: los comentarios con enlaces no se publican.";
  const tlds = ["com", "net", "org", "io", "co", "info", "biz", "xyz", "ru", "top", "site", "online", "shop", "link", "ly"];
  const textos = [...tlds.map((t) => "visita ejemplo." + t), "WWW.X.NET", "https://a.b", "ana@gmail.com", "3.5",
                  "v.2", "Hola.Me encantó", "La versión 3.5 (v.2) me gustó", "texto normal"];
  for (const t of textos) assert.equal(w.validarComentario("Ana", t) === aviso, contieneEnlace(t), t);
  for (const [n, c] of [[60, 10], [61, 10], [5, 1500], [5, 1501]]) {
    const nombre = "N".repeat(n), comentario = "C".repeat(c);
    const envio = { created_at: "2026-12-09T10:00:00Z", data: { articulo: "13-blog", nombre, comentario } };
    const visible = comentariosPublicos([envio], "13-blog").length === 1;
    assert.equal(w.validarComentario(nombre, comentario) === null, visible, n + "/" + c);
  }
  for (const s of ["13-blog", "1-blog", "105-blog", "abc", "13-blogx"])
    assert.equal(w.articuloDeRuta("/blog/" + s) !== null, ARTICULO_RE.test(s), s);
});

test("el formulario oculto declara los campos que envía el widget", () => {
  const html = readFileSync(new URL("../../formularios/comentarios.html", import.meta.url), "utf8");
  const form = html.match(/<form\b[^>]*>([\s\S]*?)<\/form>/);
  assert.ok(form, "falta el <form>");
  assert.match(form[0], /<form\b[^>]*\bname="comentarios"/);
  assert.match(form[0], /<form\b[^>]*\bnetlify-honeypot="bot-field"/);
  const declarados = [...form[1].matchAll(/\bname="([^"]+)"/g)].map((m) => m[1]).sort();
  const enviados = Object.keys(Object.fromEntries(new URLSearchParams(w.cuerpoEnvio("13-blog", "a", "b", "")))).sort();
  assert.deepEqual(declarados, enviados);
});

// Lo que envió el lector se guarda en sessionStorage para que no desaparezca al recargar o al
// volver al artículo mientras la CDN sirve la lista anterior (hasta 3 minutos).
const almacenFalso = () => {
  const datos = {};
  return { getItem: (k) => (k in datos ? datos[k] : null), setItem: (k, v) => { datos[k] = String(v); } };
};
const enviado = { nombre: "Ana", comentario: "Hola", fecha: "2026-12-09T10:00:00Z" };

test("recuerda lo enviado unos minutos y solo en su artículo", () => {
  const almacen = almacenFalso();
  const t = 1_000_000;
  w.recordarEnviado(almacen, "13-blog", enviado, t);
  assert.deepEqual(w.pendientesDe(almacen, "13-blog", t + 1000), [enviado]);
  assert.deepEqual(w.pendientesDe(almacen, "12-blog", t + 1000), []);
  assert.deepEqual(w.pendientesDe(almacen, "13-blog", t + 4 * 60_000), [enviado]);
  assert.deepEqual(w.pendientesDe(almacen, "13-blog", t + 5 * 60_000), []);
});

test("sin almacenamiento, o con datos rotos, ni falla ni inventa comentarios", () => {
  const roto = { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("QuotaExceededError"); } };
  const avisoOriginal = console.warn;
  console.warn = () => {};
  try {
    assert.doesNotThrow(() => w.recordarEnviado(roto, "13-blog", enviado, 1));
    assert.deepEqual(w.pendientesDe(roto, "13-blog", 1), []);
    assert.deepEqual(w.pendientesDe(null, "13-blog", 1), []);
    assert.doesNotThrow(() => w.recordarEnviado(null, "13-blog", enviado, 1));
    assert.deepEqual(w.pendientesDe({ getItem: () => "{no es json", setItem() {} }, "13-blog", 1), []);
    assert.deepEqual(w.pendientesDe({ getItem: () => '{"no":"lista"}', setItem() {} }, "13-blog", 1), []);
  } finally {
    console.warn = avisoOriginal;
  }
});

test("añade lo pendiente al final sin repetir lo que ya trae la lista", () => {
  const recibidos = [{ nombre: "Ana", comentario: "Hola  mundo", fecha: "F1" }];
  const pendientes = [{ nombre: "ana ", comentario: "Hola mundo", fecha: "F2" },
                      { nombre: "Luis", comentario: "Buenas", fecha: "F3" },
                      { nombre: "Luis", comentario: "Buenas", fecha: "F4" }];
  assert.deepEqual(w.mezclarPendientes(recibidos, pendientes), [recibidos[0], pendientes[1]]);
  assert.deepEqual(w.mezclarPendientes([], []), []);
});

test("con ACTIVOS = false el script no toca la página", () => {
  const fuente = readFileSync(new URL("../../comentarios.js", import.meta.url), "utf8");
  assert.match(fuente, /\n  var ACTIVOS = true;\n/);
  const navegador = (tocados) => {
    const espia = new Proxy({}, { get(_, p) { tocados.push(String(p)); return () => null; } });
    return { document: espia, window: espia, location: { pathname: "/blog/13-blog" }, URLSearchParams, console,
             MutationObserver: class { observe() {} }, setInterval: () => 0, clearInterval() {}, requestAnimationFrame() {} };
  };
  const encendido = [];
  vm.runInNewContext(fuente, navegador(encendido));
  assert.ok(encendido.length > 0, "el espía no ve el arranque: la prueba no comprobaría nada");
  const apagado = [];
  vm.runInNewContext(fuente.replace("var ACTIVOS = true;", "var ACTIVOS = false;"), navegador(apagado));
  assert.deepEqual(apagado, []);
});

test("formatea la fecha como el blog", () => {
  assert.equal(w.formatearFecha("2026-12-09T15:00:00Z"), "9 de diciembre de 2026");
});
