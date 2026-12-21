# T-030c · CollaborationLists · BLOCKED

En la base 6afe019, la traza View de links.json abre la lista de solicitudes, recibe una solicitud pendiente del propietario con revisión vigente y carga su detalle. La pantalla permite iniciar ApprovalChallenge cuando el título, motivo o lugar propuesto queda vacío al recortar espacios. También ocurre si el título cambia y el lugar solo contiene espacios. La prueba no intenta una aprobación real.

El esquema storedChangeRequestPatchSchema de apps/backend/src/change-request-patch.ts exige texto no vacío tras recortarlo y approval-text-mutation.ts rechaza el parche inválido. Web también lo comprueba. La discrepancia observada afecta a la interfaz móvil.

1. La primera ejecución falló en un título de solo espacios y pasaron 75 casos.
2. Al ampliar el conjunto finito a los otros campos fallaron cuatro y pasaron 75.
3. La reproducción dirigida de prevent approval confirmó los cuatro fallos. Pasaron 13 casos y 62 quedaron fuera del filtro.

La validación productiva queda fuera de los archivos autorizados. Se preserva el borrador completo con sus aserciones en links.patch. Para reproducir en este checkout, ejecutar `git apply docs/operacion/evidencias/I02/T-030c/links.patch` y `pnpm exec vitest run apps/mobile/tests/coverage-mobile-links.test.tsx`. La campaña de módulos independientes no cuenta los 79 casos ni las ocho trazas de esta suite. El cierre de Móvil sigue pendiente.
