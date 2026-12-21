# Revisión antes de compartir cambios

Trata cada commit como público. El panel decide qué aparece en la web. Cualquier persona con acceso al código puede leer las fichas ocultas, las fuentes del asistente, las traducciones, las pruebas y las galerías originales.

## Antes del commit

1. Revisa `git status --short` y `git diff --cached`. Comprueba también el correo de autor y el mensaje del commit.
2. Usa dominios de ejemplo, datos sintéticos y variables vacías para secretos. Mantén fuera de Git las credenciales, configuraciones de servicios, identificadores privados, registros y procedimientos de publicación.
3. Examina las imágenes ampliadas, sus metadatos, nombres de usuario, enlaces, licencias y derechos de uso. La carpeta `private-assets` también se incluye en el repositorio.
4. Ejecuta `npm run check:source` en la raíz y revisa el contenido que has preparado con `npm run check:staged`. Si tienes Gitleaks instalado, ejecuta también `gitleaks git --pre-commit --staged --redact=100` antes de confirmar los cambios.

## Antes de cambiar la visibilidad

- Revisa todas las ramas y etiquetas remotas, los mensajes, los archivos eliminados, los informes de pruebas, los registros de Actions, las incidencias, los adjuntos y los resultados de compilaciones anteriores. Comprueba los enlaces a versiones retiradas y las copias externas.
- En un clon limpio, comprueba el historial con `gitleaks git --log-opts="--all --full-history -m" --redact=100` y sigue las [pruebas locales](../README.md#verification). Los detectores automáticos tienen límites y no interpretan el contenido visual.
- Revisa el resultado y los permisos de la integración continua. La validación no publica la aplicación.
- Si encuentras una credencial, detén la publicación, revoca o sustituye el valor y sigue la [política de seguridad](../SECURITY.md). Borrar la línea de la última versión deja las copias anteriores en el historial.
