// GET /.netlify/functions/comentarios?articulo=NN-blog
// Devuelve los comentarios publicables de un artículo: [{ nombre, comentario, fecha }].
// Los lee de Netlify Forms con el token NETLIFY_COMENTARIOS_TOKEN, que nunca sale de aquí.
import { ARTICULO_RE, comentariosPublicos, leerEnvios } from "../lib/comentarios.mjs";

const SIN_CACHE = { "Cache-Control": "no-store" };
const CON_CACHE = {
  "Cache-Control": "public, max-age=0, must-revalidate",
  "Netlify-CDN-Cache-Control": "public, durable, s-maxage=60, stale-while-revalidate=60",
  "Netlify-Vary": "query=articulo",
};

function json(cuerpo, status, cabeceras) {
  return Response.json(cuerpo, {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...cabeceras },
  });
}

// Un error nunca se presenta como una lista vacía: el lector debe ver que algo falló.
function noDisponible(detalle) {
  console.error("comentarios: " + detalle);
  return json({ error: "Comentarios no disponibles" }, 502, SIN_CACHE);
}

export default async function handler(req, context) {
  if (req.method !== "GET") {
    return json({ error: "Método no permitido" }, 405, { ...SIN_CACHE, Allow: "GET" });
  }
  const articulo = new URL(req.url).searchParams.get("articulo") || "";
  if (!ARTICULO_RE.test(articulo)) {
    return json({ error: "Artículo no válido" }, 400, SIN_CACHE);
  }
  const token = process.env.NETLIFY_COMENTARIOS_TOKEN;
  if (!token) return noDisponible("falta la variable de entorno NETLIFY_COMENTARIOS_TOKEN");
  const siteId = context && context.site && context.site.id;
  if (!siteId) return noDisponible("el contexto de la función no trae site.id");
  try {
    const envios = await leerEnvios({ siteId, token });
    return json(comentariosPublicos(envios, articulo), 200, CON_CACHE);
  } catch (error) {
    return noDisponible(error instanceof Error ? error.message : String(error));
  }
}
