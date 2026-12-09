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
  // Ningún test llega a la API real: un fetch olvidado falla en vez de llamar a Netlify.
  globalThis.fetch = async (url) => { throw new Error("red no permitida en tests: " + url); };
  process.env.NETLIFY_COMENTARIOS_TOKEN = "T";
  handler = crearHandler();
});
afterEach(() => { globalThis.fetch = fetchOriginal; delete process.env.NETLIFY_COMENTARIOS_TOKEN; });
// La lista de spam (state=spam) responde `spam`; la de verificados, `envios`.
const apiCon = (envios, llamadas = [], spam = []) => async (url) => {
  llamadas.push(url);
  if (url.endsWith("/forms")) return Response.json([{ id: "F1", name: "comentarios" }]);
  return Response.json(new URL(url).searchParams.get("state") === "spam" ? spam : envios);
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

test("405 sin caché si no es GET", async () => {
  const r = await pedir("?articulo=13-blog", "POST");
  assert.equal(r.status, 405);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  assert.equal(r.headers.get("Allow"), "GET");
});

const NO_DISPONIBLE = { error: "Comentarios no disponibles" };

test("502 sin llamar a la API si falta el token", async () => {
  const llamadas = [];
  globalThis.fetch = apiCon([], llamadas);
  delete process.env.NETLIFY_COMENTARIOS_TOKEN;
  const r = await pedir("?articulo=13-blog");
  assert.equal(r.status, 502);
  assert.deepEqual(await r.json(), NO_DISPONIBLE);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  assert.equal(llamadas.length, 0);
});

test("502 sin llamar a la API si el contexto no trae site.id", async () => {
  const llamadas = [];
  globalThis.fetch = apiCon([], llamadas);
  const r = await handler(new Request("https://b/.netlify/functions/comentarios?articulo=13-blog"), {});
  assert.equal(r.status, 502);
  assert.deepEqual(await r.json(), NO_DISPONIBLE);
  assert.equal(llamadas.length, 0);
});

test("502 sin detalles internos y nunca una lista vacía si la API falla", async () => {
  globalThis.fetch = async () => new Response("x", { status: 500 });
  const r = await pedir("?articulo=13-blog");
  assert.equal(r.status, 502);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  const texto = await r.text();
  assert.deepEqual(JSON.parse(texto), NO_DISPONIBLE);
  assert.ok(!texto.includes("api.netlify.com"), texto);
});

test("el log del 502 dice la causa de un fallo de red y el mensaje de la API", async () => {
  const logs = [];
  const errorOriginal = console.error;
  console.error = (m) => logs.push(String(m));
  try {
    globalThis.fetch = async () => {
      const causa = Object.assign(new Error("getaddrinfo ENOTFOUND api.netlify.com"), { code: "ENOTFOUND" });
      throw new TypeError("fetch failed", { cause: causa });
    };
    assert.equal((await pedir("?articulo=13-blog")).status, 502);
    globalThis.fetch = async () => Response.json({ code: 401, message: "Access Denied" }, { status: 401 });
    assert.equal((await pedir("?articulo=13-blog")).status, 502);
    globalThis.fetch = async () => new Response("<html>mantenimiento</html>", { status: 200 });
    assert.equal((await pedir("?articulo=13-blog")).status, 502);
  } finally {
    console.error = errorOriginal;
  }
  assert.match(logs[0], /^comentarios: .*fetch failed.*ENOTFOUND/);
  assert.match(logs[1], /^comentarios: La API de Netlify respondió 401 a https:\/\/api\.netlify\.com\S+: .*Access Denied/);
  assert.match(logs[2], /^comentarios: La API de Netlify no devolvió JSON en https:\/\/api\.netlify\.com/);
});

test("la caché compartida da a cada artículo solo sus comentarios", async () => {
  const llamadas = [];
  globalThis.fetch = apiCon([
    { created_at: "2026-12-09T10:00:00Z", data: { articulo: "13-blog", nombre: "Ana", comentario: "Hola" } },
    { created_at: "2026-12-09T11:00:00Z", data: { articulo: "12-blog", nombre: "Luis", comentario: "Buenas" } },
  ], llamadas);
  assert.deepEqual(await (await pedir("?articulo=13-blog")).json(),
                   [{ nombre: "Ana", comentario: "Hola", fecha: "2026-12-09T10:00:00Z" }]);
  assert.deepEqual(await (await pedir("?articulo=12-blog")).json(),
                   [{ nombre: "Luis", comentario: "Buenas", fecha: "2026-12-09T11:00:00Z" }]);
  assert.equal(llamadas.length, 3); // las dos respuestas salen de la misma lectura
});

test("muestra los comentarios que Netlify marcó como spam", async () => {
  globalThis.fetch = apiCon(
    [{ created_at: "2026-12-09T10:00:00Z", data: { articulo: "13-blog", nombre: "Ana", comentario: "Hola" } }],
    [],
    [{ created_at: "2026-12-09T09:00:00Z", data: { articulo: "13-blog", nombre: "Luis", comentario: "Muy claro, gracias" } }],
  );
  const r = await pedir("?articulo=13-blog");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), [
    { nombre: "Luis", comentario: "Muy claro, gracias", fecha: "2026-12-09T09:00:00Z" },
    { nombre: "Ana", comentario: "Hola", fecha: "2026-12-09T10:00:00Z" },
  ]);
});

test("502 y nunca media lista si solo falla la lista de spam", async () => {
  const verificados = apiCon([{ created_at: "2026-12-09T10:00:00Z", data: { articulo: "13-blog", nombre: "Ana", comentario: "Hola" } }]);
  globalThis.fetch = async (url) =>
    new URL(url).searchParams.get("state") === "spam" ? new Response("caído", { status: 500 }) : verificados(url);
  const r = await pedir("?articulo=13-blog");
  assert.equal(r.status, 502);
  assert.deepEqual(await r.json(), NO_DISPONIBLE);
});

test("artículos distintos dentro de 60 s leen la API una sola vez", async () => {
  let ahora = 1_000_000;
  handler = crearHandler({ ahora: () => ahora });
  const llamadas = [];
  globalThis.fetch = apiCon([], llamadas);
  for (const articulo of ["13-blog", "00-blog", "999999-blog"]) {
    assert.equal((await pedir("?articulo=" + articulo)).status, 200);
  }
  assert.equal(llamadas.length, 3); // formularios + una página de verificados + una de spam
  ahora += 59_999;
  await pedir("?articulo=12-blog");
  assert.equal(llamadas.length, 3);
  ahora += 2;
  await pedir("?articulo=12-blog");
  assert.equal(llamadas.length, 6); // pasado el minuto vuelve a leer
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
