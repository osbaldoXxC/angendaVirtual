# I02.03 · Dependencias e imágenes base con Trivy

**G06 parcial.** Se escaneó el candidato `6b74e15027e80275161aa862ebf6a8d20a7bb5a9`. Se contrastaron dependencias fijadas en manifiestos e inventarios de las imágenes base de Node y del PostgreSQL de laboratorio. Los recuentos corresponden a pares de paquete y aviso que devuelve Trivy. Una sola CVE puede aparecer en varios paquetes de una imagen.

## Herramienta y alcance

- Trivy 0.77.0 para Linux AMD64. El archivo `trivy_0.77.0_Linux-64bit.tar.gz` coincide con el SHA-256 `c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6` de la [publicación inmutable](https://github.com/aquasecurity/trivy/releases/tag/v0.77.0).
- Base pública `ghcr.io/aquasecurity/trivy-db` con manifiesto `sha256:91d0f56e004f85b94c95f35732495104591a5564cbf9d9437be6b75cd4e279fd`, capa `sha256:cfe71fa583c77f65f63b41f3c31104097100fac8e036e5f9d42bc894d164c10a` y fecha de actualización `2026-12-20T01:19:43.703029032Z`. Se verificó la capa antes de extraerla.
- El escáner ejecutó `trivy fs` sobre una exportación de manifiestos rastreados y `trivy image --input` sobre archivos de `docker image save --platform linux/<arquitectura>`. Ambos usaron `--scanners vuln --cache-backend memory --offline-scan --skip-db-update --skip-java-db-update --skip-check-update --skip-version-check --disable-telemetry --ignorefile /dev/null --format json --list-all-pkgs`. `fs` incluyó dependencias de desarrollo y el manifiesto Python de CPU para Windows. El contenedor se ejecutó con `--network none`, entradas de solo lectura y sin socket Docker. [Referencia del escaneo de archivos](https://trivy.dev/docs/latest/references/configuration/cli/trivy_filesystem/).

## Resultados de las referencias vigentes

| Entrada | Plataformas | Paquetes | Altos | Críticos |
| --- | --- | ---: | ---: | ---: |
| `pnpm-lock.yaml` | Manifiesto | 868 | 0 | 0 |
| `requirements-cpu-win-py312.txt` | Manifiesto Windows | 31 | 1 | 0 |
| Node 24.22.3 base, Debian 12.15 | AMD64 y ARM64, conteos por variante | 88 | 27 | 1 |
| Node 24.22.3 base, paquetes Node | AMD64 y ARM64, conteos por variante | 146 | 28 | 0 |
| PostgreSQL 18.7 de laboratorio, Debian 13.7 | AMD64 y ARM64, conteos por variante | 148 | 144 | 1 |
| PostgreSQL 18.7 de laboratorio, `gosu` | AMD64 y ARM64, conteos por variante | 4 | 30 | 1 |

- `setuptools==78.1.0` coincide con CVE-2025-47273 en el entorno de entrenamiento Windows. Una copia temporal con `78.1.1` conservó los 31 paquetes y eliminó el único hallazgo alto. El propietario indicó conservar el pin actual. El aviso sigue abierto en el manifiesto. [Aviso del mantenedor](https://github.com/pypa/setuptools/security/advisories/GHSA-5rjg-fvgr-3xxf).
- Node usa `sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54`. El crítico CVE-2023-45853 se atribuye a `zlib1g` por paquete fuente. Los dos inventarios carecen de MiniZip y Debian documenta que su implementación afectada no se compila desde ese paquete fuente en Bookworm. Se registra esa discrepancia sin añadir una exclusión al escáner. Debian confirma otros casos, por ejemplo CVE-2025-6020 en la versión instalada de PAM. [Debian sobre zlib](https://security-tracker.debian.org/tracker/CVE-2023-45853) · [Debian sobre PAM](https://security-tracker.debian.org/tracker/CVE-2025-6020).
- PostgreSQL usa `sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a`. Debian confirma la versión afectada de `libxml2` para CVE-2026-6653 y la clasifica con menor urgencia que Trivy. Para `gosu`, el inventario detecta Go 1.24.6 y el aviso de Go declara esa versión afectada. Queda por determinar la aplicabilidad en el binario. [Debian sobre libxml2](https://security-tracker.debian.org/tracker/CVE-2026-6653) · [Aviso de Go](https://pkg.go.dev/vuln/GO-2026-4337).

Huellas SHA-256 de los informes originales:

| Informe | SHA-256 |
| --- | --- |
| Manifiestos | `bfdf1755979559ed581d262d99fe2bd1567f3a8883755cdfbd369542c7a54a55` |
| Node AMD64 | `996ac76b34754c68131dc674ab011a924ff27743052d1a320f15915e45141c11` |
| Node ARM64 | `04af5f9f0b897c37c98bd99e1a1eaebad363e7e42db9f8dbd3a8bde6a4996c27` |
| PostgreSQL AMD64 | `1c2a321233b35377ef3e8046b986247a6272a6d6e4912adcc127f6e263c28840` |
| PostgreSQL ARM64 | `3bb4d0474e78ea0896ad1adfb82b06844f36339742e8087437d99946436a1b1f` |

## Comparación de digests publicados para ARM64

- Node 24.22.3 Bookworm Slim `sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530` produjo el mismo conjunto de combinaciones de aviso, paquete, versión y severidad. Informe `0a5c7c672ff65ba601eff854620eed9de3300ca6d4500b933eeb71d828dabfab`.
- PostgreSQL 18.7 `sha256:5bf055c7e002b432aea71501b03b09c53097f68e4456a87529efb48637fae579` actualiza Debian a 13.8 y reduce los hallazgos altos del sistema de 144 a 73. Conserva los dos críticos detectados y los 30 hallazgos altos de `gosu`. Informe `fc399dca56de27422a80ad409329fb9f3dac1ea52dee2a46f7c87f59803db714`.

La comparación inspeccionó las capas de ambos candidatos. Los digests fijados en el repositorio siguen vigentes.

Quedan pendientes la revisión de los avisos aplicables, la actualización o mitigación comprobada de los componentes afectados, la imagen final de aplicación y los análisis restantes de G06. La severidad de una coincidencia de inventario se contrasta con el proveedor antes de calificar el riesgo del producto.
