# Repite · servidor de avisos

Avisa de que ha acabado el descanso con el móvil bloqueado y con música puesta. Una web no puede programar una notificación por sí sola; este servidor guarda el mensaje hasta la hora y lo entrega a Apple, Google, Mozilla o Microsoft.

- **Gratis.** Cabe en el plan gratuito de Cloudflare (Workers y Durable Objects). No hay que renovarlo.
- **Privado.** El móvil cifra y firma cada mensaje. Aquí no hay claves, ni textos legibles, ni lista de usuarios. El mensaje se borra al enviarse o al saltar el descanso, y un día después no queda nada.
- **Solo para tu app.** Únicamente responde a la dirección escrita en `ORIGIN`.

## Publicarlo

[![Publicar en Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/4nk1tb/rutina-cliente1/tree/main/aviso)

1. Pulsa el botón, entra en Cloudflare o crea una cuenta gratuita, y conecta GitHub cuando lo pida.
2. Deja los datos como vienen y confirma. Cloudflare copia esta carpeta en un repositorio tuyo y la publica.
3. Abre la dirección que te da, parecida a `https://repite-aviso.TU-NOMBRE.workers.dev`. Debe decir que funciona.
4. Escribe esa dirección en `RELAY`, en `push.js` de la app, cambia `CACHE_NAME` en `sw.js` y publica la app.

Con un ordenador también sirve `npx wrangler deploy` dentro de esta carpeta.

Si la app no está en `https://4nk1tb.github.io`, cambia `ORIGIN` en `wrangler.jsonc`.
