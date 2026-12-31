# Rendimiento del portfolio

Los resultados históricos corresponden al catálogo anterior. Se han retirado de ambos CSV las muestras de una ficha eliminada. Las cifras siguientes describen las muestras conservadas. Quedan pendientes las mediciones del nuevo recorrido E2E, la portada renovada y la ficha de Kadvora Portfolio.

La matriz completa de `npm run measure` incluye la portada, el recorrido `/{lang}/workflow/`, el catálogo, LockSonar y Kadvora Portfolio en ambos idiomas, con y sin asistente. Con cinco repeticiones por combinación y dos perfiles de dispositivo se generan 200 muestras.

## Verificación del 21 de diciembre de 2026

Resultados de Astro 7.5.2 en [120 muestras locales](lighthouse-local.csv). Se conservan portada, catálogo y la ficha de LockSonar en ES y EN, con chat activo y apagado en dos tamaños de dispositivo. Cinco pasadas por combinación, cuatro procesos concurrentes, sin excluir resultados por puntuación. Se utilizaron Lighthouse 13.9.1, Chromium 160, los ajustes estándar para móvil y el preajuste de escritorio, SQLite aislado y respuestas locales.

| Ruta | Mediana en móvil según idioma y chat | Mediana en escritorio | Peor LCP móvil | Máximo CLS móvil |
| --- | --- | --- | --- | --- |
| Portada | 99–100 | 100 | 1,81 s | 0,037 |
| Catálogo | 100 | 100 | 1,21 s | 0 |
| LockSonar | 100 | 100 | 1,36 s | 0 |

El valor individual mínimo fue 98 en móvil y 100 en escritorio. Accesibilidad automática, buenas prácticas y SEO obtuvieron 100 en todos los casos. Persisten los límites de cualquier medición de laboratorio. No se han medido red pública, usuarios reales, arranque de Cloud Run o facturación de Google.

El primer barrido tras la migración reveló un CLS de 0,153 en el catálogo en inglés. Se fijó la disposición del encabezado móvil, se adelantó la carga de Inter en proyectos y se dio prioridad a la primera captura de la ficha. Las tarjetas conservan la carga diferida. El visor utiliza el original. La primera carga de la portada española pasó de unos 1 429 KiB a 584 KiB antes de abrir el chat.

Para reproducir la medición después de compilar, consultar [Operación del panel](operacion-admin.md). Los datos adjuntos corresponden a la revisión de rendimiento y no incluyen texto de usuarios, datos de sesión ni nombres de archivo del entorno.

### Control posterior de la portada

En un [control adicional de 24 combinaciones y 40 repeticiones de portada](lighthouse-control.csv) se registró un resultado aislado de 86 en móvil, en español y con el chat apagado. Lighthouse atribuyó el LCP de 4,13 s al párrafo de presentación. Las otras 23 combinaciones alcanzaron al menos 98. La serie `control` conserva las 24 observaciones de esas rutas.

Se extendió la precarga de Inter a la portada y se repitieron cinco mediciones por combinación con `MEASURE_HOME_ONLY=1 LH_JOBS=4` una vez acabada la construcción del contenedor. En las 40 muestras de la serie `portada`, el rendimiento móvil fue de 99 a 100 y el de escritorio de 100. El mayor LCP móvil fue de 1,66 s y el CLS fue cero. Las otras tres categorías obtuvieron 100. La repetición se realizó sin otra compilación simultánea, por lo que no se puede atribuir toda la diferencia a la fuente.

## Resultados locales previos

Lighthouse 13.9.1, Chromium 160 sin interfaz gráfica, WSL2. Portada española `/es/` del build de producción servido por el adaptador Node en localhost. Perfiles nuevos, simulación móvil predeterminada y preajuste de escritorio, sin abrir el chat ni gastar créditos. El servidor temporal tenía el clasificador externo desactivado. No se midieron CDN, TLS público, arranque de Cloud Run ni usuarios reales.

| Dispositivo | Rendimiento, cinco muestras válidas | Mediana | LCP en segundos, mismo orden | CLS máximo | TBT máximo |
| --- | --- | --- | --- | --- | --- |
| Móvil | 77, 99, 99, 99, 82 | 99 | 6,1 · 1,7 · 1,7 · 1,7 · 4,9 | 0,019 | 30 ms |
| Escritorio | 100, 99, 99, 100, 100 | 100 | 0,4 · 1,0 · 0,8 · 0,5 · 0,4 | 0 | 0 ms |

Las diez mediciones válidas dieron 100 en accesibilidad automática, buenas prácticas y SEO. Se excluyeron tres intentos adicionales de escritorio con error `PAGE_HUNG`, incluso uno que devolvió puntuaciones parciales. Investigar esas interrupciones de Chromium o de la página en un entorno estable antes de aprobar la fase. No descartar mediciones lentas válidas. Hay dos muestras móviles por debajo de 90.

## Qué mejorar primero

1. **Presentación.** En las cinco muestras móviles el elemento LCP fue el párrafo introductorio. Trazar cuándo llega la fuente, se aplica el CSS y se pinta el texto. Probar con y sin animación inicial y con distintas prioridades de recursos. Evitar ocultar el texto mientras se hidrata React. Confirmar la causa midiendo una modificación cada vez.
2. **Galerías.** En la primera medición se transfirieron 1 429 KiB en total. Las dos primeras capturas sumaron unos 725 KiB. Preparar versiones de tarjeta a varias resoluciones en formatos modernos con dimensiones explícitas. Conservar los originales para ampliar. Revisar la distancia de precarga de las islas y la nitidez del texto de las capturas.
3. **Asistente.** El módulo del asistente y el cliente de React sumaron unos 412 KiB en esa medición local. Medir su peso con compresión en producción. Mantener el botón accesible desde el principio y diferir la conversación y sus dependencias hasta que haya intención de abrirlo. React también sirve a las galerías. No atribuir todo su peso al chat. Medir la primera apertura y el cambio de idioma para evitar trasladar la espera al clic.
4. **Entrega.** Mantener los recursos de administración fuera del código público. Comprimir HTML, CSS y JS, usar caché larga solo para activos públicos versionados y evaluar el coste de las consultas de configuración por página. Comparar Cloud Run frío y caliente antes de decidir si compensa cachear HTML. Una optimización no debe volver a mostrar un proyecto oculto.
5. **Accesibilidad.** Comprobar el nombre accesible de los enlaces ES y EN y las dimensiones reservadas para los logotipos de experiencia. Lighthouse señaló ambos puntos aunque la categoría general alcanzó 100. Probar teclado, lector de pantalla, movimiento reducido, zoom, contraste y foco al cerrar el visor o el asistente.

## Criterios de aceptación propuestos

- Mediana de rendimiento de al menos 95 en móvil y escritorio por ruta, con objetivo de 98 a 100 y ninguna muestra válida por debajo de 90. Investigar errores y dispersiones antes de aprobar. Aspirar a 100 en las otras tres categorías sin sacrificar la experiencia.
- Probar en ES y EN la portada, el flujo E2E, el catálogo y ambas fichas, con y sin asistente. Medir cinco veces cada combinación en condiciones estables. Registrar versión, perfil, fecha, dispositivo, bytes, LCP, CLS, TBT, errores y motivo de exclusión. Automatizar una selección corta por cambio y la matriz completa antes de publicar.
- En el dominio público verificar [PageSpeed Insights](https://pagespeed.web.dev/) tras el despliegue autorizado. Contrastar las cifras de laboratorio con los [datos de campo de los últimos 28 días](https://developers.google.com/speed/docs/insights/v5/about) cuando haya tráfico suficiente. No enviar el subdominio privado, URLs de prueba con credenciales ni enlaces de revisión a servicios públicos.
- Para tráfico real, buscar [Core Web Vitals](https://web.dev/articles/vitals) en rango bueno al percentil 75 por dispositivo. LCP ≤ 2,5 s, INP ≤ 200 ms y CLS ≤ 0,1. El TBT de laboratorio ayuda a diagnosticar bloqueos, pero no mide el INP de los usuarios. Si faltan datos de campo, indicarlo.
- Rechazar cualquier regresión en visibilidad, coste, privacidad, navegación, galerías, animación de carrusel, cambio de idioma o accesibilidad. Los resultados locales no permiten prometer una puntuación fija en producción.
