# Comentarios del blog: decisiones y detalles pendientes

- **Fecha:** 9 de diciembre de 2026.
- **Deploy de producción:** commit `42fa24f` en `main` («deploy: comentarios en los artículos - 9/12/2026»).
- **Diseño y plan completos:** fuera del repo, en `~/.claude/skills/articulo-cientifico-blog/docs/2026-12-09-comentarios-design.md` y `2026-12-09-comentarios-plan.md`.
- **Cómo moderar, errores y vuelta atrás:** sección «8. Comentarios» del `SKILL.md` de la habilidad `articulo-cientifico-blog`.

Este archivo está dentro de `netlify/` para que no se publique: Netlify sirve el repo entero, y la regla `/netlify/*  /404.html  404!` de `_redirects` devuelve 404 para esta carpeta.

## Decisiones de Mario

- Solo comentarios. El blog sigue siendo estático: no se pasan los artículos a una base de datos ni se rehace la app.
- Un formulario con nombre y comentario, sin login y sin email. Los dos se publican juntos, solo si el lector envía el formulario.
- Netlify Forms y una función que lista los comentarios. Se descartaron una función propia con Netlify Blobs y un servicio externo (Supabase, Disqus).
- Los comentarios se publican al instante, sin aprobación previa.
- Los demás lectores ven un comentario nuevo o borrado en 3 minutos como mucho. Las cachés no se acortan, porque eso haría ejecutar más la función.
- Después de enviar, el lector ve «Comentario enviado. Los demás lectores lo verán en unos minutos.».
- **Sin filtro de spam que esconda comentarios** (cambio tras el deploy de rama). El filtro de Netlify no se puede apagar y ocultó un comentario normal de prueba, así que la función muestra también la lista de spam. La única moderación es borrar a mano en Netlify, en la lista donde esté el comentario. Se mantiene la regla de enlaces, porque el formulario avisa antes de enviar.
- Producción en un solo push: cada deploy de producción gasta 15 créditos.
- El token `NETLIFY_COMENTARIOS_TOKEN` lo gestiona Mario. Claude nunca lo ve, lo pide, lo pega ni lo escribe.

## Decisiones tomadas durante la implementación

Cada una dice qué se decidió, por qué y qué cuesta si fue un error.

### Repo y proceso

1. **La rama local se llama `worktree-comentarios` y se subió como `comentarios`.** Así la URL del deploy de rama es `comentarios--blogstatic.netlify.app`. Coste: ninguno.
2. **En el plan, «Tarea N» pasó a «Task N».** Las herramientas de seguimiento solo reconocen esa palabra. Coste: ninguno.
3. **La copia de trabajo vive en `~/Documents/blog/.claude/worktrees/`.** `.claude/` y `.superpowers/` se excluyen solo en el clon local (`.git/info/exclude`), para que un `git add -A` en `main` no los suba. Coste: ninguno para el sitio.
4. **Los tests se lanzan con `node --test "netlify/tests/*.test.mjs"`.** Con la carpeta sola falla en Node 22. Coste: ninguno.
5. **Las tareas 3 y 5 se hicieron en la copia de trabajo de la habilidad, no en el blog.** Coste: ninguno.

### Función (`netlify/lib/comentarios.mjs`)

6. **Se corrigió un test de paginación del plan.** Buscaba `page=1` dentro de `per_page=100` y siempre servía la página 1. Coste: ninguno.
7. **`.me` no cuenta como dominio de spam.** «Hola.Me encantó», sin espacio, habría ocultado un comentario normal. Coste: un enlace `algo.me` se vería.
8. **Caché de 60 s en memoria de la lista de envíos.** Cualquier `NN-blog` inventado era una clave nueva de la CDN y llamaba a la API de Netlify. Los fallos no se guardan. No hay lista de artículos válidos, porque no hay build que la genere. Coste: cada arranque en frío lee la API una vez, y una avalancha sigue costando ejecuciones de la función, que son baratas.
9. **La lectura del encabezado `Link` de Netlify no cambia.** Su formato está documentado. Solo el tope de 50 páginas pasa a ser un error. Coste: ninguno.
10. **El error del tope de 50 páginas no dice en qué lista ocurre.** `SKILL.md` manda mirar en Forms cuál de las dos es. Coste: añadirlo al mensaje es una línea.
11. **Las dos listas, verificados y spam, se leen una tras otra.** Sigue la interfaz del plan. Coste: un envío que cambia de lista durante la lectura puede faltar hasta 60 s.
12. **Los desajustes de páginas si se añaden o borran envíos durante una lectura no se tratan.** Ya pasaba antes, y la siguiente lectura lo corrige. Coste: despreciable.
13. **El spam de bots sin enlaces se ve en público hasta que se borra.** Es consecuencia de la decisión de Mario de no esconder la lista de spam. Coste: si molesta, `ACTIVOS = false` o volver a ocultar la lista de spam.

### Script del lector (`comentarios.js`)

14. **Hay más tests de los que decía el plan.** Se añadieron por la caché y por el aviso de enlaces. Coste: ninguno.
15. **Los estilos van dentro de la sección, no en `<head>`.** React hidrata el documento entero, y un nodo ajeno en `<head>` puede romper la hidratación. Coste: unos cientos de bytes repetidos en cada montaje.
16. **La sección muestra «Cargando comentarios…» mientras llega la lista.** Un título vacío parecería roto. Coste: un texto más.
17. **El formulario avisa de los enlaces antes de enviar,** con la misma regla que la función: «Quita los enlaces: los comentarios con enlaces no se publican.». Si no, el lector creería que se publicó. Coste: ninguno.
18. **Lo enviado antes de que llegue la lista se conserva al repintarla.** Coste: ninguno.
19. **El comentario propio se guarda 5 minutos en la sesión del navegador,** para que no desaparezca si el lector recarga mientras dura la caché. Al principio solo se conservaba en la misma sección montada. Coste: ninguno.
20. **Las comprobaciones de navegador se hicieron con Chrome sin ventana, por CDP.** La sesión no tenía herramientas de navegador. Pasaron todas, y quedaron en `netlify/tests/navegador-comentarios.mjs`. Coste: ninguno.

### Habilidad `articulo-cientifico-blog`

21. **Su descripción incluye las preguntas sobre comentarios** (borrar o moderar, «No se pudieron cargar los comentarios», token, artículo sin sección). Sin eso, una pregunta sobre comentarios en otra sesión no cargaría la sección 8. Coste: la habilidad se carga en alguna pregunta más.
22. **La sección 8 dice que un comentario borrado desaparece en 3 minutos como mucho.** Se suman la CDN (60 s más 60 s) y la caché en memoria de la función (60 s). Coste: se espera más de lo necesario.
23. **La sección 8 dice que un token renovado solo llega a la función con un deploy nuevo.** Las variables de entorno de las funciones se fijan al desplegar. Coste: como mucho, un deploy de más.
24. **La sección 8 avisa de que la vista previa local siempre muestra «No se pudieron cargar los comentarios».** El servidor de vista previa no tiene la función. Coste: ninguno.
25. **Frase sobre el spam en el límite de envíos.** Ahora dice «Los envíos que Netlify marca como spam también cuentan». Coste: puede exagerar el recuento en los planes antiguos.

### Revisión final

26. **Puntos que el revisor no juzgó y se comprobaron en el deploy de rama:**
    - que la CDN guarda la respuesta de la función;
    - que Netlify empaqueta la función sin comando de build;
    - que un comentario de varias líneas se guarda bien: el navegador envía cada salto como un solo carácter.

    Coste: si la CDN no guardara la respuesta, cada visita ejecutaría la función, con pocos créditos. Un comentario de varias líneas muy cerca de los 1500 caracteres podría quedar oculto.
27. **Se quedan como están, porque el diseño los acepta o solo afectan a pruebas o al aspecto:**
    - qué dominios cubre la regla de enlaces;
    - que no haya límite de envíos ni CAPTCHA;
    - las lecturas en frío;
    - que las fechas salgan en la zona horaria del lector;
    - que el servidor de pruebas falle con URLs mal formadas.

    Coste: pequeño.
28. **El cambio de la lista de spam (Task 7) se hizo sin otra revisión del plan,** después del «continúa» de Mario al aprobar el diseño. Coste: rehacerla, sin gastar deploys.

### Despliegue

29. **El commit de producción se creó desde la copia de trabajo,** con `git commit-tree` sobre `origin/main` (`2a5fb11`). La sesión no podía usar git en `~/Documents/blog`. El árbol es idéntico al de la rama. Coste: el `main` local de `~/Documents/blog` queda por detrás de GitHub hasta un `git pull --ff-only`.

## Detalles menores pendientes

Ninguno impide que los comentarios funcionen. Quedan aquí por si algún día se quieren corregir.

1. A lo que no es GET, la función responde «Método no permitido»; el plan decía «Comentarios no disponibles».
2. El test de `formatearFecha` depende de la zona horaria del equipo: falla con `TZ=Asia/Tokyo` y pasa en la de Mario.
3. Pasan las reglas de la función un nombre hecho solo de caracteres invisibles (de ancho cero) y un comentario con muchas líneas en blanco.
4. El `maxlength` del campo de comentario corta sin avisar un texto pegado que pasa del límite.
5. Al ir hacia delante en el navegador, el evento `popstate` puede montar la sección un instante en una tarjeta del listado, con una petición de más.
6. Si la lista no carga y el lector envía un comentario, el título muestra un recuento.
7. Las llamadas a la API de Netlify y el envío del formulario no tienen tiempo límite.
8. Cuatro casos raros de manejo de errores:
   - si la API devuelve algo que no es una lista de formularios, el log dice que falta el formulario;
   - una excepción al pintar tras un envío correcto cae en el aviso de fallo;
   - la respuesta de un envío puede llegar a una sección ya retirada;
   - la espera máxima de 10 s a que React hidrate el artículo (`ESPERA_MAX`) se cuenta desde que carga el script, no desde cada navegación.
9. Redacción de comentarios y textos:
   - `netlify/lib/comentarios.mjs`, cerca de la línea 107, dice que la caché de la CDN dura 60 s; son 60 s más 60 s;
   - los docstrings de `html_pages`, `verify` y `PlantillaError` en la habilidad;
   - la frase «todas las páginas»;
   - la cabecera de `comentarios.js` («fuera del árbol»);
   - el comentario «Misma idea» en las reglas copiadas;
   - «nunca sale de aquí» en `netlify/functions/comentarios.mjs`;
   - el segundo aviso de `verificar` en la sección 8;
   - la fila general de la tabla de errores;
   - cómo se explican los 15 créditos según el tipo de plan;
   - la fila de «Errores comunes» sobre la etiqueta editada a mano;
   - la descripción frente a la sección 8 cuando a un artículo le falta la sección;
   - la cabecera de `servidor-prueba.mjs`;
   - la explicación del orden cerca de la línea 47 de la librería.
10. Tests y comprobaciones:
    - el nombre del test «la función publicada usa el handler con caché» promete más de lo que comprueba;
    - faltan tests de repetidos entre artículos y del campo trampa;
    - `verificar` no comprueba la regla `/netlify/*` de `_redirects`.
11. Ningún test llega al tope de 50 páginas en la lista de spam. Hoy lo cubre el bucle compartido `leerLista`.
12. El diseño dice que leer la lista de spam añade «una llamada más» a la API; en realidad es una más por cada 100 envíos de spam. El spam con enlaces no se ve en el blog y se acumula en **Spam submissions**, así que conviene vaciar esa lista de vez en cuando. `SKILL.md` no lo dice.
13. En `comentarios-funcion.test.mjs`, `new URL(url)` dentro del sustituto de `globalThis.fetch` no pasa `tsc --checkJs` (TS2345). No afecta a la ejecución, y el proyecto no tiene `jsconfig`.
14. Ningún test comprueba que un fallo solo de la lista de spam no se quede en la caché. Lo impide la estructura del código: la caché solo se guarda cuando `leerEnvios` termina bien.
