import { test } from "node:test";
import assert from "node:assert/strict";
import { contieneEnlace, comentariosPublicos, leerEnvios } from "../lib/comentarios.mjs";

const envio = (articulo, nombre, comentario, created_at = "2026-12-09T15:00:00Z") =>
  ({ created_at, data: { articulo, nombre, comentario, ip: "1.2.3.4", email: "x@y.z" } });

test("detecta enlaces y respeta texto normal", () => {
  for (const t of ["visita https://x.com", "www.spam.net", "compra en barato.shop", "http://a.b"])
    assert.equal(contieneEnlace(t), true, t);
  for (const t of ["Hola. Muy bueno, gracias.", "La versión 3.5 de 5", "IA (v.2) es útil", "¿Y en secundaria?"])
    assert.equal(contieneEnlace(t), false, t);
});

test("filtra por artículo, recorta, ordena y no expone datos privados", () => {
  const r = comentariosPublicos([
    envio("13-blog", "  Luis ", " Segundo ", "2026-12-10T10:00:00Z"),
    envio("12-blog", "Otro", "De otro artículo"),
    envio("13-blog", "Ana", "Primero", "2026-12-09T10:00:00Z"),
  ], "13-blog");
  assert.deepEqual(r, [
    { nombre: "Ana", comentario: "Primero", fecha: "2026-12-09T10:00:00Z" },
    { nombre: "Luis", comentario: "Segundo", fecha: "2026-12-10T10:00:00Z" },
  ]);
});

test("oculta vacíos, demasiado largos, con enlaces y repetidos", () => {
  const r = comentariosPublicos([
    envio("13-blog", "   ", "sin nombre"),
    envio("13-blog", "N".repeat(61), "nombre largo"),
    envio("13-blog", "Ana", "C".repeat(1501)),
    envio("13-blog", "Spam", "mira https://spam.example"),
    envio("13-blog", "Ana", "Hola  Mundo", "2026-12-09T10:00:00Z"),
    envio("13-blog", "ana", "hola mundo", "2026-12-09T11:00:00Z"),
  ], "13-blog");
  assert.deepEqual(r.map(c => c.fecha), ["2026-12-09T10:00:00Z"]);
});

test("acepta los máximos exactos, saltos de línea, tildes y emojis", () => {
  const texto = "Hola\n¿qué tal? 🎓" + "x".repeat(10);
  const r = comentariosPublicos([envio("13-blog", "N".repeat(60), texto),
                                 envio("13-blog", "Max", "C".repeat(1500))], "13-blog");
  assert.equal(r.length, 2);
  assert.equal(r[0].comentario, texto);
});

test("ignora envíos sin data o sin campos, sin lanzar", () => {
  assert.deepEqual(comentariosPublicos([{}, { data: null }, { data: { articulo: "13-blog" } }], "13-blog"), []);
});

test("leerEnvios localiza el formulario por nombre y recorre todas las páginas de verificados y de spam", async () => {
  const pedidas = [];
  const siguiente = (estado) => ({ headers: { Link: `<https://api.netlify.com/api/v1/forms/F1/submissions?${estado}page=2&per_page=100>; rel="next"` } });
  const fetchFn = async (url, opts) => {
    pedidas.push(url);
    assert.equal(opts.headers.Authorization, "Bearer TOKEN");
    if (url.endsWith("/sites/S1/forms")) return Response.json([{ id: "F0", name: "otro" }, { id: "F1", name: "comentarios" }]);
    if (!url.includes("/forms/F1/submissions")) return new Response("no", { status: 404 });
    const params = new URL(url).searchParams;
    const spam = params.get("state") === "spam";
    if (params.has("state") && !spam) return new Response("estado desconocido", { status: 400 });
    if (params.get("page") === "1") return Response.json([{ id: spam ? "s1" : "a" }], siguiente(spam ? "state=spam&" : ""));
    if (params.get("page") === "2") return Response.json([{ id: spam ? "s2" : "b" }]);
    return new Response("no", { status: 404 });
  };
  const envios = await leerEnvios({ siteId: "S1", token: "TOKEN", fetchFn });
  assert.deepEqual(envios.map(e => e.id), ["a", "b", "s1", "s2"]);
  assert.equal(pedidas.length, 5);
  assert.deepEqual(pedidas.slice(1).map(u => new URL(u).searchParams.get("state")), [null, null, "spam", "spam"]);
});

test("leerEnvios falla con mensaje claro si no hay formulario o la API falla", async () => {
  await assert.rejects(leerEnvios({ siteId: "S1", token: "T", fetchFn: async () => Response.json([]) }), /comentarios/);
  await assert.rejects(leerEnvios({ siteId: "S1", token: "T", fetchFn: async () => new Response("x", { status: 401 }) }), /401/);
});

test("leerEnvios falla si falla la lista de spam aunque la de verificados responda", async () => {
  const fetchFn = async (url) => {
    if (url.endsWith("/forms")) return Response.json([{ id: "F1", name: "comentarios" }]);
    if (new URL(url).searchParams.get("state") === "spam") return new Response("caído", { status: 500 });
    return Response.json([]);
  };
  await assert.rejects(leerEnvios({ siteId: "S1", token: "T", fetchFn }), (error) => {
    assert.match(error.message, /500/);
    assert.match(error.message, /state=spam/);
    return true;
  });
});

test("leerEnvios falla en vez de cortar la lista si quedan páginas tras el tope", async () => {
  let paginas = 0;
  const fetchFn = async (url) => {
    if (url.endsWith("/forms")) return Response.json([{ id: "F1", name: "comentarios" }]);
    paginas++;
    return Response.json([{ id: "p" + paginas }],
                         { headers: { Link: '<https://api.netlify.com/api/v1/forms/F1/submissions?page=999>; rel="next"' } });
  };
  await assert.rejects(leerEnvios({ siteId: "S1", token: "T", fetchFn }), /más de 50 páginas de envíos/);
  assert.equal(paginas, 50);
});
