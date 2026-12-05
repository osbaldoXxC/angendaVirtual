# A04 — evidencia parcial de última actividad de sesión

Estado: PARCIAL; se actualiza junto a la revalidación online del access token,
pero aún no hay rutas que garanticen invocarla en cada petición protegida.

Base: `033a9c97f9010d60ff6dc4ebc72344f50add23f4` (`develop`). Código:
`df7732d99b8bf568d41e95b9d1bd2ead4574dc2c` (`codex/a04-session-activity`).
Fecha local: 2026-12-04. Node `v24.22.3`, pnpm `11.25.0`, Prisma `7.10.1`;
PostgreSQL 18.7 desechable, digest de imagen fijado, loopback efímero y datos
ficticios.

`authenticateAccessToken` ahora actualiza `last_activity_at` en el mismo
`UPDATE … RETURNING` que confirma que el access no venció y su sesión no está
revocada. Token malformado, desconocido, expirado o revocado no cambia la
actividad. La marca es informativa; no añade timeout por inactividad ni extiende
access/refresh/offline.

- `prisma migrate deploy`, `prisma generate`: PASS, 5 migraciones existentes.
- `pnpm test:integration:coverage`: PASS, 10 archivos / 42 pruebas. `session-tokens.ts`:
  97.82% sentencias, 92.85% ramas, 100% funciones y 97.43% líneas.
- `pnpm test:coverage`: PASS, 9 archivos / 27 pruebas; reporte separado.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`: PASS.
- Prueba ficticia verifica que sesión válida actualiza la marca y token inválido
  no lo hace. AP456 cuenta con evidencia parcial del repositorio, no del endpoint.

Pendiente: invocar esta validación en cada endpoint protegido, verificar la
exposición de actividad propia por HTTP, probar carrera de refresh/revocación
end-to-end y completar AP456. La ausencia de timeout por inactividad se mantiene;
G05 global sigue NO APROBADO.
