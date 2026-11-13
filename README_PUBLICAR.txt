CONTROL DE COLECTA ONLINE — PUBLICACIÓN SIN INSTALAR PROGRAMAS

QUÉ CONTIENE
- Sitio web estático listo para publicar.
- Escaneo continuo con cámara trasera.
- Acepta cualquier código no vacío y bloquea duplicados.
- Historial local, firma, PDF, impresión y respaldo JSON.
- No requiere instalar una app ni Android Studio.

PUBLICACIÓN MÁS SIMPLE (NETLIFY DROP)
1. Desde una PC con navegador, abrir https://app.netlify.com/drop
2. Iniciar sesión si el sitio lo solicita.
3. Arrastrar Control-de-Colecta-Online.zip directamente al área de publicación. También se puede descomprimir y arrastrar la carpeta completa.
4. Netlify entregará una dirección HTTPS del tipo https://...netlify.app
5. Abrir esa dirección directamente en Chrome del celular y permitir Cámara.

ALTERNATIVA (GITHUB PAGES)
1. Crear un repositorio nuevo en GitHub.
2. Subir todos los archivos que están dentro de “online-app” a la raíz del repositorio.
3. En Settings > Pages, elegir “Deploy from a branch”, rama “main” y carpeta “/ (root)”.
4. Abrir la dirección HTTPS indicada por GitHub Pages.

USO
1. Abrir la URL publicada, no el archivo index.html descargado.
2. Completar Nueva colecta y tocar “Abrir colecta y cámara”.
3. Permitir la cámara. La aplicación intenta usar la trasera.
4. Apuntar el código dentro del recuadro: se registra automáticamente.
5. Cerrar la colecta, firmar si corresponde y descargar el PDF.

DATOS Y LIMITACIONES DE ESTA VERSIÓN SIMPLE
- Los datos se guardan en el almacenamiento del navegador del dispositivo.
- No se comparten automáticamente entre celulares o PCs.
- No borrar los datos del sitio/navegador sin antes usar “Exportar respaldo”.
- El correlativo es local a cada navegador; con varios dispositivos podría repetirse.
- La lectura por cámara requiere HTTPS y permiso del navegador.
- Las bibliotecas de escaneo y PDF se cargan desde cdnjs.cloudflare.com o, como alternativa, cdn.jsdelivr.net la primera vez. Si la red corporativa bloquea ambos dominios, Chrome intentará usar el lector nativo; el PDF puede generarse con Imprimir.
- Para datos compartidos, correlativo central y correo automático hace falta una segunda etapa con backend y autenticación.

PRIVACIDAD
La versión entregada no envía las colectas a un servidor propio. Los datos permanecen en el navegador, salvo que el usuario exporte, descargue o comparta un archivo.
