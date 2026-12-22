---
slug: kadvora-project-manager
order: 1
isDemo: false
stage: published
category: ai-automation
categoryLabel:
  es: Herramientas de desarrollo
  en: Developer tools
statusLabel:
  es: Publicado · Código abierto (MIT)
  en: Published · Open source (MIT)
title: Kadvora Project Manager
tagline:
  es: Una rama y una carpeta por tarea, con revisión del código antes de integrarlo.
  en: A separate branch and directory for each task, with code review before merging.
summary:
  es: Creé un panel local para coordinar varios agentes de IA en paralelo. Con los worktrees de Git puedo revisar los cambios de cada tarea sin mezclar el código de las demás.
  en: I built a local dashboard for running AI coding agents in parallel. Git worktrees let me review each task separately without untangling edits from other agents.
problem:
  es: Si un agente corrige un error y otro escribe pruebas en la misma carpeta, ambos pueden acabar editando los mismos archivos. Al revisar los cambios cuesta saber qué hizo cada uno.
  en: If one agent fixes a bug and another writes tests in the same directory, they can end up editing the same files. At review time, it’s hard to tell which changes belong to each task.
solution:
  es: Separé la ejecución de cada tarea de la decisión de integrarla. Un agente puede proponer una corrección mientras otro prepara pruebas. Desde el panel puedo aceptar la corrección y pedir otra revisión de las pruebas.
  en: I separated running a task from deciding what to merge. One agent can propose a fix while another writes tests. From the dashboard, I can merge the fix and send the tests back for another pass.
architectureSummary:
  es: El panel, la línea de comandos y el servidor MCP permiten seguir una misma tarea desde la asignación hasta la revisión del código.
  en: The dashboard, CLI and MCP server let me follow the same task from assignment through code review.
architectureNodes:
  - id: dispatch
    label:
      es: Asignación de tareas
      en: Task assignment
    detail:
      es: Elijo el agente, el modelo y el modo de trabajo. Para una revisión puedo solicitar solo lectura.
      en: I choose an agent, a model and an execution mode. For a review, I can request read-only access.
    layer: input
  - id: worktree
    label:
      es: Una carpeta por tarea
      en: A directory per task
    detail:
      es: En modo worktree, el agente parte de un commit. Los cambios que aún tengo sin confirmar se quedan en mi carpeta.
      en: In worktree mode, the agent starts from a commit. My uncommitted changes stay in my working directory.
    layer: core
  - id: review
    label:
      es: Revisión del código
      en: Code review
    detail:
      es: El panel muestra las diferencias por archivo y avisa si hay archivos sensibles. Puedo revisar cada línea antes de integrar o descartar el trabajo.
      en: The dashboard shows a diff for each file and flags potentially sensitive files. I can review each line before merging or discarding the work.
    layer: output
stack:
  - Python
  - SQLite
  - React
  - TypeScript
  - Git worktrees
  - MCP
highlights:
  - es: La oficina en píxeles muestra qué agentes están activos. En el tablero Kanban veo qué tareas esperan mi revisión.
    en: The pixel art office shows which agents are active. The Kanban board shows which tasks are waiting for my review.
  - es: El informe de uso distingue los costes que comunica el proveedor de los que estima la herramienta.
    en: The usage report distinguishes provider-reported costs from the tool’s own estimates.
  - es: La demo utiliza datos ficticios para que puedas explorar el flujo de revisión sin conectar cuentas ni introducir claves.
    en: The demo uses sample data so you can explore the review process without connecting accounts or entering API keys.
demoUrl: https://kadvora.github.io/kadvora-project-manager/
repoUrl: https://github.com/kadvora/kadvora-project-manager
gallery:
  - id: office-day
    src: /images/projects/kadvora-project-manager/office-day.png
    lightSrc: /images/projects/kadvora-project-manager/office-day-light.png
    width: 1440
    height: 900
    tabLabel:
      es: Oficina
      en: Office
    caption:
      es: La oficina muestra los agentes agrupados por área y las tareas activas.
      en: The office view groups agents by department and shows the tasks in progress.
    alt:
      es: Oficina en píxeles con agentes en las salas de desarrollo, seguridad y pruebas.
      en: Pixel art office showing agents in the development, security and testing rooms.
  - id: diff-gate
    src: /images/projects/kadvora-project-manager/diff-gate.png
    lightSrc: /images/projects/kadvora-project-manager/diff-gate-light.png
    width: 1440
    height: 900
    tabLabel:
      es: Revisión
      en: Review
    caption:
      es: La vista de revisión reúne los cambios de una tarea y las opciones para integrarlos o descartarlos.
      en: The review panel shows the changes for a single task alongside the options to merge or discard them.
    alt:
      es: Panel lateral con las líneas de código añadidas y eliminadas en una tarea de pruebas.
      en: Side panel showing lines of code added and removed in a testing task.
---

En Kadvora Project Manager puedo asignar tareas en paralelo y decidir por separado qué cambios integrar.

With Kadvora Project Manager, I can assign tasks in parallel and decide which changes to merge independently.
