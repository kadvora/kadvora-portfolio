---
slug: kadvora-portfolio
order: 3
isDemo: false
stage: published
category: web-product
categoryLabel:
  es: Web y asistente
  en: Website and assistant
statusLabel:
  es: Publicado · Código abierto (MIT)
  en: Published · Open source (MIT)
title: Kadvora Portfolio
tagline:
  es: Cómo construí esta web y el asistente que responde sobre mi trabajo.
  en: How I built this site and the assistant that answers questions about my work.
summary:
  es: Si oculto un proyecto en el panel, desaparece de la portada y el asistente deja de recomendarlo. Ambos consultan el mismo catálogo en español e inglés.
  en: When I hide a project in the editor, it disappears from the homepage and the assistant stops recommending it. Both use the same bilingual catalog.
problem:
  es: Quería que alguien que busca un perfil técnico pudiera entender mi experiencia en un vistazo y profundizar en el código si le interesaba. Al añadir un asistente, surgió otra pregunta. ¿Cómo evitar que recomendara una ficha que ya había retirado?
  en: I wanted hiring teams to get a quick sense of my experience and dive into the code if they were interested. Adding an assistant raised another question. How could I stop it from recommending a project I had taken down?
solution:
  es: Escribí una ficha por proyecto con los textos en ambos idiomas, capturas y enlaces al código. Desde el panel decido qué fichas se ven y en qué orden. La web y el asistente consultan esa selección en cada petición.
  en: Each project has one file with copy in both languages, screenshots and links to the code. I use the editor to choose which projects appear and in what order. The site and assistant read that selection on each request.
architectureSummary:
  es: Astro genera la página en el servidor. React se ocupa de la galería, el chat y el panel de edición.
  en: Astro renders pages on the server. React handles the gallery, chat and editor.
architectureNodes:
  - id: content
    layer: input
    label:
      es: Fichas en dos idiomas
      en: Bilingual project files
    detail:
      es: Al compilar, Zod comprueba que cada ficha incluya los textos en español e inglés. Para publicar un proyecto hace falta un repositorio o una demo.
      en: At build time, Zod checks that each project includes both Spanish and English copy. A published project needs a repository or a demo.
  - id: selection
    layer: core
    label:
      es: Un catálogo compartido
      en: One shared catalog
    detail:
      es: El servidor aplica el orden y la visibilidad guardados en el panel antes de crear la portada, el listado y el mapa del sitio.
      en: The server applies the order and visibility saved in the editor before building the homepage, project list and sitemap.
  - id: answers
    layer: output
    label:
      es: Respuestas del asistente
      en: Assistant replies
    detail:
      es: El asistente reconoce algunas preguntas de forma local. Para otras puede pedir a un modelo que elija un tema. El servidor selecciona los textos y enlaces de la ficha correspondiente.
      en: The assistant recognizes some questions locally. For others, it can ask a model to pick a topic. The server selects the text and links from the matching project.
highlights:
  - es: Cambia de idioma a mitad de una ficha. La página conserva tu posición de lectura.
    en: Switch languages halfway through a case study. The page keeps your reading position.
  - es: Abre una captura y usa las teclas + y − para examinar los detalles. Pulsa Escape para volver a la ficha.
    en: Open a screenshot and use the + and − keys to inspect the details. Press Escape to return to the project.
  - es: Pregunta al asistente por los proyectos publicados y compara su respuesta con el catálogo.
    en: Ask the assistant about published projects and compare its answer with the catalog.
stack:
  - Astro
  - React
  - TypeScript
  - Tailwind CSS
  - Node.js
  - Zod
  - SQLite
  - Firestore
repoUrl: https://github.com/kadvora/kadvora-portfolio
gallery:
  - id: home
    src: /images/projects/kadvora-portfolio/home.png
    width: 1440
    height: 900
    tabLabel:
      es: Portada
      en: Homepage
    caption:
      es: La portada reúne el perfil, la disponibilidad y los enlaces de contacto.
      en: The homepage brings together my profile, availability and contact links.
    alt:
      es: Portada de Kadvora en inglés y modo oscuro con el perfil de Alberto Brunet Llinas.
      en: Kadvora homepage in English, showing Alberto Brunet Llinas’s profile in dark mode.
  - id: assistant
    zoomStart: 0.51
    src: /images/projects/kadvora-portfolio/assistant.png
    width: 1440
    height: 900
    tabLabel:
      es: Asistente
      en: Assistant
    caption:
      es: El asistente responde en el idioma de la página a partir del perfil profesional.
      en: The assistant draws on my professional profile to answer in the language of the page.
    alt:
      es: Asistente de Kadvora abierto sobre la portada en español y modo claro.
      en: Kadvora assistant open on the Spanish homepage in light mode.
---
