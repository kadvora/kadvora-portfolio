# Privacidad del asistente

El asistente responde a preguntas sobre el perfil y los proyectos visibles del portfolio. Las páginas de privacidad en español e inglés describen el tratamiento para el visitante. Este documento resume el comportamiento del código y los controles que deben probarse antes de cambiarlo.

## Flujo de una pregunta

1. El servidor valida el formato y los límites de la consulta. Pide evitar información personal o confidencial. La detección automática de datos sensibles puede fallar.
2. El catálogo se construye con el contenido autorizado. Si el usuario menciona un proyecto oculto, su referencia se resuelve localmente. El historial guardado para revisión no se reutiliza para otras respuestas.
3. En modo local, la pregunta se resuelve en la aplicación. En modo Vertex AI, el servicio clasifica la pregunta depurada entre temas permitidos. OpenRouter es una alternativa de configuración explícita. El servidor construye la respuesta con el contenido del portfolio y limita los enlaces admitidos.
4. Se registran contadores por categoría, con un plazo de 90 días. Estos datos excluyen el texto libre. Los recuentos de temas permiten detectar lagunas incluso cuando no se conserva la conversación.

## Revisión y moderación

| Modo de revisión | Efecto |
| --- | --- |
| `consent` | El visitante permite voluntariamente la revisión de los siguientes intercambios. Es el modo de producción por defecto. |
| `interest` | Admite oposición desde el primer turno. Fuera de desarrollo requiere una evaluación documentada y fechas válidas. Si faltan, se utiliza la revisión voluntaria. |
| `off` | Suspende el archivo y los informes. Se mantienen los controles para solicitar borrado y revisar bloqueos. |

Durante el desarrollo local se puede probar el flujo de oposición con datos ficticios. El plazo consultable de cada archivo es de 30 días desde su inicio y su capacidad es de 50 intercambios. El plazo no se renueva al añadir mensajes. El texto libre puede identificar a alguien aunque se haya retirado la información de red.

Los límites y bloqueos emplean una referencia de red seudonimizada separada del archivo editorial. Una red compartida puede afectar a varias personas. El visitante puede apelar sin adjuntar la conversación. Al informar de un error, selecciona qué intercambios compartir y si los vincula a su reclamación.

## Dispositivo y borrado

- La pestaña conserva el historial durante 30 minutos de inactividad. Borrarlo de la pantalla y solicitar la eliminación de la copia del servidor son acciones independientes.
- La preferencia de oposición se comparte entre pestañas del navegador hasta retirarla o borrar los datos del sitio.
- Las referencias y credenciales de borrado se conservan localmente durante la vigencia del archivo. Si se pierden, el visitante dispone del contacto de privacidad.
- Los registros vencidos se excluyen al consultar. La limpieza física es asíncrona. Las escrituras tardías no deben recuperar conversaciones eliminadas.

## Revisión de textos y pruebas

El [borrador bilingüe](../infra/public-notices.draft.json) contiene texto público de referencia. Los avisos efectivos deben corresponder al proveedor, los fines, los plazos, los destinatarios y las garantías aplicables. Una validación de estructura o fecha no sustituye la revisión jurídica. La aprobación y la configuración efectiva se gestionan en el entorno privado de operaciones.

Al probar cambios, verificar las dos traducciones, los tres modos, la oposición entre pestañas, las solicitudes de borrado, la caducidad, la selección de mensajes y la separación entre sanciones y presupuesto. Usar solo datos ficticios en las pruebas y capturas.
