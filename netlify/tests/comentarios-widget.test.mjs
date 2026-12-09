import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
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

test("formatea la fecha como el blog", () => {
  assert.equal(w.formatearFecha("2026-12-09T15:00:00Z"), "9 de diciembre de 2026");
});
