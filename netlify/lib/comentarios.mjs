// Lógica de los comentarios del blog: qué envíos de Netlify Forms se muestran y cómo se leen.
// La usa netlify/functions/comentarios.mjs. Sin dependencias: fetch nativo de Node.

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

async function pedirJson(fetchFn, url, token) {
  const respuesta = await fetchFn(url, { headers: { Authorization: "Bearer " + token } });
  if (!respuesta.ok) {
    throw new Error("La API de Netlify respondió " + respuesta.status + " a " + url);
  }
  return { datos: await respuesta.json(), link: respuesta.headers.get("Link") || "" };
}

/** Todos los envíos verificados del formulario `comentarios` del sitio, recorriendo las páginas. */
export async function leerEnvios({ siteId, token, fetchFn = fetch }) {
  const { datos: formularios } = await pedirJson(fetchFn, `${API}/sites/${siteId}/forms`, token);
  const formulario = Array.isArray(formularios) ? formularios.find((f) => f && f.name === FORMULARIO) : null;
  if (!formulario) {
    throw new Error(`El sitio no tiene el formulario "${FORMULARIO}": ¿está activada la detección de formularios?`);
  }
  const envios = [];
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const url = `${API}/forms/${formulario.id}/submissions?per_page=100&page=${pagina}`;
    const { datos, link } = await pedirJson(fetchFn, url, token);
    if (!Array.isArray(datos)) throw new Error("La API de Netlify no devolvió una lista en " + url);
    envios.push(...datos);
    if (!/rel="next"/.test(link)) break;
  }
  return envios;
}
