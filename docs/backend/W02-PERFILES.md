# Perfil web y directorio de colaboradores

## Identidad y privacidad

El correo sigue siendo la credencial de acceso y el destino de las invitaciones. En Configuración → Mi perfil, cada cuenta puede elegir un usuario de 3 a 24 caracteres, empezando por una letra de a a z y continuando con letras, números o guion bajo. Se normaliza a minúsculas y la interfaz añade @. La base exige unicidad. Los usuarios existentes conservan el alias por agenda hasta que elijan un nombre. No hay búsqueda pública ni cambios de permisos.

La página de colaboradores solo obtiene el usuario y la miniatura de la contraparte de un vínculo activo. Las solicitudes históricas pierden el nombre al revocarse el vínculo o cambiar su revisión. La consulta de responsables conserva el filtro por cita y persona autorizada. Los candidatos a una reasignación que no tienen un vínculo directo con quien consulta conservan su alias de agenda. Las invitaciones pendientes no exponen perfiles.

## Imágenes

El navegador acepta JPEG, PNG o WebP de hasta 8 MiB. Recorta un cuadrado central y exporta una imagen WebP de 512 × 512 px. El servidor comprueba el contenedor y las dimensiones, rechaza animaciones y vuelve a codificar los píxeles con sharp, sin transferir EXIF a las copias finales. PostgreSQL conserva la foto de hasta 128 KiB y una miniatura de 128 × 128 de hasta 16 KiB. El directorio muestra 48 px y solo recibe la miniatura. Los perfiles no se incluyen en la precaché pública.

Elegimos estas medidas para cubrir pantallas de alta densidad y mantener una vista previa nítida. [Microsoft Graph](https://learn.microsoft.com/en-us/graph/api/profilephoto-get?view=graph-rest-1.0) ofrece, entre otros tamaños, 120 y 504 px. [Google explica la compresión WebP](https://developers.google.com/speed/webp/docs/compression). Las dimensiones concretas de Agenda Virtual son una decisión de diseño.

## API web

- `GET /api/v1/profile/` devuelve únicamente el perfil de la sesión autenticada con `sessionId`, `version`, `username` y `photo` en base64. Sin perfil, versión cero y valores nulos.
- `POST /api/v1/profile/update` exige origen válido, cabecera CSRF, JSON, sesión vigente, versión y usuario. El campo opcional `photo` conserva la foto al omitirse, la elimina con null y la reemplaza con el WebP en base64. La respuesta 204 confirma el cambio. Los códigos 400, 401, 403, 409, 412, 413, 415 y 503 distinguen datos inválidos, sesión ausente, acceso denegado, usuario ocupado, edición obsoleta, tamaño excesivo, tipo incorrecto y servicio no disponible. El backend verifica la autoridad de escritura y serializa por cuenta.
- `GET /api/v1/assistant-links/` y su paginación mantienen `alias` como etiqueta de presentación y agregan `thumbnail` en base64 si existe. No se entrega un enlace público al archivo.

La migración aditiva `20261227000200_user_profiles` debe estar aplicada antes de iniciar esta versión de la API. No modifica las cuentas previas. Las pruebas de integración usan el laboratorio PostgreSQL sintético con custodia de pruebas.
