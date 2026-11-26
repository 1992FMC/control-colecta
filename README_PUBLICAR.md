# Control de Colecta Online v8.0.0

Versión estática lista para GitHub Pages, sin compilación. Parte de v7 y conserva el fallback ZXing para iPhone/Safari.

## Actualizar el repositorio existente

1. Descomprimir `Control-de-Colecta-Online-v8.zip`.
2. Abrir el repositorio `control-colecta` en GitHub.
3. Elegir **Add file → Upload files**.
4. Arrastrar todo el contenido de la carpeta descomprimida a la raíz del repositorio y aceptar el reemplazo de los archivos existentes.
5. Usar el mensaje `Actualiza captura manual controlada a v8` y presionar **Commit changes**.
6. Esperar a que termine el despliegue en **Settings → Pages**.
7. Cerrar y volver a abrir la URL HTTPS en los celulares.

Si aparece la versión anterior por caché, cerrar todas las pestañas del sitio y abrir nuevamente la URL. Si está agregada a la pantalla de inicio, cerrar la app por completo y volver a abrirla.

## Cambios operativos

- El campo de apertura se llama **Jornada / Ruta**.
- La cámara abre y muestra la vista previa, pero no captura códigos por sí sola.
- Para registrar un bulto: alinear el código completo y tocar **Leer código ahora**.
- Cada toque analiza una imagen puntual. Si no detecta el código, ajustar distancia o enfoque y volver a tocar.
- Un código detectado pasa por el control de duplicados antes de registrarse.

## Compatibilidad conservada

- Android/Chrome: BarcodeDetector nativo cuando está disponible, con ZXing como respaldo.
- iPhone/iPad/Safari: ZXing automático cuando BarcodeDetector no está disponible.
- Cámara trasera, selector de cámara, zoom, linterna y reenfoque según el dispositivo.
- Aceptación de cualquier código no vacío, sin reglas de Andreani, prefijo, longitud o formato.
- Historial local, firma, cierre y remito PDF.

La primera apertura necesita conexión para descargar ZXing. El historial continúa siendo local a cada navegador; v8 no incorpora backend ni sincronización entre dispositivos.
