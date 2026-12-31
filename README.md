# Con lo que hay (versión de prueba)

App web de recetas completas con lo que tienes en casa y los utensilios de tu cocina.

- Web estática (`index.html`), instalable en el móvil.
- Usuarios, datos y servidor de IA en Supabase (proyecto `conloquehay`).
- Registro solo con código de invitación.

Publicada en https://conloquehay.vercel.app

## Modo sin conexión (Acción 1.05)

- `sw.js` guarda la app (página, iconos, fuentes y librería) para abrirla sin internet.
  La página se pide siempre primero a internet, así las novedades llegan al momento.
- Los datos del usuario se copian en el móvil (`localStorage`, clave `clqh_datos_<id>`).
  Lo que se cambia sin conexión queda pendiente (`clqh_pend_<id>`) y se sube al volver internet.
- La copia del móvil se borra al cerrar sesión o al borrar la cuenta.

## Modo familiar (Acción 2.07)

- Migración `supabase/migrations/20261218_accion_2_07_familia.sql` (tablas `familia` y `familia_codigos`, funciones `crear_codigo_familia`, `unirse_familia`, `mi_familia`, y políticas para que quien ayuda lea y cambie `user_data` de esa cocina, sin poder borrarla).
- En la app: Perfil → Modo familiar. La cocina que se está viendo se guarda en `sessionStorage` (`clqh_cocina`).

## Versión para empresas y centros (Acción 2.09, primera parte)

- Migración `supabase/migrations/20261218_accion_2_09_b2b.sql`: `organizaciones` (nombre, color, logo, mensaje, código, máximo de personas) y `org_miembros`. Funciones `mi_org`, `unirse_org`, `salir_org` y `panel_org` (solo totales y solo con 5 personas o más).
- La función `registro` acepta también el código de una organización.
- Alta de clientes a mano: `supabase/b2b_alta_cliente.sql` (no subir códigos reales).

## Buscar un plato y añadir recetas con un enlace (Acción 0.16, segunda tanda)

- Cocinar → «Quiero una receta concreta» (también en modo fácil): se escribe o se dicta un plato o una petición entera («una salsa para un pollo relleno que se come frío»). La petición viaja también al escribir la receta completa. Primero salen las recetas propias que coinciden (sin IA) y después 4 opciones de la IA con lo que falta. «Elegir los ingredientes»: se tocan en la lista o se reconocen con una foto (una consulta más; no cambia la despensa) y se usan «Como base» o «Solo con esto» (más agua, sal, pimienta y aceite). Gasta una consulta diaria por búsqueda, y otra por cada «Buscar otras parecidas» o receta completa.
- Recetario → «+ Añadir receta» → «Enlace»: `api/leer-enlace.js` (función de Vercel, se publica sola con la web) lee la página y la IA la ordena. Solo responde a usuarios con sesión, no guarda nada y no abre direcciones internas. La receta guarda la dirección original en `enlace`.

### Vídeos de YouTube, Instagram y TikTok

- **YouTube**: con la variable `YOUTUBE_API_KEY` en Vercel se lee la descripción con la API oficial (YouTube Data API v3). Sin ella se intenta leer la página, y YouTube puede bloquearlo. Si la descripción no trae la receta pero enlaza a una web que sí, se lee esa web.
- **TikTok**: ficha pública (oEmbed). **Instagram y Facebook**: no permiten la lectura automática, así que se ofrece captura, pegar el texto o guardar solo el vídeo.
- **Fotos y capturas** (`prep` en `index.html`): se comprueba que la imagen preparada no salga en blanco (pasa en algunos móviles); si sale, se prueba por otro camino y al final se envía la original sin sus datos ocultos. Cada fallo tiene su aviso y deja un evento `foto_fallo`, `foto_original` o `receta_foto_sin`.
- Sin receta escrita no se inventan cantidades. Un vídeo guardado sin receta se completa después desde su ficha.
- **Compartir en Android**: `share_target` en `manifest.json`. `sw.js` recibe el envío en `/compartir`, lo deja en la caché `clqh-compartido` y la página lo recoge y lo borra. Solo funciona con la app instalada; iPhone no lo admite en apps web.
- **Portada del vídeo**: en recetas de YouTube se muestra la portada del propio vídeo, pedida a YouTube al abrir la receta. No se guarda, recorta ni tapa, y enlaza al vídeo (normas de YouTube). Si falla, sale la foto orientativa o los dibujos.
