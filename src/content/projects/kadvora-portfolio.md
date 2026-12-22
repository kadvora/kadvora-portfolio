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
  es: Mis proyectos, desde el problema inicial hasta el código.
  en: My projects, from the original problem to the code.
summary:
  es: Creé esta web para mostrar cómo trabajo. Aquí puedes explorar mis proyectos, revisar el código y preguntar al asistente por mi experiencia en español o en inglés.
  en: I built this site to show how I work. You can explore my projects, review the code and ask the assistant about my experience in English or Spanish.
problem:
  es: Si estás pensando en trabajar conmigo, probablemente quieras saber si ya he resuelto un problema parecido al tuyo y cómo lo abordé. Eso cuesta verlo en un currículum o en una lista de repositorios.
  en: If you’re thinking about working with me, you probably want to know whether I’ve solved a problem like yours and how I approached it. That’s hard to tell from a résumé or a list of repositories.
solution:
  es: En la portada resumo qué resuelve cada proyecto. En su ficha explico por qué elegí esa solución, muestro el resultado con capturas y enlazo el código para que puedas revisarlo.
  en: The homepage sums up the problem each project solves. In each case study, I explain why I chose that approach, show the result in screenshots and link to the code for review.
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
  - es: Puedes pasar de una captura del proyecto al código fuente desde la misma ficha.
    en: Each case study lets you go from a screenshot of the project to its source code.
  - es: Si cambias de idioma a mitad de una ficha, puedes seguir leyendo donde lo dejaste.
    en: Switch languages halfway through a case study and pick up where you left off.
  - es: El asistente usa el mismo catálogo que la web. Si retiro un proyecto, deja de recomendarlo.
    en: The assistant uses the same catalog as the website. When I take a project off the site, the assistant stops recommending it.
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
    lightSrc: /images/projects/kadvora-portfolio/home-light.png
    width: 1440
    height: 900
    tabLabel:
      es: Portada
      en: Homepage
    caption:
      es: La portada reúne el perfil, la disponibilidad y los enlaces de contacto.
      en: The homepage brings together my profile, availability and contact links.
    alt:
      es: Portada de Kadvora en inglés con el perfil de Alberto Brunet Llinas.
      en: Kadvora homepage in English, showing Alberto Brunet Llinas’s profile.
  - id: assistant
    src: /images/projects/kadvora-portfolio/assistant.png
    lightSrc: /images/projects/kadvora-portfolio/assistant-light.png
    width: 1440
    height: 900
    tabLabel:
      es: Asistente
      en: Assistant
    caption:
      es: El asistente responde en el idioma de la página a partir del perfil profesional.
      en: The assistant draws on my professional profile to answer in the language of the page.
    alt:
      es: Asistente de Kadvora abierto sobre la portada en español.
      en: Kadvora assistant open on the Spanish homepage.
---
