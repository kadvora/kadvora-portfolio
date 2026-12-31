# Desarrollo local del panel

La aplicación se puede probar con SQLite y respuestas locales. Usa datos ficticios. El panel local permite ver cómo afectan los cambios a las fichas y al asistente.

## Primera sesión

1. Instala Node 26 y ejecuta `npm ci` en la raíz.
2. Crea y guarda una contraseña exclusiva para el panel local en tu gestor de contraseñas (18 a 256 caracteres). Ejecuta `npm run admin:password` en una terminal interactiva e introdúcela dos veces. La entrada permanece oculta. Si cancelas o los valores no coinciden, se conserva el acceso anterior. Solo se guarda el verificador en `.chat-data/`, fuera de Git.
3. Ejecuta `CHAT_MODE=mock PORTFOLIO_STORE=sqlite npm run dev` y abre el [panel local](http://127.0.0.1:4322/admin/). Mantén el servidor en el equipo local.
4. Abre el [portfolio](http://127.0.0.1:4322/es/) en otra pestaña. Cambia el orden de los proyectos, guarda y actualiza la portada para comprobar el resultado.

Puedes volver a ejecutar el comando para cambiar la contraseña local. Los cambios de configuración del entorno requieren reiniciar el servidor. La vista previa de la compilación con `npm run preview` sirve únicamente la parte pública.

## Probar la visibilidad

Las fichas bilingües están en [src/content/projects](../src/content/projects/). Los originales de las imágenes se guardan en [private-assets/images/projects](../private-assets/images/projects/). Al ocultar una ficha, comprueba el catálogo, sus imágenes, el mapa del sitio y las respuestas del asistente. Ocultar un proyecto en el panel conserva sus archivos en Git. Añade solo material que se pueda compartir.

En **Portfolio y contactos**, el interruptor **Flujo de ingeniería E2E** controla el recorrido en ambos idiomas. Al desactivarlo y guardar, comprueba que `/es/workflow/` y `/en/workflow/` devuelvan 404 y que desaparezcan el anticipo, los enlaces y las entradas del mapa del sitio. El asistente deja de ofrecer el recorrido y de mencionar Kadvora Forge. La visibilidad de LockSonar se configura por separado.

El flujo se muestra por defecto. Al leer o restaurar una versión antigua sin `workflow`, el panel lo oculta si el catálogo conocido estaba completamente oculto. Los identificadores retirados desaparecen del orden y de la selección. Los nuevos guardados exigen un valor booleano. Si falla la lectura de la configuración, la web oculta el flujo y los proyectos.

## Interpretar el resumen

El selector de 7 o 30 días agrupa actividad por fecha de Madrid. Las vistas, los clics y los inicios de chat son eventos. Una misma persona puede generar varios. El periodo incluye hoy y se conserva al abrir el detalle. El comparador usa los siete días completos hasta ayer y los siete anteriores. Los cambios se muestran en cantidades absolutas cuando existe cobertura previa.

- **Acciones de contacto** suma aperturas del correo, copias correctas y clics en LinkedIn desde el perfil, la sección de contacto o las respuestas del asistente. No permite saber si alguien envió un mensaje. GitHub personal y los botones de portada se cuentan aparte.
- **Flujo E2E** cuenta las vistas de la página por idioma, fuera de las fichas de proyectos. El simulador no registra pasos, nodos ni conexiones. Las preguntas sobre el recorrido se agrupan en **Flujo de ingeniería E2E** y las del proceso habitual en **Proceso de desarrollo**.
- **Clics en proyectos** agrupa aperturas de ficha, demo, código y paquete. Una recarga puede sumar una vista sin clic. El panel indica la visibilidad actual y conserva los eventos anteriores aunque se oculte una ficha.
- **Requieren atención** abre las conversaciones archivadas sin revisar que se reportaron o contienen preguntas sin resolver. El filtro **Sin revisar** también incluye las demás. El signo + indica un recuento parcial. La búsqueda incluye los temas indexados por nombre o código y el selector permite elegir cualquiera de ellos. Los registros antiguos pueden conservar solo ese último tema.
- **Sin registros** indica que no se recibió un agregado diario. El aviso de pérdidas conocidas cubre solo la instancia en ejecución desde su último arranque. La ausencia de avisos no garantiza que se hayan recibido todos los eventos.

- **Sin IA** cuenta preguntas que no iniciaron un intento de clasificación externa. **Intentos de IA** incluye los que terminaron con una respuesta local. La gráfica suma estas dos categorías una sola vez.
- **Sin resolver** indica que el asistente no encontró la información. Puede coincidir con una incidencia. La gráfica incluye todas las preguntas registradas en el tiempo medio. En el detalle, las medias por modo incluyen solo preguntas sin incidencias. Las solicitudes rechazadas por bloqueo o límite del visitante se cuentan aparte. Una respuesta local por cuota o presupuesto sí cuenta como pregunta.
- **Ver incidencias** muestra la causa, el recuento y la hora más reciente por día. Los registros antiguos solo aportan un total. El desglose no contiene preguntas, respuestas ni direcciones IP.
- **Coste estimado** suma los importes disponibles en el periodo elegido. Para Vertex AI se aplican las tarifas de texto del modelo a los tokens declarados, incluido el razonamiento. Una respuesta mal formada puede tener coste. La media usa los intentos liquidados, incluidos los de coste cero, y excluye las reservas pendientes. La factura y los créditos se consultan en el proveedor.

En **Asistente IA**, el presupuesto se reinicia a los 30 días del primer intento. Este ciclo puede tener fechas distintas al gráfico. El importe comprometido incluye el coste redondeado y las reservas pendientes. Un error HTTP de Vertex AI sin cargo libera su reserva. Si no se conoce el coste, por ejemplo tras un tiempo de espera agotado, se mantiene la reserva hasta el reinicio. El saldo anterior al desglose se muestra por separado para evitar atribuirlo a consumo o reservas sin pruebas.

## Pruebas reproducibles

- `npm run test:panel` levanta una instancia temporal con contraseña efímera. Requiere Chromium de Playwright o una ruta al ejecutable en `CHROME_PATH`.
- `npm test` admite un emulador de Firestore en `FIRESTORE_EMULATOR_HOST` con formato `127.0.0.1:puerto`. Sin él se omite la prueba de persistencia correspondiente.
- Para [medir el rendimiento](rendimiento-portfolio.md), compila con `npm run build` y ejecuta `npm run measure` con `LIGHTHOUSE_BIN` definido como ruta absoluta. El script admite `CHROME_PATH` y usa los puertos 4367 y 4368.

Consulta los [criterios de privacidad](privacidad-asistente.md) antes de modificar el tratamiento de conversaciones.
