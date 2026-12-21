---
slug: locksonar
order: 2
isDemo: false
stage: published
category: security
categoryLabel:
  es: Seguridad en Magento
  en: Magento security
statusLabel:
  es: Publicado · Código abierto (MIT)
  en: Published · Open source (MIT)
title: LockSonar
tagline:
  es: Comprueba qué parches de seguridad tiene instalados una tienda Magento.
  en: Check which security patches a Magento store actually has installed.
summary:
  es: Dos tiendas con la misma versión pueden tener parches distintos. Desarrollé un módulo que comprueba el código instalado y genera un informe sin modificar la tienda.
  en: Two stores on the same version can have different patches. I built a module that checks the installed code and generates a report without changing the store.
problem:
  es: Al revisar un aviso de seguridad de Magento, me costaba saber si la tienda estaba afectada y qué parche faltaba. La versión por sí sola no bastaba, porque algunos parches se instalan por separado.
  en: When I read a Magento security advisory, it was hard to tell whether a store was affected or which patch it needed. The version number alone couldn’t tell me about patches installed separately.
solution:
  es: Investigué el problema y desarrollé LockSonar con ayuda de agentes de IA. Separé la recopilación de avisos de la comprobación en cada tienda. Publiqué el módulo con licencia MIT para que otros equipos pudieran usarlo desde Magento Admin o la línea de comandos.
  en: I researched the problem and built LockSonar with help from AI agents. I separated advisory collection from the checks that run on each store. I released the module under the MIT licence so other teams could use it from Magento Admin or the command line.
architectureSummary:
  es: El proceso funciona en Magento, Mage-OS y Adobe Commerce sin ejecutar código en las páginas que visitan los compradores.
  en: The checks work with Magento, Mage-OS and Adobe Commerce without running code on the pages shoppers visit.
architectureNodes:
  - id: feed-collector
    label:
      es: Avisos firmados (Ed25519)
      en: Signed Threat Feed (Ed25519)
    detail:
      es: Recolector programado en GitHub Actions que normaliza avisos de Adobe, CISA KEV, OSV y Packagist, valida el esquema y firma cada publicación con Ed25519.
      en: Scheduled GitHub Actions collector normalizing Adobe, CISA KEV, OSV, and Packagist advisories, validating schemas and signing releases with Ed25519.
    layer: input
  - id: patch-verifier
    label:
      es: Verificación de parches y paquetes
      en: Patch and package checks
    detail:
      es: Inspecciona el código y los paquetes instalados de forma estrictamente pasiva para confirmar si los hotfixes están aplicados y evitar falsas alarmas en módulos deshabilitados.
      en: Passively inspects installed code and Composer packages to verify applied hotfixes and eliminate false positives on disabled modules.
    layer: core
  - id: pci-auditor
    label:
      es: Seis controles PCI-DSS 4.0
      en: PCI-DSS 4.0 Posture (6 Controls)
    detail:
      es: Evalúa modo producción, 2FA en Admin, Checkout CSP, permisos de env.php, acceso anónimo a APIs y cambios en cuentas de administración sin leer nunca valores secretos.
      en: Audits production mode, Admin 2FA, Checkout CSP, env.php file permissions, anonymous API access, and admin account changes without ever reading secret values.
    layer: security
  - id: alerts-reports
    label:
      es: Alertas e informe ejecutivo
      en: Multi-Channel Alerts & Executive Report
    detail:
      es: Deduplica avisos hacia Email, Telegram, Webhooks firmados, Cloud Relay o Admin Inbox, y exporta briefs Markdown/JSON para Jira e informes PDF listos para auditores.
      en: Deduplicates alerts to Email, Telegram, signed Webhooks, Cloud Relay, or Admin Inbox, and exports Markdown/JSON briefs for Jira plus print-ready auditor reports.
    layer: output
stack:
  - PHP 8.1–8.5
  - Magento 2 / Mage-OS
  - Composer
  - Ed25519 Cryptography
  - PCI-DSS 4.0
  - GitHub Actions CI
  - Docker Sandbox
highlights:
  - es: 100 % solo lectura — nunca modifica código, configuración ni esquema de base de datos.
    en: 100% read-only — never edits code, store config, or database schema.
  - es: Las comprobaciones se ejecutan en Magento Admin y en la línea de comandos.
    en: Checks run in Magento Admin and on the command line.
  - es: Seguro por defecto — escaneos programados y canales de alerta nacen desactivados hasta opt-in explícito.
    en: Safe by default — scheduled scans and alert channels remain disabled until explicit opt-in.
  - es: Matriz CI automatizada en PHP 8.1 / 8.4, split Composer en Packagist y sandbox interactivo en navegador.
    en: Automated PHP 8.1 / 8.4 CI matrix, Packagist Composer split, and zero-backend browser sandbox.
safetyGuarantees:
  - es: Nunca lee ni registra los valores internos de app/etc/env.php; credenciales cifradas por Magento.
    en: Never reads or logs app/etc/env.php secret values; credentials stay encrypted by Magento.
  - es: Verificación criptográfica Ed25519 obligatoria antes de confiar en cualquier feed de amenazas.
    en: Mandatory Ed25519 signature verification before trusting any threat intelligence feed.
  - es: Licencia MIT y código auditable públicamente en GitHub y Packagist.
    en: MIT licensed and publicly auditable across GitHub and Packagist.
demoUrl: https://kadvora.github.io/locksonar/
repoUrl: https://github.com/kadvora/locksonar
packagistUrl: https://packagist.org/packages/kadvora/module-locksonar
icon: /images/projects/locksonar/locksonar-icon.svg
gallery:
  - id: dashboard
    zoomStart: 0.06
    src: /images/projects/locksonar/dashboard.png
    width: 2880
    height: 1800
    tabLabel:
      es: Panel
      en: Dashboard
    caption:
      es: El panel de Magento muestra las alertas por prioridad y el estado de cada parche.
      en: The Magento admin panel shows alerts by priority and the status of each patch.
    alt:
      es: Captura real del panel de seguridad de LockSonar en Magento Adminhtml
      en: Real screenshot of the LockSonar security dashboard inside Magento Adminhtml
  - id: executive-report
    zoomStart: 0.14
    src: /images/projects/locksonar/executive-report.png
    width: 2880
    height: 1800
    tabLabel:
      es: Informe
      en: Report
    caption:
      es: El informe reúne las comprobaciones de PCI-DSS 4.0 para compartirlas con clientes y auditores.
      en: The report brings together the PCI-DSS 4.0 checks for clients and auditors.
    alt:
      es: Captura real del informe ejecutivo y PCI-DSS 4.0 generado por LockSonar
      en: Real screenshot of the LockSonar printable Executive and PCI-DSS 4.0 report
---
