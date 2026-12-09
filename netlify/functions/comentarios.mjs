// GET /.netlify/functions/comentarios?articulo=NN-blog
// Devuelve los comentarios publicables de un artículo: [{ nombre, comentario, fecha }].
// Los lee de Netlify Forms con el token NETLIFY_COMENTARIOS_TOKEN, que nunca sale de aquí.
// La lógica y su caché en memoria están en ../lib/comentarios.mjs.
import { crearHandler } from "../lib/comentarios.mjs";

export default crearHandler();
