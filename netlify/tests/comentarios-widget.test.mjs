import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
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

test("formatea la fecha como el blog", () => {
  assert.equal(w.formatearFecha("2026-12-09T15:00:00Z"), "9 de diciembre de 2026");
});
