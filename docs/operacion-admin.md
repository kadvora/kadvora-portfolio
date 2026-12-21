# Desarrollo local del panel

La aplicación se puede probar con SQLite y respuestas locales. Usa datos ficticios. El panel local permite ver cómo afectan los cambios a las fichas y al asistente.

## Primera sesión

1. Instala Node 26 y ejecuta `npm ci` en la raíz.
2. En una terminal interactiva ejecuta `npm run admin:password`. Guarda la contraseña que aparece una vez. El verificador local queda en `.chat-data/`, fuera de Git.
3. Ejecuta `CHAT_MODE=mock PORTFOLIO_STORE=sqlite npm run dev` y abre el [panel local](http://127.0.0.1:4322/admin/). Mantén el servidor en el equipo local.
4. Abre el [portfolio](http://127.0.0.1:4322/es/) en otra pestaña. Cambia el orden de los proyectos, guarda y actualiza la portada para comprobar el resultado.

Puedes volver a generar la contraseña local si la pierdes. Los cambios de configuración del entorno requieren reiniciar el servidor. La vista previa de la compilación con `npm run preview` sirve únicamente la parte pública.

## Probar la visibilidad

Las fichas bilingües están en [src/content/projects](../src/content/projects/). Los originales de las imágenes se guardan en [private-assets/images/projects](../private-assets/images/projects/). Al ocultar una ficha, comprueba el catálogo, sus imágenes, el mapa del sitio y las respuestas del asistente. Ocultar un proyecto en el panel conserva sus archivos en Git. Añade solo material que se pueda compartir.

## Pruebas reproducibles

- `npm run test:panel` levanta una instancia temporal con contraseña efímera. Requiere Chromium de Playwright o una ruta al ejecutable en `CHROME_PATH`.
- `npm test` admite un emulador de Firestore en `FIRESTORE_EMULATOR_HOST` con formato `127.0.0.1:puerto`. Sin él se omite la prueba de persistencia correspondiente.
- Para [medir el rendimiento](rendimiento-portfolio.md), compila con `npm run build` y ejecuta `npm run measure` con `LIGHTHOUSE_BIN` definido como ruta absoluta. El script admite `CHROME_PATH` y usa los puertos 4367 y 4368.

Consulta los [criterios de privacidad](privacidad-asistente.md) antes de modificar el tratamiento de conversaciones.
