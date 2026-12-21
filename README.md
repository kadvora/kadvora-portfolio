<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/brand/kadvora-mark-dark.svg">
  <img src="public/brand/kadvora-mark-light.svg" alt="Kadvora" width="72" height="72">
</picture>

# Kadvora Portfolio

**Alberto Brunet Llinas · Software engineer and founder of Kadvora**

My bilingual portfolio, built with Astro and React. The site and its assistant share one catalog of projects and experience.

[![Live demo at kadvora.com](https://img.shields.io/badge/Live%20Demo-kadvora.com-B45309)](https://kadvora.com/en/)
[![CI · Tests & Static Analysis](https://github.com/kadvora/kadvora-portfolio/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/kadvora/kadvora-portfolio/actions/workflows/verify.yml)
[![MIT license](https://img.shields.io/badge/License-MIT-18181B)](LICENSE)

[**Explore in English →**](https://kadvora.com/en/) · [**Ver en español →**](https://kadvora.com/es/)

</div>

<a href="https://kadvora.com/en/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/portfolio-dark.png">
    <img src="docs/assets/portfolio-light.png" alt="Kadvora home page with Alberto’s profile, project links and language switcher" width="100%">
  </picture>
</a>

## Try the projects

- [**Kadvora Project Manager demo**](https://kadvora.github.io/kadvora-project-manager/) shows how I coordinate coding agents. Open an agent’s desk to inspect a task and review its changes.
- [**LockSonar demo**](https://kadvora.github.io/locksonar/) lets you explore a Magento security assessment with synthetic data. Follow a finding from the dashboard to the executive report.

The screenshots show a local build with both case studies enabled. The live selection can change. Try asking the assistant “What has Alberto automated?” or “¿Qué proyectos ha desarrollado?”

<table>
  <tr>
    <td width="58.5%" valign="top"><img src="docs/assets/case-study-light.png" alt="Project Manager case study with links to the demo, code and screenshot gallery" width="100%"></td>
    <td width="41.5%" valign="top"><img src="docs/assets/assistant-dark.png" alt="Mobile assistant answering a question about Alberto’s language skills" width="100%"></td>
  </tr>
  <tr>
    <td align="center">Project gallery · Desktop</td>
    <td align="center">Assistant · Mobile</td>
  </tr>
</table>

## How it works

The site and assistant share a single catalog. A change to project visibility affects the listing, detail page, images, sitemap and answers. The [browser test](scripts/verify-panel.mjs) exercises that behavior from the local editor.

| Area | Where to start |
| --- | --- |
| Content | [Bilingual profiles and case studies](src/content/) in YAML and Markdown, validated with Zod |
| Pages | [Astro 7 routes](src/pages/) rendered on demand with Node.js, React 19 components and Tailwind CSS 4 |
| Assistant | [Topic selection and replies](src/lib/chat/) from approved content, with local matching by default |
| Editor | [Administration components](src/components/admin/) for project order, visibility and assistant settings |
| Storage | SQLite for local development and an optional Firestore adapter |

## Local development

Use **Node.js 26** and npm. A fresh checkout runs with local answers and SQLite. You can explore the site without a cloud account or an API key.

```bash
git clone https://github.com/kadvora/kadvora-portfolio.git
cd kadvora-portfolio
npm ci
npm run dev
```

Open [English](http://127.0.0.1:4322/en/) or [Español](http://127.0.0.1:4322/es/). To try the editor, run `npm run admin:password` in a second interactive terminal and follow the [local panel guide](docs/operacion-admin.md). Keep the development server on your own machine.

## Verification

```bash
npm run check:source
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:panel
```

The [CI workflow](.github/workflows/verify.yml) runs these checks and scans the commit history with Gitleaks. It uses disposable panel data and read-only repository permissions. Releases require a separate manual step. The optional Firestore test runs when a local emulator is configured.

## Contributing and security

Before committing, run `npm run check:staged` and review the [publication checklist](docs/revision-publica.md). Anyone with repository access can read the original galleries and source content, including projects hidden on the website.

Please report security issues privately using the [security policy](SECURITY.md). The [assistant privacy guide](docs/privacidad-asistente.md) describes how questions and deletion requests are handled.

[Product decisions](PRODUCT.md) · [Design](DESIGN.md) · [Performance measurements](docs/rendimiento-portfolio.md) · [Gateway contract](infra/worker/README.md)

## License

The software and its documentation are available under the [MIT License](LICENSE). If you adapt the site, replace the personal profile, portrait and branding with your own. The license grants no trademark rights. Third-party logos and linked projects retain their respective terms.

The project galleries use screenshots from [Kadvora Project Manager](https://github.com/kadvora/kadvora-project-manager/tree/main/docs/assets) and [LockSonar](https://github.com/kadvora/locksonar/tree/main/docs/assets).

<div align="center">
  <a href="https://kadvora.com/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="public/brand/kadvora-badge-by-dark.svg">
      <img src="public/brand/kadvora-badge-by-light.svg" alt="By Kadvora" width="132">
    </picture>
  </a>
</div>
