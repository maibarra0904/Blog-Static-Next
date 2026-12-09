// Lógica de los comentarios del blog: qué envíos de Netlify Forms se muestran y cómo se leen.
// La usa netlify/functions/comentarios.mjs (crearHandler). Sin dependencias: fetch nativo de Node.

export const NOMBRE_MAX = 60;
export const COMENTARIO_MAX = 1500;
export const ARTICULO_RE = /^\d{2,}-blog$/;

const API = "https://api.netlify.com/api/v1";
const FORMULARIO = "comentarios";
const MAX_PAGINAS = 50;

// Un enlace es una URL con esquema, algo que empieza por www. o una palabra seguida de un
// dominio de nivel superior habitual en spam. Los números (3.5) y abreviaturas (v.2) no cuentan.
const ENLACE = new RegExp(
  "https?://|\\bwww\\.|\\b[a-z0-9-]+\\.(?:com|net|org|io|co|info|biz|xyz|ru|top|site|online|shop|link|ly)\\b",
  "i",
);

export function contieneEnlace(texto) {
  return ENLACE.test(texto);
}

function texto(valor) {
  return typeof valor === "string" ? valor.trim() : "";
}

function claveRepetido(nombre, comentario) {
  const normalizar = (s) => s.toLowerCase().replace(/\s+/g, " ");
  return normalizar(nombre) + "\u0000" + normalizar(comentario);
}

/**
 * Comentarios que se pueden mostrar en `articulo`, del más antiguo al más nuevo.
 * Solo devuelve nombre, comentario y fecha: nunca la IP, el email ni los IDs del envío.
 */
export function comentariosPublicos(envios, articulo) {
  const validos = [];
  for (const envio of envios) {
    const data = envio && typeof envio.data === "object" && envio.data !== null ? envio.data : null;
    if (!data || data.articulo !== articulo || typeof envio.created_at !== "string") continue;
    const nombre = texto(data.nombre);
    const comentario = texto(data.comentario);
    if (!nombre || !comentario || nombre.length > NOMBRE_MAX || comentario.length > COMENTARIO_MAX) continue;
    if (contieneEnlace(nombre) || contieneEnlace(comentario)) continue;
    validos.push({ nombre, comentario, fecha: envio.created_at });
  }
  // sort es estable: a igual fecha se conserva el orden en que llegaron.
  validos.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
  const vistos = new Set();
  return validos.filter((c) => {
    const clave = claveRepetido(c.nombre, c.comentario);
    if (vistos.has(clave)) return false;
    vistos.add(clave);
    return true;
  });
}

// El mensaje acaba en el log de la función: tiene que bastar para saber qué falló. fetch de Node
// guarda la causa de un fallo de red (ENOTFOUND, ECONNRESET…) en `cause`, no en el mensaje.
function conCausa(error) {
  const causa = error && error.cause;
  if (!causa) return String(error && error.message ? error.message : error);
  return error.message + " (" + [causa.code, causa.message].filter(Boolean).join(": ") + ")";
}

async function pedirJson(fetchFn, url, token) {
  let respuesta;
  try {
    respuesta = await fetchFn(url, { headers: { Authorization: "Bearer " + token } });
  } catch (error) {
    throw new Error("No se pudo llamar a " + url + ": " + conCausa(error));
  }
  if (!respuesta.ok) {
    // El cuerpo de error de la API dice el motivo (p. ej. "Access Denied"); nunca trae el token.
    const motivo = (await respuesta.text().catch(() => "")).slice(0, 200);
    throw new Error("La API de Netlify respondió " + respuesta.status + " a " + url + (motivo ? ": " + motivo : ""));
  }
  let datos;
  try {
    datos = await respuesta.json();
  } catch {
    throw new Error("La API de Netlify no devolvió JSON en " + url);
  }
  return { datos, link: respuesta.headers.get("Link") || "" };
}

/**
 * Todos los envíos del formulario `comentarios` del sitio: los verificados y los que el filtro de
 * Netlify marcó como spam, que también se muestran porque ese filtro no se puede apagar y oculta
 * comentarios normales (decisión de Mario). Si falla cualquiera de las dos listas, o tras
 * MAX_PAGINAS páginas de 100 todavía quedan más, falla: una lista cortada escondería comentarios
 * como si no existieran.
 */
export async function leerEnvios({ siteId, token, fetchFn = fetch }) {
  const { datos: formularios } = await pedirJson(fetchFn, `${API}/sites/${siteId}/forms`, token);
  const formulario = Array.isArray(formularios) ? formularios.find((f) => f && f.name === FORMULARIO) : null;
  if (!formulario) {
    throw new Error(`El sitio no tiene el formulario "${FORMULARIO}": ¿está activada la detección de formularios?`);
  }
  const base = `${API}/forms/${formulario.id}/submissions?`;
  const verificados = await leerLista(fetchFn, base, token);
  const spam = await leerLista(fetchFn, base + "state=spam&", token);
  return [...verificados, ...spam];
}

async function leerLista(fetchFn, base, token) {
  const envios = [];
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const url = `${base}per_page=100&page=${pagina}`;
    const { datos, link } = await pedirJson(fetchFn, url, token);
    if (!Array.isArray(datos)) throw new Error("La API de Netlify no devolvió una lista en " + url);
    envios.push(...datos);
    if (!/rel="next"/.test(link)) return envios;
  }
  throw new Error("El formulario tiene más de " + MAX_PAGINAS + " páginas de envíos: sube MAX_PAGINAS o borra envíos viejos");
}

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

/**
 * Handler de GET /.netlify/functions/comentarios?articulo=NN-blog.
 *
 * La CDN guarda cada artículo 60 s, pero cualquier `NN-blog` inventado es otra entrada de
 * caché. Para que eso no multiplique las llamadas a la API de Netlify, cada instancia guarda
 * en memoria la lista de envíos durante `ttlMs` y la reutiliza para todos los artículos.
 * Los fallos no se guardan: la siguiente petición vuelve a intentarlo.
 */
export function crearHandler({ ahora = Date.now, ttlMs = 60_000 } = {}) {
  let guardado = null; // { siteId, hasta, envios }

  async function envios(siteId, token) {
    if (guardado && guardado.siteId === siteId && ahora() < guardado.hasta) return guardado.envios;
    const leidos = await leerEnvios({ siteId, token });
    guardado = { siteId, hasta: ahora() + ttlMs, envios: leidos };
    return leidos;
  }

  return async function handler(req, context) {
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
      return json(comentariosPublicos(await envios(siteId, token), articulo), 200, CON_CACHE);
    } catch (error) {
      return noDisponible(conCausa(error));
    }
  };
}
