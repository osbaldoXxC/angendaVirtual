# I02 · Análisis estático local de privacidad

**G06 parcial.** Semgrep OSS 1.190.0 revisó las fuentes Git de `99dd2d53975c93a97a411e145aa647ff5d8ba573` en Windows AMD64 con un contenedor Linux AMD64 descartable. Se exportaron los directorios `apps/backend/src`, `apps/web/src` y `apps/mobile/src`. El contenedor recibió esa copia y las reglas en montajes de solo lectura, con red deshabilitada y sin cuenta de Semgrep. Se utilizó la imagen oficial fijada por el digest `sha256:7addb2e70ff1a67e571b3b5ace219c6148b3cb0ba533008a6e1cf5d6ef164402`. [Versión oficial](https://github.com/semgrep/semgrep/releases/tag/v1.190.0) · [Referencia de Semgrep CLI](https://docs.semgrep.dev/cli-reference).

Las reglas locales comprueban accesos directos a Web Storage, importaciones comunes de AsyncStorage y argumentos directos de consola con material de sesión. Los patrones parten de las restricciones vigentes para web, móvil y registros operativos. [Seguridad y privacidad](../../../vigente/02-SEGURIDAD-Y-PRIVACIDAD.md) · [Reglas Semgrep](../../../../infra/quality/scans/semgrep-privacy.yml).

| Ejecución | Archivos | Coincidencias | Errores |
| --- | ---: | ---: | ---: |
| Control sintético | 3 | 4 esperadas | 0 |
| Backend, móvil y web versionados | 326 | 0 | 0 |

El control tenía dos accesos Web Storage en web, una importación AsyncStorage en móvil y un argumento `tokens.refreshToken` en consola en backend. El mismo archivo de backend incluía una llamada con estado operativo fijo y ficticio, que quedó fuera de las coincidencias. La ejecución versionada cotejó 145 archivos de backend, 95 de móvil y 86 de web con la selección exportada. Los JSON se conservaron temporalmente fuera del repositorio y contienen solo resultados del control sintético o resúmenes de la ejecución sin coincidencias.

- SHA-256 de las reglas ejecutadas `6e52079027962ce1a73edf5cd7faa7772524db34d7b84bff4612fbab4f2d752d`.
- SHA-256 del JSON del control `432e81572e09297966b4adae08b6484f49a6d0195a42e8c09653e9c41cd85f0c`.
- SHA-256 del JSON versionado `7a90cc9d4cf85b8ef76c104075542d2db62ef7e54e4f923f2c1c1dda793824a7`.

Para repetir el escaneo, exportar los tres directorios del SHA indicado con `git archive` y extraerlos en un directorio temporal. Con la imagen verificada ya disponible, usar `$snapshot` para ese directorio y `$rules` para el archivo de configuración.

```powershell
$image = 'semgrep/semgrep@sha256:7addb2e70ff1a67e571b3b5ace219c6148b3cb0ba533008a6e1cf5d6ef164402'
docker run --rm --pull=never --network=none --cap-drop=ALL --security-opt=no-new-privileges --workdir=/input `
  "--mount=type=bind,source=$snapshot,target=/input,readonly" `
  "--mount=type=bind,source=$rules,target=/rules/privacy.yml,readonly" `
  $image semgrep scan --metrics=off --disable-version-check --no-git-ignore `
  --no-rewrite-rule-ids --config=/rules/privacy.yml --json .
```

El resultado se limita a esos tres patrones y esas fuentes. Quedan fuera los flujos indirectos y entre archivos, lenguajes y componentes adicionales, el análisis dinámico y la revisión de los hallazgos abiertos de dependencias e imágenes. Sigue vigente el pin de Python Windows y G06 permanece parcial. [Inventario Trivy](dependencias-trivy.md).
