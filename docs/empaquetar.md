# Empaquetar «Con lo que hay» para Google Play y App Store (Acción 1.03)

La app ya es una «app web instalable» (PWA): tiene ficha (`manifest.json`), iconos, atajos,
capturas de pantalla y funciona sin conexión (`sw.js`). Con eso se puede meter en las tiendas
sin reescribirla.

## Android (Google Play) · cuando exista la cuenta de desarrollador (1.02)

1. Entrar en https://www.pwabuilder.com y escribir `https://conloquehay.vercel.app` (o el dominio propio, 1.01).
2. «Package for stores» → **Android**. Datos recomendados:
   - Nombre del paquete: `es.conloquehay.app` (no se puede cambiar después).
   - Nombre: «Con lo que hay». Versión: 1.0.0 (código 1).
   - Clave de firma: «Create new». **Guardar el ZIP descargado en un sitio seguro**: sin esa clave no se pueden publicar actualizaciones.
3. El ZIP trae un `.aab` (lo que se sube a Google Play) y un `assetlinks.json`.
4. Pasar a Claude el contenido de `assetlinks.json` (no la clave): se pone en `.well-known/assetlinks.json` de la web. Sirve para que la app se abra a pantalla completa, sin barra del navegador.
5. En Play Console → Configuración → Integridad de la aplicación, copiar la huella **SHA-256 de la clave de firma de apps** y pasársela también a Claude: se añade al mismo archivo.
6. Subir el `.aab` a una **prueba cerrada**: las cuentas personales nuevas necesitan 12 personas probándola durante 14 días seguidos antes de poder publicar (acción 1.09).

## iPhone (App Store) · fase F2 (2.02 y 2.03)

- Hace falta la cuenta de Apple Developer (99 $/año) y un Mac con Xcode (o un servicio de compilación en la nube).
- PWABuilder también genera el proyecto para iOS. Alternativa: Capacitor, que además permite avisos de caducidad nativos (segunda mitad de 1.05) y las voces mejoradas del iPhone.

## Lo que ya está listo en la web

- `manifest.json`: nombre, idioma, iconos normales y «maskable» (Android los recorta en círculo o cuadrado), atajos (Cocinar, Compra, Mi cocina) y 3 capturas.
- `vercel.json`: `sw.js` y `manifest.json` sin caché, y `assetlinks.json` con el tipo correcto cuando exista.
- `screenshots/`: capturas 780×1688 hechas con datos de ejemplo (sirven de base para la ficha de la tienda, 1.04).
