# Control de Colecta Online v6.0.0

Versión estática lista para GitHub Pages. No requiere compilación.

## Actualizar el repositorio existente

1. Descomprimir `Control-de-Colecta-Online-v6.zip`.
2. Abrir el repositorio `control-colecta` en GitHub.
3. Elegir **Add file → Upload files**.
4. Arrastrar **todo el contenido de esta carpeta** a la raíz del repositorio. Deben reemplazarse `index.html`, `app.js`, `styles.css`, `manifest.webmanifest` y `sw.js`; además deben agregarse `core.js`, `scanner.js`, `VERSION.txt`, este README y la carpeta `icons`.
5. Escribir el mensaje `Actualiza lector móvil 1D a v6` y presionar **Commit changes**.
6. Esperar a que termine el despliegue en **Settings → Pages**.
7. Abrir la URL HTTPS del sitio en Chrome móvil y recargar.

Si el celular conserva la versión anterior por caché: cerrar la pestaña, volver a abrir la URL y recargar. Como último recurso, borrar los datos del sitio desde Chrome → Configuración → Configuración de sitios → Datos almacenados.

## Prueba recomendada para la etiqueta ancha

- Usar la cámara trasera principal, no macro ni ultra gran angular.
- Mantener visible el código completo, incluidos sus dos extremos.
- Probar primero en vertical a 25–40 cm. Si no entra completo, girar el celular a horizontal.
- Evitar reflejos directos; usar linterna solo si no genera brillo sobre la etiqueta.
- Empezar con zoom 1.0×. Aumentarlo únicamente si el código queda demasiado pequeño.
- La lectura es automática: no hay que tomar una foto.

## Reglas funcionales conservadas

- Acepta cualquier valor no vacío que entregue el decodificador o se ingrese manualmente.
- No valida Andreani, transportista, prefijo, longitud, cantidad de dígitos ni expresión regular.
- Bloquea duplicados en la colecta actual y contra el historial local del navegador.
- Conserva apertura/cierre, firma, historial local y remito PDF.

## Nota técnica

El historial permanece en el almacenamiento local de cada navegador. Esta versión no agrega un backend central ni sincronización entre dispositivos.
