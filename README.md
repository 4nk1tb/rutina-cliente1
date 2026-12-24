# Repite

Tu entrenamiento, serie a serie. Es una web que se instala en el móvil como una app más: sin cuentas, sin anuncios, sin servicios de pago y con los datos guardados solo en el dispositivo.

## Plan personal incluido

El plan original es **Bear Mode · Reinicio 6 días**: seis sesiones de lunes a sábado, con el domingo libre, para volver tras un parón con prioridad en brazos, pecho, cuádriceps y gemelos. Está en `default-routine.js`. `rutinas/bear-mode-reinicio.json` es la misma rutina para importarla desde **Perfil → Abrir un archivo** sin esperar a una publicación.

## Arrancar en local

Necesitas Node.js 24 o una versión compatible con los comandos de prueba. No hay dependencias que instalar.

```sh
npm run dev
```

Abre http://127.0.0.1:4173. Para comprobar el diseño desde un teléfono de la misma red, ejecuta `npm run dev -- --host` y abre la IP local del ordenador, puerto 4173. Algunas funciones del navegador, como instalar, compartir archivos, copiar imágenes o recibir notificaciones, necesitan HTTPS o localhost.

## Publicar en GitHub Pages

La app se sirve directamente, sin compilación. En **Settings → Pages**, selecciona **Deploy from a branch**, la rama **main** y **/(root)**. El archivo `.nojekyll` evita el procesamiento de Jekyll. Al subir cambios a esa rama, GitHub publica la nueva versión.

La dirección de este repositorio es `https://4nk1tb.github.io/rutina-cliente1/`. Las rutas y el service worker funcionan dentro de ese subdirectorio.

En cada publicación cambia el nombre de `CACHE_NAME` en `sw.js` y, si añades un archivo a la app, ponlo en su lista `ASSETS` (una prueba avisa si falta alguno). Quien ya tenga la app instalada descarga la versión nueva al abrirla y la ve la siguiente vez que entra. Desde la versión 3 no hace falta cerrarla: busca versiones nuevas al volver a la app y las enseña cuando no hay un entrenamiento en marcha.

## Ponerla en el iPhone

1. Abre la dirección en Safari.
2. Pulsa **Compartir** (en iOS 26 suele estar dentro del botón de los tres puntos) y elige **Añadir a pantalla de inicio**.
3. Ábrela desde el icono nuevo. Los entrenamientos se guardan en esa app, no en Safari: si ya tenías datos en Safari, usa antes **Perfil → Guardar una copia** y ábrela después en la app instalada con **Abrir un archivo**. Safari, además, borra lo que guarda una página si se usa siete días sin abrirla; a la app instalada no le ocurre.

## Entrenar

La primera visita ofrece **Tutorial rápido** (4 pasos), **Guía detallada** (7 pasos) o entrar directamente. Señalan los controles reales sin iniciar nada ni tocar tus datos. Se repiten cuando quieras en **Perfil → Ayuda**.

La barra de abajo tiene siempre el siguiente paso en dorado: empezar, marcar la serie que toca, descansar o terminar. Lo hecho se ve en verde.

1. Elige el día (la app propone el que toca) y pulsa **Empezar entrenamiento**. En **Rutina → Editar día** se elige su día de la semana, o ninguno.
2. Cada serie viene con el peso y las repeticiones de la última vez. Cámbialos si hace falta y marca la serie. Se admite 0 kg para ejercicios sin carga.
3. El descanso empieza solo. Puedes añadir 30 segundos o saltarlo. La siguiente serie copia el peso y las repeticiones que acabas de hacer, salvo lo que ya hayas escrito tú.
4. **Terminar entrenamiento** enseña el resumen antes de guardar: duración, series, peso movido y récords. Solo cuentan las series marcadas.
5. Queda en **Historial**. Desde ahí puedes compartirlo como tarjeta, imagen sin fondo o sobre una foto tuya, en tres formatos y dos tonos (**Cambiar el diseño**). En el iPhone, el menú del sistema también la guarda en Fotos.

## El aviso al acabar el descanso

Se ajusta en **Perfil → Al acabar el descanso**. Lo que puede hacer una web en un iPhone, según la documentación y el código de Safari:

| Situación | Qué pasa |
| --- | --- |
| App abierta, con o sin música | Suena una campanada que se mezcla con la música, sin pausarla. En modo silencio puede no oírse. |
| Móvil boca abajo sin bloquear | Lo mismo: la app mantiene la pantalla encendida mientras descansas (iOS 18.4 o posterior). |
| Móvil bloqueado y sin música | Opción «Sonar con el móvil bloqueado». Pausa Spotify o Apple Music al empezar cada descanso. |
| Móvil bloqueado y con música | Solo con una **notificación**, y para eso hace falta el servidor de avisos. |

### Servidor de avisos (opcional)

Un iPhone no deja que una web programe una notificación por su cuenta. La carpeta [`aviso/`](aviso/README.md) contiene un servidor pequeño para la capa gratuita de Cloudflare. Guarda el mensaje cifrado hasta la hora, lo entrega a Apple o a Google y lo borra: no tiene claves, no puede leer el texto y no guarda datos de nadie.

Mientras `RELAY`, en `push.js`, esté vacío, la app no ofrece notificaciones y todo lo demás funciona igual.

## Rutina y progreso

- Crea y edita días y ejercicios desde Rutina, importa una rutina de un entrenador o utiliza el plan original del repositorio. Cambiar el plan conserva el historial.
- Puedes elegir otro plan y cambiarlo a tu gusto: cuerpo entero (2 o 3 días), torso y pierna (4 días) o empuje, tirón y pierna (3 o 6 días).
- La app propone el día que toca según lo último que entrenaste y tu calendario, y calcula cuánto durará.
- Con dos mancuernas introduces el peso de una. El volumen cuenta ambas, y carga, récords y 1RM se muestran por mancuerna. Una sola mancuerna, una barra o una máquina utilizan carga total. Puedes elegir el modo en el editor; el historial mantiene el modo con el que se registró y no compara marcas entre modos distintos.
- Peso máximo, volumen y 1RM aproximado se calculan por ejercicio. Epley se aplica a series de 1–12 repeticiones; una repetición utiliza el peso real. Es una estimación, no una marca medida.
- Los récords comparan sesiones anteriores del mismo ejercicio. La primera sesión establece la referencia.
- Durante el entrenamiento y en Progreso se compara la mejor serie con la última sesión del mismo ejercicio y modo de peso. Con la misma carga se muestra el cambio de repeticiones; con las mismas repeticiones, el cambio de carga. Si cambian ambas, se muestran los dos resultados sin afirmar una mejora. Los registros antiguos sin repeticiones no generan comparaciones inventadas.
- Al superar un récord de carga o de 1RM estimado aparece un aviso breve y una insignia. El descanso empieza primero; desmarcar y volver a completar no repite la celebración. La insignia desaparece si se desmarca la serie que sostenía el récord.
- El resumen semanal cuenta días reales del calendario local. Las siluetas resaltan el grupo muscular principal indicado en los ejercicios realizados; los registros sin grupo se conservan sin inventarlo.
- Un entrenamiento guardado por error se puede borrar desde su detalle, sin tocar el resto del historial.
- Los temas oscuro y claro se eligen en Perfil o con el botón del encabezado.
- El @usuario de Perfil sale en las imágenes que compartes.

## Intercambio de datos

En **Perfil → Tus datos** puedes **Guardar una copia** completa, **Enviar mi rutina** o **Enviar mi historial**. Los archivos JSON tienen versión y se validan antes de importar. La fusión conserva sesiones distintas y evita duplicar importaciones repetidas.

Al abrir el historial de otra persona, **Ver sin mezclar** permite revisar las gráficas y sesiones de un cliente o amigo sin añadirlo a tus datos. Esta consulta es temporal: conserva el archivo para volver a abrirlo.

La app recupera la rutina y las cargas guardadas por la versión anterior (`customRoutineData` y `rutina-fuerza-elegante-v7-final`) cuando se abre en el mismo navegador y origen. También importa sus archivos JSON antiguos. Esos registros no tenían repeticiones ni sesiones completas: se mantienen como cargas antiguas y no se inventan volumen ni 1RM. Las claves originales se conservan; una fuente corrupta se copia para recuperación antes de guardar nuevos datos.

Los datos no se sincronizan entre dispositivos. Guarda una copia para trasladarlos o recuperarlos. Las fotos elegidas se procesan localmente y no se almacenan en el historial.

**Borrar mi historial** pide confirmación y ofrece guardar antes una copia. Elimina entrenamientos, cargas antiguas y copias de recuperación. Conserva rutina, perfil y entrenamiento en marcha. Para recuperarlo después necesitas esa copia.

## Desarrollo y comprobaciones

```sh
npm test
```

No hay compilación ni bibliotecas. Cada archivo tiene un trabajo:

| Archivo | Qué hace |
| --- | --- |
| `app.js` | Pantallas y acciones |
| `data.js` | Migración, cálculos, importar y exportar |
| `plan.js` | Qué día toca, siguiente serie, textos del plan |
| `dock.js` | La barra de abajo |
| `chart.js` | Gráficas |
| `share.js` | Imágenes para compartir |
| `alarm.js` | Sonido y pantalla encendida durante el descanso |
| `push.js` y `aviso/` | Notificación con el móvil bloqueado |
| `motion.js` y `motion.css` | Movimiento |
| `onboarding.js`, `onboarding-state.js` y `onboarding.css` | Guías |
| `default-routine.js` y `routine-templates.js` | Plan original y otros planes |
| `ui.js` | Iconos y formatos |
| `sw.js` | Uso sin conexión y notificaciones |

**Movimiento.** `motion.js` resuelve muelles de verdad y los reproduce con la Web Animations API: gestos de 0,17 a 0,22 s con un rebote del 3 al 8 %. Lo que sale acelera y lo que entra llega en la misma dirección; las palabras de los títulos entran cada 75 ms. Los datos y el temporizador cambian antes que el efecto. Con «Reducir movimiento» solo quedan fundidos y el fondo se para.

**Aspecto.** Los colores, el vidrio, los radios y las curvas son variables al principio de `app.css`. Las dos tipografías (Plus Jakarta Sans y Playfair Display cursiva) van incluidas en `fonts/`, con su licencia, para que la app funcione sin conexión.

**Pruebas.** Cubren el arranque en cada situación (alguien nuevo, con historial, con un entrenamiento a medias, con datos dañados), importaciones repetidas y erróneas, migración, recuperación, sesiones, estimaciones, récords, fechas, números con coma o con punto, la barra de abajo, gráficas, imágenes, movimiento, guías, sonido, uso sin conexión, cifrado de las notificaciones (con el ejemplo oficial de la norma) y el servidor de avisos. El recorrido completo se ha comprobado además en Chromium con tamaños de iPhone y de escritorio, y en WebKit para Linux, el motor de Safari: pantallas, transiciones, toques seguidos, sin conexión y movimiento reducido.

**Pendiente.** Compartir, teclado, zonas seguras, sonido, pantalla encendida y notificaciones necesitan una prueba en un iPhone de verdad.
