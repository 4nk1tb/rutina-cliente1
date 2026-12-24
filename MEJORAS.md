# Revisión del proyecto

El repositorio original tenía una aplicación web de un solo HTML, un plan fijo y almacenamiento local. La interacción de completar serie e iniciar descanso era su punto fuerte.

## Problemas detectados y cambios aplicados

| Antes | Ahora |
| --- | --- |
| Una carga por ejercicio, sin repeticiones reales | Peso y repeticiones por serie, sesiones independientes |
| Importar una rutina borraba todo el progreso | Importación validada que conserva el historial |
| Seguimiento exportado mediante un gesto oculto | Exportaciones visibles de rutina, seguimiento y copia completa |
| Gráfico limitado a cargas y los últimos diez registros | Carga, volumen y 1RM estimado, filtros y tabla de datos |
| Días asociados a marcas de serie persistentes | Sesiones con fecha, duración, notas y restauración tras recargar |
| Temporizador decrementado por intervalos | Hora de finalización persistida y recálculo al volver a la app |
| Interfaz con muchas superficies y colores | Jerarquía compacta, temas claro/oscuro, acento cálido y navegación móvil |
| Sin editor de rutina | Edición de días, ejercicios, series objetivo, descansos y grupos musculares |
| Sin plantillas para elegir | Cuerpo entero (2/3 días), torso y pierna (4) y empuje, tirón y pierna (3/6), revisables y editables |
| Sin distinguir carga de dos mancuernas | Peso individual, volumen de ambas y marcas separadas según el modo de registro |
| Sin opción de empezar un historial nuevo | Borrado con confirmación, cancelación y copia exportable antes de borrar |
| Sin resúmenes exportables | PNG transparente, tarjeta o foto; sesión, carga destacada y semana con fecha y @usuario |
| Importación mezclaba sin contexto | Consulta temporal del seguimiento de un cliente o amigo sin mezclarlo |
| Caché dependía de una fuente externa y borraba otras cachés | Archivos locales completos y limpieza limitada a cachés de esta app |

## Decisiones de producto

El producto sigue centrado en entrenar, registrar y comparar. El plan con el que nació la app es de una persona, así que nadie más empieza con él. No incorpora nutrición, IA, suscripciones, cuentas de entrenador ni almacenamiento remoto en esta fase.

La estética utiliza un fondo oscuro, texto legible y un acento dorado suave, con alternativa clara. Las transiciones se limitan a cambios de página, paneles y respuesta de los controles; los datos y el reloj permanecen quietos. Se respetan las preferencias de movimiento reducido y el foco de teclado.

## Siguiente validación

Probar con el iPhone y con dos o tres amigos: registrar una sesión real, recuperar el descanso al cambiar de app, exportar un seguimiento, consultar un archivo ajeno y colocar un PNG en una historia. Los PNG de ejemplo de `.test-output` usan datos de prueba; las capturas muestran la vista previa local. Las características para App Store y monetización se pueden definir después de esa prueba.

## Pulido visual de Repite

La segunda revisión conserva composición, información y navegación. Refuerza ligeramente superficies y bordes, sube el contraste del texto tenue, unifica controles táctiles en 44 px y aumenta las etiquetas pequeñas a 11 px. La pestaña móvil activa tiene una placa discreta y los paneles utilizan una curva de entrada más natural.

Las transiciones de página duran 200 ms; completar una serie dibuja el check en 160 ms y actualiza la barra en 200 ms. El temporizador aparece y se retira con una transición de 220 ms. No hay efectos continuos ni animación de cifras. Cambiar el tema conserva el formulario de perfil sin guardar. Se comprueban navegación rápida, teclado, movimiento reducido y navegadores sin soporte de animaciones.

El detector de Impeccable se ejecutó una vez. Se corrigieron las etiquetas pequeñas. Sus avisos de contraste mezclaban los tokens de impresión (`@media print`) con superficies oscuras: se revisaron las parejas de los dos temas por separado. Los bordes y sombras de los diálogos y el temporizador se conservan como límite y elevación de paneles superpuestos, dentro del diseño existente.

## Versión 3: lista para publicar

La pregunta de esta versión fue: ¿la entendería alguien que la abre por primera vez en el gimnasio, con una mano y sin leer nada? Sustituye el aspecto y el movimiento descritos arriba. Las funciones son las mismas, más el aviso del descanso.

| Antes | Ahora |
| --- | --- |
| Había que buscar qué tocaba hacer | El siguiente paso está siempre abajo, en dorado: empezar, marcar la serie, descansar o terminar |
| Todos los ejercicios desplegados | Uno abierto cada vez; al acabarlo se abre el siguiente |
| «RIR 2», «1RM», «volumen» | «Deja 2 sin hacer», «fuerza máxima», «peso movido», con su explicación a un toque |
| Escribir el descanso, las series, el esfuerzo y el día de la semana | Se eligen de una lista |
| Compartir enseñaba todas las opciones a la vez | Primero la imagen y el botón; el diseño, a un toque |
| El día lo elegías tú | La app propone el que toca según lo último que entrenaste, y dice cuánto dura |
| El descanso acababa en silencio | Campanada que se mezcla con la música, pantalla encendida mientras descansas y notificación opcional con el móvil bloqueado |
| Avisos que tapaban la pantalla | Lo que pasa se ve donde pasa: la serie, la barra y el récord |
| La guía tapaba lo que explicaba | La luz viaja de un control al siguiente y el texto queda al lado |

**Aspecto.** Tarjetas translúcidas sobre una luz difusa que nunca se queda quieta, bordes de 1 px con brillo arriba y botones de píldora. Plus Jakarta Sans para la interfaz y Playfair Display cursiva para las palabras destacadas. El dorado significa «ahora»; el verde, «hecho».

**Movimiento.** Muelles calculados, no curvas fijas: gestos de 0,17 a 0,22 s con un rebote del 3 al 8 %. Una pantalla empuja a la siguiente, la serie marcada viaja hasta el descanso y los títulos entran palabra por palabra. Con «Reducir movimiento» todo eso se convierte en fundidos.

**Lo que una web no puede hacer en un iPhone.** Sonar encima de la música de otra app con el móvil bloqueado. Por eso existe el servidor de avisos de `aviso/`: con él, el iPhone muestra una notificación del sistema.

**Siguiente validación.** Un entrenamiento completo con un iPhone de verdad: sonido con auriculares, móvil boca abajo, notificación bloqueado, teclado y compartir a Fotos.

## Versión 3.1: para cualquiera que vaya al gimnasio

La pregunta de esta versión fue: ¿qué le falta a alguien que no soy yo, y qué fallará dentro de dos años?

| Antes | Ahora |
| --- | --- |
| Quien la abría veía el plan personal de otro | Dice cuántos días entrena y empieza con un plan para esos días, o escribe el suyo |
| Con la máquina ocupada había que apuntar mal o saltarse el ejercicio | Se cambia por otro del mismo músculo, solo ese día y con las series hechas a salvo |
| Había que recordar cuándo subir de peso | Lo dice la app, con el peso siguiente ya escrito |
| La copia de seguridad dependía de acordarse | La ofrece al guardar un entrenamiento, con un toque, y no vuelve a pedirla hasta dos semanas después |
| Con la app abierta en dos pestañas, la antigua podía borrar lo guardado en la otra | La que se queda atrás se pone al día sola |
| Marcar una serie volvía a guardar todo el historial | Solo guarda el entrenamiento en marcha |
| «Semana del plan» solo servía para el plan original | No está |

**Rapidez.** Tiempo que el móvil está ocupado al marcar una serie, con el procesador frenado cuatro veces (mediana de seis series):

| Historial | Versión 3.0 | Versión 3.1 |
| --- | --- | --- |
| Un mes | 60 ms | 46 ms |
| Un año | 189 ms | 49 ms |
| Tres años | 447 ms | 42 ms |
| Cinco años | 677 ms | 44 ms |

**Lo que se ha dejado fuera a propósito.** Red social, dietas, entrenador con IA y medallas. No ayudan a anotar una serie, y esta app se usa con una mano y un minuto de descanso.
