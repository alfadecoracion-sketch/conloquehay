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
