# Control de Colecta v9 - configuración central con Microsoft Lists

La aplicación es **local-first**: captura y conserva las colectas en IndexedDB aun sin señal. Microsoft Lists es el repositorio central para consultar desde PC y combinar la actividad de distintos colaboradores.

## 1. Crear la lista

En el sitio de SharePoint elegido, cree una lista en blanco llamada `Colectas Andreani` (el nombre puede cambiarse, pero debe coincidir con Configuración en la app).

Conserve la columna `Title` y agregue estas columnas con **exactamente** estos nombres:

| Nombre | Tipo en Microsoft Lists | Observación |
|---|---|---|
| CollectionUid | Una línea de texto | Identificador técnico único |
| LocalNumber | Una línea de texto | Remito de contingencia del dispositivo |
| Status | Una línea de texto | Abierta / Cerrada |
| StartTime | Fecha y hora | Inicio |
| EndTime | Fecha y hora | Cierre |
| Route | Una línea de texto | Jornada / Ruta |
| Carrier | Una línea de texto | Transportista |
| Driver | Una línea de texto | Chofer |
| Plate | Una línea de texto | Patente |
| Operator | Una línea de texto | Operario informado |
| Collaborator | Una línea de texto | Usuario corporativo / colaborador |
| CollaboratorEmail | Una línea de texto | Correo corporativo |
| DeviceId | Una línea de texto | Identificador local del equipo |
| PackageCount | Número | Cantidad de bultos |
| TrackingsJson | Varias líneas de texto, texto sin formato | Detalle de códigos y horas |
| UpdatedAt | Fecha y hora | Última modificación |
| ReceiptUrl | Una línea de texto | Reservada para una futura biblioteca de comprobantes |

También puede ejecutar `crear-lista-sharepoint.ps1` con PnP.PowerShell si su administrador permite ese módulo.

## 2. Registrar la aplicación en Microsoft Entra ID

1. En el centro de administración de Microsoft Entra, abra **Registros de aplicaciones** y cree un registro.
2. En **Autenticación**, agregue una plataforma **Aplicación de página única (SPA)**.
3. Registre como URI de redirección la URL exacta de GitHub Pages, por ejemplo:
   `https://1992fmc.github.io/control-colecta/`
4. En **Permisos de API**, agregue permisos delegados de Microsoft Graph:
   - `User.Read`
   - `Sites.ReadWrite.All`
5. Solicite a un administrador que otorgue el consentimiento requerido por la política de la organización.
6. Copie el **Id. de aplicación (cliente)** y el **Id. de directorio (inquilino)**.

> El Client ID no es un secreto. No cree ni publique un client secret dentro de esta aplicación web.

Para un modelo de mínimo privilegio más estricto, el equipo de identidad puede reemplazar `Sites.ReadWrite.All` por un diseño con acceso limitado al sitio; eso requiere una asignación administrativa adicional y adaptar los permisos de la app registrada.

## 3. Completar Configuración en Control de Colecta

Abra la app en PC o celular y entre en **Configuración**:

- Tenant ID: Id. de directorio (inquilino).
- Client ID: Id. de aplicación (cliente).
- Host de SharePoint: por ejemplo `empresa.sharepoint.com`.
- Ruta del sitio: por ejemplo `sites/Carrier` (sin URL completa).
- Nombre de la lista: `Colectas Andreani`.

Presione **Conectar y probar** e inicie sesión con la cuenta corporativa.

## 4. Funcionamiento operativo

- Cada cambio se guarda primero en el dispositivo.
- Si Microsoft Lists está conectado y hay red, la cola se sincroniza.
- Si no hay red, la colecta sigue funcionando y queda marcada como **Pendiente**.
- Al reconectar, puede tocar el icono `↻` o **Actualizar** en el panel.
- El remito central se asigna con el ID de elemento de Microsoft Lists: `0001-00000001`, `0001-00000002`, etc.
- Hasta la primera sincronización se muestra un remito local de contingencia, por ejemplo `0001-20261130-0001`.
- El panel central combina el contenido de Lists con el historial local y permite filtrar, buscar un tracking, abrir el detalle, generar el PDF y exportar CSV.

## 5. Seguridad y límites de esta versión

- La firma se conserva localmente y se incorpora al PDF; no se sube a Lists en v9 para evitar almacenar una imagen base64 en una columna de lista.
- El PDF se genera bajo demanda desde el detalle, incluso para una colecta central. `ReceiptUrl` queda preparada para una evolución futura con biblioteca documental.
- La app no envía correo automático y no cruza todavía el tracking con WMS/orden/SKU.
- La prevención de duplicados cubre el historial local y la última copia central descargada. Si dos equipos trabajan sin conexión simultáneamente, el segundo conflicto se bloquea al sincronizar y queda visible como **Error** para revisión.
- La primera apertura debe tener Internet para almacenar en caché Microsoft Authentication Library, jsPDF y ZXing. Después, la captura local puede continuar sin red.
