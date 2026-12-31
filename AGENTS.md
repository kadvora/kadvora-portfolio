# Kadvora Portfolio (`kadvora.com`)

Portfolio personal profesional de **Alberto Brunet Llinas** (*Founder of Kadvora · Software Engineer*) con identidad oficial **Kadvora** (*La Forja*), bilingüe (**ES / EN**, extensible a FR), modo claro/oscuro, *Case Studies* técnicos y asistente IA acotado con guardarraíles.

## Stack exacto

- **Framework:** Astro 7 con Node 26 y `@astrojs/node` en modalidad middleware, renderizado bajo demanda para páginas configurables y API
- **UI Interactiva:** Islas React 19 + `motion/react` (respetando `prefers-reduced-motion`) + `lucide-react`
- **Estilos y Marca:** Tailwind CSS v4 + tokens oficiales de `kadvora-brand` (`public/brand/kadvora-tokens.css`) + fuentes autoalojadas (`Bricolage Grotesque`, `Inter`, `JetBrains Mono`)
- **Validación y Tests:** Zod + Vitest + ESLint + TypeScript estricto (`tsc --noEmit`)

## Comandos

```bash
npm run dev        # Servidor local Astro (o ./scripts/dev.sh idempotente en 127.0.0.1:4322)
npm run typecheck  # Verificación de tipos Astro + TypeScript
npm run lint       # ESLint sobre src/ y tests/
npm test           # Suite Vitest (esquemas, i18n, knowledge budget <4500 tokens, chat contract)
npm run build      # Build de producción
```

## Estructura

- `public/brand/` — Activos oficiales de `kadvora-brand` (no redibujar logos a mano).
- `private-assets/images/projects/locksonar/` — Capturas reales de LockSonar.
- `src/content/knowledge/` — `profile.yaml` y `education.yaml` (fuente única para web y chatbot).
- `src/content/projects/` — Fichas reales de LockSonar y Kadvora Portfolio. El panel gestiona su visibilidad y orden.
- `/{lang}/workflow/` — Recorrido de ingeniería E2E con datos públicos locales. El ajuste `workflow` controla su visibilidad al margen del catálogo. Kadvora Forge es privado y prepara propuestas que requieren autorización humana independiente para publicar.
- `src/i18n/` — Traducciones `es.json` / `en.json` y utilidades de routing `/es/` y `/en/`.
- `src/lib/chat/` — Contrato Zod compartido (`contract.ts`), compilador de conocimiento (`knowledge.ts`) y respuestas locales, clasificación con Vertex AI por identidad de servicio y OpenRouter opcional.
- `src/components/` — Componentes Astro editoriales e islas React mínimas (chatbot, filtros).

## Restricciones de negocio y seguridad

- **No inventar proyectos ni métricas:** solo publicar fichas reales con `isDemo: false`. Los datos sintéticos se limitan a las pruebas.
- **Nombre exacto:** `Alberto Brunet Llinas` (sin tilde en `Llinas`).
- **Formación:** orden cronológico inverso (DAW → SMR → FP Básica), **sin años**.
- **Sin sopa de etiquetas:** mostrar 3 pilares de foco en la UI principal; el stack concreto va dentro de cada proyecto y en el conocimiento del chatbot.
- **Guardarraíles:** cero HTML crudo en Markdown del chatbot, imágenes Markdown bloqueadas, whitelist de dominios en enlaces, y nunca versionar `.env` ni claves reales.
- **No desplegar a producción ni hacer `git push --force`** sin confirmación explícita del usuario.

## Separación de operaciones

- Este repositorio contiene la aplicación, sus pruebas y el código del Worker. Mantener aquí únicamente desarrollo y verificación local.
- Todas las operaciones de nube, permisos, secretos, DNS, rutas, publicación, verificación remota y mantenimiento se dirigen desde el entorno privado de operaciones, fuera de este repositorio. No ejecutarlas desde este directorio.
- Omitir identificadores de cuentas o proyectos reales, nombres privados, rutas locales, datos de sesión y diarios de operación del código, ejemplos, pruebas y documentación. Elegir dominios reservados para pruebas e identificadores ficticios.
- Antes de compartir cambios, aplicar la [revisión de publicación](docs/revision-publica.md). Mantener los originales de capturas y las traducciones sujetos a la misma revisión.
