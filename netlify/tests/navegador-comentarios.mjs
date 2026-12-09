// Comprobaciones de la sección de comentarios en un Chrome real, por el protocolo de depuración
// (CDP). No es un *.test.mjs: necesita Chrome y el servidor de prueba, así que `node --test` no lo
// corre. Úsalo después de tocar comentarios.js o la función. Sin dependencias (Node 22).
//
//   1. node netlify/tests/servidor-prueba.mjs                      (en otra terminal)
//   2. "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new \
//        --remote-debugging-port=9333 --user-data-dir="$(mktemp -d)" about:blank
//   3. node netlify/tests/navegador-comentarios.mjs
//
// Variables: BASE (por defecto http://127.0.0.1:8787) y CDP (por defecto http://127.0.0.1:9333).
// Sale con 1 si alguna comprobación falla.
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const CDP = process.env.CDP || "http://127.0.0.1:9333";
const ENVIADO = "Comentario enviado. Los demás lectores lo verán en unos minutos.";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lista = await (await fetch(CDP + "/json/list")).json();
const pagina = lista.find((t) => t.type === "page");
const ws = new WebSocket(pagina.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));

let id = 0;
const pendientes = new Map();
const consola = [];
const posts = [];
let cargas = 0;
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pendientes.has(m.id)) {
    pendientes.get(m.id)(m);
    pendientes.delete(m.id);
    return;
  }
  if (m.method === "Runtime.consoleAPICalled") {
    consola.push(m.params.type + ": " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
  } else if (m.method === "Runtime.exceptionThrown") {
    consola.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  } else if (m.method === "Log.entryAdded") {
    consola.push("log-" + m.params.entry.level + ": " + m.params.entry.text);
  } else if (m.method === "Network.requestWillBeSent" && m.params.request.method === "POST") {
    posts.push(m.params.request.url);
  } else if (m.method === "Page.loadEventFired") {
    cargas++;
  }
});
function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const n = ++id;
    pendientes.set(n, (m) => (m.error ? reject(new Error(method + ": " + m.error.message)) : resolve(m.result)));
    ws.send(JSON.stringify({ id: n, method, params }));
  });
}
async function ev(expr) {
  const r = await cdp("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error("eval: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
}
async function esperar(expr, ms = 8000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    try { if (await ev(expr)) return true; } catch {}
    await sleep(100);
  }
  return false;
}
async function ir(ruta) {
  const antes = cargas;
  await cdp("Page.navigate", { url: BASE + ruta });
  const fin = Date.now() + 10000;
  while (cargas === antes && Date.now() < fin) await sleep(50);
}
async function recargar() {
  const antes = cargas;
  await cdp("Page.reload", { ignoreCache: true });
  const fin = Date.now() + 10000;
  while (cargas === antes && Date.now() < fin) await sleep(50);
}
const HIDRATADO = (sel) => `(() => { const n = document.querySelector(${JSON.stringify(sel)}); return !!n && Object.keys(n).some(k => k.startsWith("__reactFiber$")); })()`;
const CLIC_ULTIMO = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].pop().click()`;
const ENVIAR = (nombre, comentario) => `(() => { const s = document.getElementById("comentarios-blog");
  s.querySelector("#cb-nombre").value = ${JSON.stringify(nombre)}; s.querySelector("#cb-comentario").value = ${JSON.stringify(comentario)};
  s.querySelector("button[type=submit]").click(); })()`;
const ESTADO = `document.querySelector("#comentarios-blog .cb-estado")?.textContent`;
const LISTA = `(() => { const s = document.getElementById("comentarios-blog");
  return { titulo: s.querySelector("h2").textContent, nombres: [...s.querySelectorAll("li strong")].map(n => n.textContent) }; })()`;
const resultados = [];
function check(nombre, ok, detalle = "") {
  resultados.push((ok ? "OK   " : "FALLA") + " " + nombre + (detalle ? " — " + detalle : ""));
}

await cdp("Page.enable");
await cdp("Runtime.enable");
await cdp("Log.enable");
await cdp("Network.enable");
await cdp("Network.setCacheDisabled", { cacheDisabled: true });
await ir("/");
await ev(`sessionStorage.clear()`);

// 1 y 2. Carga directa
await ir("/blog/13-blog");
let ok = await esperar(`document.querySelectorAll("article > #comentarios-blog li").length === 3`);
const d1 = await ev(`(() => {
  const s = document.getElementById("comentarios-blog");
  const textos = [...s.querySelectorAll(".cb-texto")];
  return { titulo: s.querySelector("h2").textContent,
           xss: textos.some(t => t.textContent === "<script>alert(1)</script>"),
           scripts: s.querySelectorAll("ol script").length,
           preline: getComputedStyle(textos[2]).whiteSpace,
           salto: textos[2].innerText.includes("\\n"),
           hidratado: Object.keys(document.querySelector("article")).some(k => k.startsWith("__reactFiber$")),
           secciones: document.querySelectorAll("#comentarios-blog").length };
})()`);
check("1 carga directa: 3 comentarios dentro de <article>", ok && d1.titulo === "💬 Comentarios (3)" && d1.secciones === 1, JSON.stringify(d1));
check("1 el <script> se ve como texto", d1.xss && d1.scripts === 0);
check("1 el salto de línea se respeta", d1.preline === "pre-line" && d1.salto);
await sleep(500);
const hidr = consola.filter((l) => /hydrat|did not match|Text content does not match/i.test(l));
check("2 sin errores de hidratación (y React hidrató)", hidr.length === 0 && d1.hidratado, hidr.join(" | "));

// 3. Desde el listado (navegación del cliente)
await ir("/blog");
await esperar(HIDRATADO('a[href="/blog/13-blog"]'));
await ev(`window.__marca = 3`);
await ev(CLIC_ULTIMO('a[href="/blog/13-blog"]'));
ok = await esperar(`location.pathname === "/blog/13-blog" && document.querySelectorAll("article > #comentarios-blog li").length === 3`);
check("3 desde /blog con clic en Leer Artículo, sin recarga", ok && (await ev(`window.__marca === 3`)));

// 4. Desde la portada
await ir("/");
await esperar(HIDRATADO('a[href="/blog"]'));
await ev(`window.__marca = 4`);
await ev(`document.querySelector('a[href="/blog"]').click()`);
await esperar(`location.pathname === "/blog" && !!document.querySelector('a[href="/blog/13-blog"]')`);
await esperar(HIDRATADO('a[href="/blog/13-blog"]'), 3000);
await ev(CLIC_ULTIMO('a[href="/blog/13-blog"]'));
ok = await esperar(`location.pathname === "/blog/13-blog" && document.querySelectorAll("article > #comentarios-blog li").length === 3`);
check("4 portada → Blog → artículo", ok && (await ev(`window.__marca === 4`)));

// 4b. Artículo sin comentarios desde /pages/2
await ir("/pages/2");
await esperar(HIDRATADO('a[href="/blog/11-blog"]'));
await ev(`window.__marca = 40`);
await ev(CLIC_ULTIMO('a[href="/blog/11-blog"]'));
ok = await esperar(`location.pathname === "/blog/11-blog" && /Todavía no hay comentarios. Sé el primero en comentar./.test(document.querySelector("#comentarios-blog")?.textContent || "")`);
const d4 = await ev(`({ titulo: document.querySelector("#comentarios-blog h2")?.textContent, marca: window.__marca })`);
check("4b /pages/2 → 11-blog: mensaje de vacío y (0)", ok && d4.titulo === "💬 Comentarios (0)" && d4.marca === 40, JSON.stringify(d4));

// 5. Entre artículos: /blog → 13 → Volver al blog → 12 (la función falla)
await ir("/blog");
await esperar(HIDRATADO('a[href="/blog/13-blog"]'));
await ev(`window.__marca = 5`);
await ev(CLIC_ULTIMO('a[href="/blog/13-blog"]'));
await esperar(`location.pathname === "/blog/13-blog" && document.querySelectorAll("#comentarios-blog li").length === 3`);
await esperar(`!![...document.querySelectorAll("button")].find(b => /Volver al blog/.test(b.textContent))`);
await ev(`[...document.querySelectorAll("button")].find(b => /Volver al blog/.test(b.textContent)).click()`);
await esperar(`location.pathname === "/blog" && !!document.querySelector('a[href="/blog/12-blog"]')`);
await esperar(HIDRATADO('a[href="/blog/12-blog"]'), 3000);
await ev(CLIC_ULTIMO('a[href="/blog/12-blog"]'));
ok = await esperar(`location.pathname === "/blog/12-blog" && /No se pudieron cargar los comentarios/.test(document.querySelector("#comentarios-blog")?.textContent || "")`);
const d5 = await ev(`({ n: document.querySelectorAll("#comentarios-blog").length, art: document.querySelector("#comentarios-blog")?.dataset.articulo, vacio: /Todavía no hay/.test(document.body.textContent), marca: window.__marca })`);
check("5 13-blog → Volver al blog → 12-blog: error de carga, sin restos de 13", ok && d5.n === 1 && d5.art === "12-blog" && !d5.vacio && d5.marca === 5, JSON.stringify(d5));

// 5b. Cambiar de artículo antes de que lleguen los comentarios del anterior (800 ms)
await ir("/blog");
await esperar(HIDRATADO('a[href="/blog/13-blog"]'));
await ev(CLIC_ULTIMO('a[href="/blog/13-blog"]'));
await esperar(`location.pathname === "/blog/13-blog"`, 3000);
await sleep(150);
await ev(`history.back()`);
await esperar(`location.pathname === "/blog" && !!document.querySelector('a[href="/blog/12-blog"]')`, 3000);
await esperar(HIDRATADO('a[href="/blog/12-blog"]'), 3000);
await ev(CLIC_ULTIMO('a[href="/blog/12-blog"]'));
ok = await esperar(`location.pathname === "/blog/12-blog" && /No se pudieron cargar/.test(document.querySelector("#comentarios-blog")?.textContent || "")`);
await sleep(1200);
const d5b = await ev(`({ n: document.querySelectorAll("#comentarios-blog").length, art: document.querySelector("#comentarios-blog")?.dataset.articulo,
  de13: [...document.querySelectorAll(".cb-texto")].some(t => /Muy claro el punto/.test(t.textContent)) })`);
check("5b 13 → atrás antes de 800 ms → 12: la respuesta tardía de 13 no se pinta", ok && d5b.n === 1 && d5b.art === "12-blog" && !d5b.de13, JSON.stringify(d5b));

// 6. Cambio rápido: entrar a 13 y volver antes de 800 ms
await ir("/blog");
await esperar(HIDRATADO('a[href="/blog/13-blog"]'));
await ev(CLIC_ULTIMO('a[href="/blog/13-blog"]'));
await esperar(`location.pathname === "/blog/13-blog"`, 3000);
await sleep(150);
await ev(`history.back()`);
await esperar(`location.pathname === "/blog"`, 3000);
await sleep(1500);
const d6 = await ev(`({ ruta: location.pathname, secciones: document.querySelectorAll("#comentarios-blog").length, textos: document.querySelectorAll(".cb-texto").length })`);
check("6 volver antes de que lleguen los comentarios: nada queda fuera del artículo", d6.ruta === "/blog" && d6.secciones === 0 && d6.textos === 0, JSON.stringify(d6));

// 7. Envío correcto, con la lista ya cargada
await ir("/blog/13-blog");
await esperar(`document.querySelectorAll("#comentarios-blog li").length === 3`);
const p7 = posts.length;
await ev(ENVIAR("Mario Prueba", "Hola\nmundo"));
ok = await esperar(`${ESTADO} === ${JSON.stringify(ENVIADO)}`);
const d7 = await ev(`(() => { const s = document.getElementById("comentarios-blog"); const li = [...s.querySelectorAll("li")];
  return { n: li.length, ultimo: li.at(-1).textContent, titulo: s.querySelector("h2").textContent,
           nombre: s.querySelector("#cb-nombre").value, comentario: s.querySelector("#cb-comentario").value }; })()`);
check("7 envío correcto: al final, recuento, formulario vacío, «Comentario enviado…»", ok && d7.n === 4 && d7.ultimo.includes("Mario Prueba") && d7.titulo === "💬 Comentarios (4)" && !d7.nombre && !d7.comentario && posts.length === p7 + 1, JSON.stringify(d7));

// 8. Doble clic
const p8 = posts.length;
await ev(`(() => { const s = document.getElementById("comentarios-blog");
  s.querySelector("#cb-nombre").value = "Doble"; s.querySelector("#cb-comentario").value = "Un solo envío";
  const b = s.querySelector("button[type=submit]"); b.click(); b.click(); })()`);
await esperar(`document.querySelectorAll("#comentarios-blog li").length === 5`);
await sleep(500);
check("8 doble clic: un solo POST", posts.length === p8 + 1 && (await ev(`document.querySelectorAll("#comentarios-blog li").length`)) === 5, "POSTs: " + (posts.length - p8));

// 7c. Al recargar, lo enviado sigue ahí aunque la lista servida aún no lo traiga
await recargar();
ok = await esperar(`document.querySelectorAll("#comentarios-blog li").length === 5`);
const d7c = await ev(LISTA);
check("7c recargar tras enviar: los dos enviados siguen, al final y sin duplicar", ok && d7c.titulo === "💬 Comentarios (5)" && d7c.nombres.slice(-2).join() === "Mario Prueba,Doble", JSON.stringify(d7c));

// 7b. Enviar antes de que llegue la lista: el repintado no lo borra
await ev(`sessionStorage.clear()`);
await recargar();
await esperar(`!!document.querySelector("#comentarios-blog #cb-nombre") && /Cargando/.test(document.querySelector("#comentarios-blog .cb-aviso").textContent)`, 5000);
await ev(ENVIAR("Rápida", "Antes de la lista"));
await esperar(`${ESTADO} === ${JSON.stringify(ENVIADO)}`, 3000);
ok = await esperar(`document.querySelectorAll("#comentarios-blog li").length === 4`);
await sleep(300);
const d7b = await ev(LISTA);
check("7b enviar antes de que llegue la lista: queda el último y la lista llega entera", ok && d7b.titulo === "💬 Comentarios (4)" && d7b.nombres.join() === "Ana Pérez,Intruso,Luis,Rápida", JSON.stringify(d7b));

// 9. Fallo de envío
await ev(ENVIAR("fallo", "texto que no se pierde"));
ok = await esperar(`${ESTADO} === "No se pudo publicar el comentario. Inténtalo de nuevo."`);
const d9 = await ev(`(() => { const s = document.getElementById("comentarios-blog");
  return { c: s.querySelector("#cb-comentario").value, n: s.querySelector("#cb-nombre").value, boton: s.querySelector("button[type=submit]").disabled }; })()`);
check("9 fallo de envío: error y el texto se conserva", ok && d9.c === "texto que no se pierde" && d9.n === "fallo" && !d9.boton, JSON.stringify(d9));

// 10. Validación
const p10 = posts.length;
await ev(ENVIAR("", "hola"));
ok = await esperar(`${ESTADO} === "Escribe tu nombre."`, 2000);
check("10 nombre vacío: «Escribe tu nombre.» y sin envío", ok && posts.length === p10);

// 11. Otras páginas sin sección
const sin = [];
for (const ruta of ["/", "/blog", "/pages/2"]) {
  await ir(ruta);
  await sleep(1200);
  if (await ev(`!!document.getElementById("comentarios-blog")`)) sin.push(ruta);
}
check("11 /, /blog y /pages/2 sin sección", sin.length === 0, sin.join(", "));

console.log(resultados.join("\n"));
// Errores provocados a propósito: el 502 de 12-blog y el 500 del envío «fallo». `HOLA` lo
// escribe el propio blog (chunk de /blog), no los comentarios.
const esperados = /comentarios: no se (pudieron cargar|pudo enviar)|Failed to load resource: the server responded with a status of (500|502)|^log: HOLA$/;
console.log("\nConsola (sin lo esperado):\n" + (consola.filter((l) => !esperados.test(l)).join("\n") || "(vacía)"));
ws.close();
process.exit(resultados.some((r) => r.startsWith("FALLA")) ? 1 : 0);
