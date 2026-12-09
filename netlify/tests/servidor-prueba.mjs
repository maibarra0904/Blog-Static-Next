// Servidor local SOLO para probar los comentarios en un navegador: sirve el blog con URLs
// limpias (como Netlify) e imita la función de comentarios y Netlify Forms.
//   node netlify/tests/servidor-prueba.mjs        (PORT=8787 por defecto)
// Respuestas simuladas:
//   GET  /.netlify/functions/comentarios?articulo=13-blog  3 comentarios, tras 800 ms
//   GET  /.netlify/functions/comentarios?articulo=12-blog  502
//   GET  /.netlify/functions/comentarios?articulo=otro     []
//   POST /                                                 200; 500 si nombre=fallo
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const PUERTO = Number(process.env.PORT || 8787);
const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
};
const COMENTARIOS_13 = [
  { nombre: "Ana Pérez", comentario: "Muy claro el punto sobre delegar el razonamiento.", fecha: "2026-12-09T15:00:00Z" },
  { nombre: "Intruso", comentario: "<script>alert(1)</script>", fecha: "2026-12-09T16:00:00Z" },
  { nombre: "Luis", comentario: "Primera línea\nSegunda línea: ¿hay datos de secundaria? 🎓", fecha: "2026-12-10T10:00:00Z" },
];

async function esArchivo(ruta) {
  try {
    return (await stat(ruta)).isFile();
  } catch {
    return false;
  }
}

async function servirArchivo(res, ruta, status = 200) {
  res.writeHead(status, { "Content-Type": TIPOS[extname(ruta)] || "application/octet-stream" });
  res.end(await readFile(ruta));
}

function leerCuerpo(req) {
  return new Promise((resolver) => {
    let datos = "";
    req.on("data", (trozo) => { datos += trozo; });
    req.on("end", () => resolver(datos));
  });
}

createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/.netlify/functions/comentarios") {
    const articulo = url.searchParams.get("articulo");
    console.log("GET comentarios", articulo);
    if (articulo === "12-blog") {
      res.writeHead(502, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "Comentarios no disponibles" }));
    }
    const lista = articulo === "13-blog" ? COMENTARIOS_13 : [];
    return setTimeout(() => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(lista));
    }, articulo === "13-blog" ? 800 : 0);
  }
  if (req.method === "POST") {
    const campos = new URLSearchParams(await leerCuerpo(req));
    console.log("POST", url.pathname, Object.fromEntries(campos));
    res.writeHead(campos.get("nombre") === "fallo" ? 500 : 200, { "Content-Type": "text/plain" });
    return res.end("ok");
  }
  const partes = decodeURIComponent(url.pathname).split("/");
  if (partes.some((p) => p.startsWith("."))) {
    return servirArchivo(res, join(RAIZ, "404.html"), 404);
  }
  const local = normalize(join(RAIZ, ...partes));
  if (!local.startsWith(RAIZ.endsWith(sep) ? RAIZ : RAIZ + sep)) {
    return servirArchivo(res, join(RAIZ, "404.html"), 404);
  }
  for (const candidato of [local, local.replace(/\/$/, "") + ".html", join(local, "index.html")]) {
    if (await esArchivo(candidato)) return servirArchivo(res, candidato);
  }
  return servirArchivo(res, join(RAIZ, "404.html"), 404);
}).listen(PUERTO, "127.0.0.1", () => {
  console.log(`Servidor de prueba en http://127.0.0.1:${PUERTO}/blog/13-blog`);
});
