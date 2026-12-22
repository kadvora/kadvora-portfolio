<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/brand/kadvora-mark-dark.svg">
  <img src="public/brand/kadvora-mark-light.svg" alt="" width="64" height="64">
</picture>

# Kadvora Portfolio

**Alberto Brunet Llinas · Software engineer and founder of Kadvora**

I build web applications, investigate production issues and automate repetitive work.<br>
This is the source code for my portfolio at [kadvora.com](https://kadvora.com/).

[**Explore in English**](https://kadvora.com/en/) · [**Ver en español**](https://kadvora.com/es/)

</div>

<a href="https://kadvora.com/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/portfolio-dark.png">
    <img src="docs/assets/portfolio-light.png" alt="Alberto’s profile on the Kadvora website in English" width="100%">
  </picture>
</a>

## Inside the portfolio

The website and its assistant draw from the same bilingual profile and project catalog. Ask “What has Alberto automated?” or “¿Qué experiencia tiene Alberto?” to explore the work in either language.

In the [Kadvora Portfolio case study](src/content/projects/kadvora-portfolio.md), I explain how I designed this site so you can skim my work, explore the decisions behind a project and read the code.

You can also try [Kadvora Project Manager](https://kadvora.github.io/kadvora-project-manager/), a workspace for coordinating coding agents, and [LockSonar](https://kadvora.github.io/locksonar/), a Magento security monitor, in your browser.

<details>
<summary><strong>See the portfolio on desktop and mobile</strong></summary>

These previews use a local build. The English views below show both projects enabled.

<table>
  <tr>
    <td width="58%" valign="top"><img src="docs/assets/case-study-light.png" alt="Project Manager case study with links to the demo, code and screenshot gallery" width="100%"></td>
    <td width="42%" valign="top"><img src="docs/assets/assistant-dark.png" alt="Mobile assistant answering a question about Alberto’s language skills" width="100%"></td>
  </tr>
</table>

In Spanish, with the project catalog hidden, visitors can go straight to [the profile](docs/assets/profile-mobile-es.png), [work experience](docs/assets/experience-mobile-es.png) or [the assistant](docs/assets/assistant-desktop-es.png).

</details>

## Development

[![CI · Tests & Static Analysis](https://github.com/kadvora/kadvora-portfolio/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/kadvora/kadvora-portfolio/actions/workflows/verify.yml)
[![MIT license](https://img.shields.io/badge/License-MIT-18181B)](LICENSE)

<details>
<summary><strong>Run locally</strong></summary>

Use **Node.js 26** and npm. The default setup uses SQLite and local answers. It works without a cloud account or an API key.

```bash
git clone https://github.com/kadvora/kadvora-portfolio.git
cd kadvora-portfolio
npm ci
npm run dev
```

Open [English](http://127.0.0.1:4322/en/) or [Español](http://127.0.0.1:4322/es/). To try the editor, run `npm run admin:password` in a second interactive terminal and follow the [local panel guide](docs/operacion-admin.md). Keep the development server on your own machine.

</details>

<details>
<summary><strong>Explore the code</strong></summary>

| Area | Where to start |
| --- | --- |
| Content | [Bilingual profiles and case studies](src/content/) in YAML and Markdown, validated with Zod |
| Pages | [Astro 7 routes](src/pages/), React 19 components and Tailwind CSS 4 |
| Assistant | [Topic selection and replies](src/lib/chat/) from approved content |
| Editor | [Administration components](src/components/admin/) for project order, visibility and assistant settings |
| Storage | SQLite for local development and an optional Firestore adapter |

[Product decisions](PRODUCT.md) · [Design](DESIGN.md) · [Performance](docs/rendimiento-portfolio.md) · [Gateway](infra/worker/README.md) · [Assistant privacy](docs/privacidad-asistente.md)

</details>

<details>
<summary><strong>Run tests and static analysis</strong></summary>

```bash
npm run check:source
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:panel
```

[CI](.github/workflows/verify.yml) runs these checks and scans the commit history with Gitleaks. It uses disposable panel data and read-only repository permissions. Releases require a separate manual step. The optional Firestore test runs when a local emulator is configured.

Before committing, run `npm run check:staged` and review the [publication checklist](docs/revision-publica.md). Anyone with repository access can read the original galleries and source content, including projects hidden on the website.

</details>

<details>
<summary><strong>License and credits</strong></summary>

The software and documentation are available under the [MIT License](LICENSE). If you adapt the site, replace the personal profile, portrait and branding with your own. The license grants no trademark rights. Third-party logos and linked projects retain their respective terms.

Gallery images come from [Kadvora Project Manager](https://github.com/kadvora/kadvora-project-manager/tree/main/docs/assets) and [LockSonar](https://github.com/kadvora/locksonar/tree/main/docs/assets).

</details>

---

<div align="center">

[Website](https://kadvora.com/) · [Report a security issue privately](SECURITY.md) · [MIT License](LICENSE)

</div>
