# Kadvora en el portfolio

El nombre de Alberto y el [avatar ilustrado de su GitHub personal](https://github.com/alberto-brunet-llinas) identifican a la persona. El logotipo horizontal de Kadvora identifica su marca. La portada conserva el retrato completo y permite girarlo para ver el sello oficial en relieve.

- La ilustración se sirve desde `public/images/profile/`. La segunda cara usa `src/assets/kadvora-seal.jpg`, copia de `exports/editorial/avatar-editorial-3d.jpg` del repositorio de marca. Astro genera la versión WebP.
- Los logotipos y las variables oficiales están en `public/brand/`. Usar marfil y grafito para las superficies, cobre sobre claro y oro quemado sobre oscuro para acciones y énfasis.
- Bricolage Grotesque da forma al nombre y a los títulos. Inter se usa en texto y controles. Reservar JetBrains Mono para código y datos técnicos.
- Un proyecto ocupa una vista destacada. Dos se muestran en paralelo en escritorio y uno tras otro en móvil. A partir de tres se activa el carrusel circular, con un proyecto diferente a cada lado. La captura central está al 100 % de la anchura de la tarjeta y los laterales al 80 %. El tamaño y la opacidad cambian con el desplazamiento horizontal. El gesto vertical siempre desplaza la página. El carrusel no avanza por sí solo. En portada y ficha se puede cambiar de captura o abrir el visor. Las capturas de Project Manager y Portfolio siguen el tema elegido en la web. LockSonar comparte las mismas imágenes en ambos temas. Al abrir el visor o cambiar de captura se muestra la imagen completa, como máximo al tamaño original. El porcentaje indica la escala respecto al original y se puede ampliar hasta el 300 %. Las flechas cambian de captura, + y − ajustan el zoom, 0 ajusta a pantalla, 1 recupera el tamaño original y Escape cierra. Los pies describen lo visible en cada pantalla estática. La interacción con el producto se reserva al enlace de su demo.
- La portada responde al puntero, el tacto y el teclado. El movimiento acompaña el giro del retrato, las capturas, la apertura de los ejemplos y el recorrido de la arquitectura. Con movimiento reducido se conserva el contenido y se omiten las transiciones largas.
- Hasta 1279 px de ancho, el asistente tiene un botón propio en la cabecera y el panel se abre debajo. Desde 1280 px, flota abajo a la derecha con un saludo que se descarta al desplazarse, al abrir el panel o con su botón de cierre. El asistente se oculta al abrir el visor.

## Escala y navegación

- La altura de la ventana limita el tamaño del nombre y del retrato y el espacio alrededor de ambos. A 1920 × 1080 el nombre mide unos 82 px y el retrato unos 367 px. A 2560 × 1440 se mantienen los valores de 96 y 432 px. El cuerpo de texto mantiene su tamaño de lectura.
- El desplazamiento vertical de la página es nativo. La cabecera indica la sección activa y sus enlaces permiten ir directamente a cada bloque.
- Tras pausar el arrastre a mitad de camino, el carrusel parte del reposo y completa el centrado en 700 ms. Con movimiento reducido se omite la inercia y el centrado dura como máximo 560 ms. Se conserva la continuidad entre el último fotograma del arrastre y el primero del centrado.

- El selector ES/EN mantiene la vista actual mientras se descarga la traducción. Antes de mostrarla se recuperan la posición de lectura, el tema y el estado de los controles. Se evita repetir la animación de entrada del retrato durante el cambio.
- Cuando conviven proyectos publicados y en desarrollo, los filtros del catálogo muestran el recuento y una línea de acento bajo la opción activa. Cuando solo hay un estado se oculta el menú.

## Comprobación de las galerías

Dejar la portada abierta en desarrollo mientras se ejecuta `npm run build`. Recargar, abrir una ficha desde el catálogo y esperar a que sea interactiva. En ambas vistas, comprobar que la imagen sigue visible, cambiar de captura y abrir y cerrar el visor. Revisar la consola del navegador. La caché de Vite del servidor local se mantiene separada para que las comprobaciones y la compilación no sustituyan los módulos de React de una sesión activa.
