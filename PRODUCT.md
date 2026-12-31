# Portfolio de Alberto Brunet Llinas

## Público y propósito

Un cliente debe poder reconocer un problema suyo y escribir a Alberto. Un equipo que contrata debe poder comprobar cómo trabaja, revisar código y valorar si encaja. Ambos recorridos tienen la misma prioridad.

## Plataforma

Web de Kadvora en español e inglés con temas claro y oscuro. La portada se lee en móvil y escritorio y sigue el orden: presentación, anticipo del flujo de ingeniería E2E, proyectos, experiencia, formación e idiomas y contacto. Las páginas dedicadas permiten profundizar en el método de trabajo y en cada proyecto técnico.

## Decisiones editoriales

- Presentar a Alberto como ingeniero que combina operaciones, desarrollo y automatización. Magento B2B y B2C es una de sus áreas de experiencia, junto al desarrollo de aplicaciones y herramientas de software. Omitir el número de tiendas, la jornada y las rutinas privadas.
- Separar **cómo trabaja Alberto** (flujo de ingeniería E2E con agentes de IA y Kadvora Forge como panel privado) de **qué ha construido con código público** (LockSonar y Kadvora Portfolio).
- Mostrar proyectos propios con capturas, demo y código. En cada ficha explicar el problema, una decisión de diseño, cómo funciona y qué conviene verificar.
- Distinguir la experiencia laboral del catálogo público. Los ejemplos abarcan detección de incidencias, avisos para atender a clientes, diagnóstico de recursos, gestión de parches y automatización de eventos en directo. Mantener la confidencialidad de clientes, registros, métricas y repositorios privados.
- Resumir ubicación, idiomas y disponibilidad en portada. Presentar Kadvora como el lugar donde Alberto comparte proyectos propios, también los que nacen por curiosidad. Mostrar sus perfiles profesionales junto al retrato. Mantener el detalle de formación e idiomas en una sección breve. Reservar las tecnologías específicas para proyectos, el recorrido técnico y las preguntas del visitante.
- Separar el perfil personal de GitHub del catálogo de Kadvora. Los destinos externos muestran una flecha y un aviso accesible de nueva pestaña, según la [técnica G201 del W3C](https://www.w3.org/WAI/WCAG21/Techniques/general/G201). La navegación interna conserva la pestaña.

## Flujo de Ingeniería E2E y Kadvora Forge

La página dedicada `/{lang}/workflow/` explica de forma honesta y verificable cómo un cambio pasa desde la primera pregunta hasta la versión que recibe tráfico, sin atribuir un repositorio público a Kadvora Forge ni a la infraestructura privada.

- **Anticipo en portada («Cómo trabajo» / «How I work»):** Plantea la pregunta central (*«¿Qué pasa entre una prueba que pasa y un cambio en producción?»*), resume los tres planos de confianza (desarrollo aislado, observabilidad/preparación en Forge y publicación manual inmutable) y muestra un avance visual de las cinco zonas con dos accesos internos: «Recorrer el flujo» (`/{lang}/workflow/`) y «Ver cómo se verifica una versión» (`/{lang}/workflow/?scenario=release`).
- **Simulador interactivo:** Determinista y alimentado exclusivamente por datos locales públicos en ES/EN (5 zonas, 15 nodos, 23 conexiones, 3 escenarios y 10 pasos). Abre por defecto en **Flujo completo E2E** (paso 1, en pausa), con los escenarios **Fronteras de seguridad y aislamiento** y **Despliegue inmutable y Kadvora Forge** accesibles desde el inicio. No realiza llamadas a sistemas reales ni telemetría de pasos, nodos o flechas.
- **Evidencia pública verificable:** Al pie del recorrido se enlazan de forma explícita y diferenciada la [plantilla pública de arranque](https://github.com/kadvora/kadvora-template-public) (acreditando arranque y estándares, nunca el código de Forge) y el código del simulador en [Kadvora Portfolio](https://github.com/kadvora/kadvora-portfolio) cuando esa ficha esté visible.
- **Visibilidad independiente:** El panel de administración controla su visibilidad mediante el ajuste booleano `workflow`. Cuando está desactivado, la ruta `/{lang}/workflow/` devuelve `404`, desaparecen el anticipo de portada, el enlace de navegación, el mapa del sitio y el enlace del tercer pilar, y el asistente aplica las variantes genéricas sin mencionar Kadvora Forge.

## Catálogo de proyectos

La sección de portada se presenta como **«Proyectos» / «Projects»** y reúne los proyectos reales con evidencia pública verificable: [LockSonar](https://github.com/kadvora/locksonar) y [Kadvora Portfolio](https://github.com/kadvora/kadvora-portfolio). El paquete de Composer de LockSonar forma parte del mismo producto. El proyecto anterior `kadvora-project-manager` queda retirado de forma definitiva y su identificador no se reutiliza.

Para añadir otro proyecto, crear una ficha bilingüe en `src/content/projects/` con un `slug` único, orden, categoría, texto e imágenes. La portada, las fichas y la navegación entre proyectos se generan a partir de esos datos. Los proyectos nuevos incluidos en `releases` se añaden al final del catálogo guardado. Si el panel tiene todos los proyectos ocultos, mantiene esa selección. Los demás proyectos nuevos requieren activación desde el panel.

| Estado | isDemo | Visibilidad |
| --- | --- | --- |
| `published` | `false` | Proyecto real publicado con repositorio o demo pública |
| `development` | `false` | Trabajo en curso que se puede enseñar públicamente |

El entorno local y la versión pública comparten el mismo catálogo. El esquema rechaza las fichas ficticias y los estados distintos de `published` y `development`. Los datos sintéticos para probar filtros y paginación se crean únicamente dentro de las pruebas.

El enlace «Todos los proyectos» abre el catálogo en `/es/projects/` o `/en/projects/`. El menú «Todos · Publicados · En desarrollo» solo aparece si hay al menos un proyecto visible de cada estado. Se aplica al catálogo completo antes de paginar de seis en seis. Al volver de una ficha se recuperan el filtro, la página y la fila de origen.

### Ideas y repositorios privados

Una idea puede tener una ficha breve con `stage: development` e `isDemo: false`. La ficha se muestra en la web al activar su visibilidad en el panel. El texto y las imágenes ya son accesibles a quienes pueden leer el repositorio. El asistente sigue la misma selección. Añadir solo el texto que se quiera compartir. Elegir un título y un identificador públicos, incluso si difieren del nombre interno del repositorio. Mantener el código, los enlaces privados y las notas de investigación fuera de la ficha.

La ficha breve requiere `slug`, `order`, `category`, `categoryLabel`, `title`, `tagline` y `summary` además de los dos campos de estado. En `tagline` se resume la idea en una frase y en `summary` se explica para quién sería y qué problema se quiere resolver. Las imágenes son opcionales. Al publicar el producto se completa el caso técnico y se añade un repositorio público o una demo funcional.

## Experiencia y preguntas de visitantes

El perfil en `src/content/knowledge/profile.yaml` contiene las etapas laborales en orden cronológico inverso, con mes de inicio y fin. Omitir el fin para el puesto actual. Los logotipos locales proceden de las webs de [NTT DATA](https://www.nttdata.com/global/en/) y [Hiberus](https://www.hiberus.com/).

Mostrar el uso cotidiano de la infraestructura propia. Reservar Google Cloud y las herramientas de contenedores para las preguntas técnicas, sin atribuirlos a un empleador. Los tres ámbitos de trabajo incluyen ejemplos desplegables; el tercer pilar (*Automatización e IA*) enlaza al recorrido `/{lang}/workflow/` únicamente cuando está visible. Las respuestas técnicas del asistente también son públicas y deben limitarse a información que Alberto pueda compartir. El modelo recibe un catálogo de temas y la pregunta más reciente. El servidor selecciona los textos aprobados en el idioma de la página.

Para preparar cada historia de experiencia, identificar el problema que había que resolver, la parte que asumió Alberto, una decisión concreta y cómo se comprobó el resultado. Usar un caso breve en la web. Reservar los detalles técnicos que Alberto quiera explicar a cualquier visitante para las preguntas del asistente.

- **Web pública.** El perfil, las tres áreas de experiencia y los ejemplos proceden de `src/content/knowledge/profile.yaml`.
- **Respuestas públicas a petición.** El campo `chatbotTechnicalContext` aporta detalle técnico adicional y se mantiene por debajo de 4500 tokens estimados por idioma (excluyendo el grafo completo del simulador). Todo lo que el asistente pueda contestar se considera información pública y debe estar aprobado para divulgarse.
- **Notas confidenciales.** Mantenerlas fuera del repositorio, de los datos del servidor web y del contexto de la IA. Si un ejemplo resulta útil, preparar una versión que se pueda contar sin identificar clientes, usuarios o sistemas internos ni vincular el incidente a una empresa.

## Administración y asistente

La [guía del panel](docs/operacion-admin.md) explica la configuración local, la visibilidad de los proyectos, el ajuste independiente del flujo E2E y las pruebas. Las reglas de tratamiento de datos figuran en [Privacidad del asistente](docs/privacidad-asistente.md).

La vista pública combina las fichas, el perfil versionados y la visibilidad de `workflow` con la configuración del panel en cada petición. Las revisiones históricas guardadas antes de incorporar `workflow` se normalizan al leer y restaurar (`false` si el catálogo estaba deliberadamente vacío; `true` en el resto; `false` en modo degradado), manteniendo validación estricta para nuevas escrituras. Las vistas agregadas de `/{lang}/workflow/` se registran como página propia en métricas sin contarla como proyecto ni medir interacciones internas del simulador.

Las capturas originales están en `private-assets/images/projects/`. El servidor valida la visibilidad antes de entregar cada imagen. La web y el clasificador comparten la misma selección.

El servidor elige respuestas del catálogo. En modo local clasifica la solicitud sin servicios externos. En modo Vertex AI utiliza la identidad de la aplicación para clasificar la última pregunta depurada entre los temas autorizados. OpenRouter se puede seleccionar por separado. El historial y los controles de supresión quedan fuera de la consulta. Los informes locales heredados de SQLite se mantienen separados del archivo nuevo.
