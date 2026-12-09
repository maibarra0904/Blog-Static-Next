import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import handlerPublicado from "../functions/comentarios.mjs";
import { crearHandler } from "../lib/comentarios.mjs";

const ctx = { site: { id: "S1" } };
let handler;
const pedir = (qs, method = "GET", h = handler) =>
  h(new Request("https://b.netlify.app/.netlify/functions/comentarios" + qs, { method }), ctx);
let fetchOriginal;
beforeEach(() => {
  fetchOriginal = globalThis.fetch;
  process.env.NETLIFY_COMENTARIOS_TOKEN = "T";
  handler = crearHandler();
});
afterEach(() => { globalThis.fetch = fetchOriginal; delete process.env.NETLIFY_COMENTARIOS_TOKEN; });
const apiCon = (envios, llamadas = []) => async (url) => {
  llamadas.push(url);
  return url.endsWith("/forms") ? Response.json([{ id: "F1", name: "comentarios" }]) : Response.json(envios);
};

test("200 con la lista pública y las cabeceras de caché", async () => {
  globalThis.fetch = apiCon([{ created_at: "2026-12-09T10:00:00Z", data: { articulo: "13-blog", nombre: "Ana", comentario: "Hola", ip: "1.2.3.4" } }]);
  const r = await pedir("?articulo=13-blog");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), [{ nombre: "Ana", comentario: "Hola", fecha: "2026-12-09T10:00:00Z" }]);
  assert.equal(r.headers.get("Netlify-CDN-Cache-Control"), "public, durable, s-maxage=60, stale-while-revalidate=60");
  assert.equal(r.headers.get("Netlify-Vary"), "query=articulo");
  assert.equal(r.headers.get("Cache-Control"), "public, max-age=0, must-revalidate");
});

test("400 sin caché si el artículo no es válido", async () => {
  for (const qs of ["", "?articulo=", "?articulo=../x", "?articulo=13-blog.html"]) {
    const r = await pedir(qs);
    assert.equal(r.status, 400, qs);
    assert.equal(r.headers.get("Cache-Control"), "no-store");
  }
});

test("405 si no es GET", async () => {
  assert.equal((await pedir("?articulo=13-blog", "POST")).status, 405);
});

test("502 y nunca una lista vacía si falta el token, el sitio o la API falla", async () => {
  delete process.env.NETLIFY_COMENTARIOS_TOKEN;
  let r = await pedir("?articulo=13-blog");
  assert.equal(r.status, 502);
  assert.deepEqual(await r.json(), { error: "Comentarios no disponibles" });
  process.env.NETLIFY_COMENTARIOS_TOKEN = "T";
  globalThis.fetch = async () => new Response("x", { status: 500 });
  r = await pedir("?articulo=13-blog");
  assert.equal(r.status, 502);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  r = await handler(new Request("https://b/.netlify/functions/comentarios?articulo=13-blog"), {});
  assert.equal(r.status, 502);
});

test("artículos distintos dentro de 60 s leen la API una sola vez", async () => {
  let ahora = 1_000_000;
  handler = crearHandler({ ahora: () => ahora });
  const llamadas = [];
  globalThis.fetch = apiCon([], llamadas);
  for (const articulo of ["13-blog", "00-blog", "999999-blog"]) {
    assert.equal((await pedir("?articulo=" + articulo)).status, 200);
  }
  assert.equal(llamadas.length, 2); // formularios + una página de envíos
  ahora += 59_999;
  await pedir("?articulo=12-blog");
  assert.equal(llamadas.length, 2);
  ahora += 2;
  await pedir("?articulo=12-blog");
  assert.equal(llamadas.length, 4); // pasado el minuto vuelve a leer
});

test("un fallo de la API no se guarda: la siguiente petición vuelve a intentarlo", async () => {
  globalThis.fetch = async () => new Response("x", { status: 500 });
  assert.equal((await pedir("?articulo=13-blog")).status, 502);
  globalThis.fetch = apiCon([]);
  assert.equal((await pedir("?articulo=13-blog")).status, 200);
});

test("la función publicada usa el handler con caché", async () => {
  assert.equal((await pedir("?articulo=nada", "GET", handlerPublicado)).status, 400);
});
