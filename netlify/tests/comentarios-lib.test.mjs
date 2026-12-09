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

test("leerEnvios localiza el formulario por nombre y recorre todas las páginas", async () => {
  const pedidas = [];
  const fetchFn = async (url, opts) => {
    pedidas.push(url);
    assert.equal(opts.headers.Authorization, "Bearer TOKEN");
    if (url.endsWith("/sites/S1/forms")) return Response.json([{ id: "F0", name: "otro" }, { id: "F1", name: "comentarios" }]);
    const pagina = new URL(url).searchParams.get("page");
    if (url.includes("/forms/F1/submissions") && pagina === "1")
      return Response.json([{ id: "a" }], { headers: { Link: '<https://api.netlify.com/api/v1/forms/F1/submissions?page=2&per_page=100>; rel="next"' } });
    if (url.includes("/forms/F1/submissions") && pagina === "2") return Response.json([{ id: "b" }]);
    return new Response("no", { status: 404 });
  };
  const envios = await leerEnvios({ siteId: "S1", token: "TOKEN", fetchFn });
  assert.deepEqual(envios.map(e => e.id), ["a", "b"]);
  assert.equal(pedidas.length, 3);
});

test("leerEnvios falla con mensaje claro si no hay formulario o la API falla", async () => {
  await assert.rejects(leerEnvios({ siteId: "S1", token: "T", fetchFn: async () => Response.json([]) }), /comentarios/);
  await assert.rejects(leerEnvios({ siteId: "S1", token: "T", fetchFn: async () => new Response("x", { status: 401 }) }), /401/);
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
