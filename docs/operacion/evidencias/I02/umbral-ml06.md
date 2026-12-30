# I02 · Revisión IA de los umbrales ML06.04

La repetición de la propuesta de T-024a produjo el mismo JSON que `c058fcf`, SHA-256 `2f8668e9531780384cd25f42d40c9fc3b48766b517a329db7f6fb381544fd708`. Se ejecutó sobre el código integrado en `8bd47cb`, Windows AMD64, Python 3.12.4 y PyTorch 2.12.0 CPU. Cinco semillas 101/202/303/404/505, desarrollo versionado con 1.071 ejemplos de entrenamiento y 139 conocidos de validación, más seis negativos sintéticos OOD conocidos durante desarrollo. Se verificó el hash del JSONL antes de ejecutar. Test y holdout permanecieron cerrados.

```text
python -B -m agenda_nlu.rejection_probe --development-file <blob de desarrollo LF> --development-sha256 a35a9426d849bf11cb2706ebf9ecaab2692d489899524ed442c4caa59e37168a
```

Rechazos de ejemplos conocidos por semilla, usando `1−máx conocido`.

| Umbral candidato | Consulta temporal, de 58 | Propuesta temporal, de 73 | Propuesta no temporal, de 8 |
| --- | ---: | ---: | ---: |
| 0,2 | 43–56 | 19–40 | 0–8 |
| 0,4 | 35–51 | 11–25 | 0–7 |
| 0,6 | 22–44 | 1–20 | 0–6 |
| 0,8 | 2–14 | 0–3 | 0–1 |

A 0,4, el mismo método rechazó entre 3 y 6 de los seis OOD. La validación de conocidos carece de diálogo y aprobación de propietario. En las cinco semillas la NLL después de calibrar quedó entre 1,2511 y 1,5503. La misma partición conocida interviene en selección de época, calibración y comparación.

**Resultado técnico.** Reproducción PASS. Los candidatos conservan una variación amplia por semilla y un compromiso entre rechazos de consultas válidas y aceptación de OOD. Falta evidencia de las cohortes sin soporte. Ningún umbral se congela ni se activa. ML06.04 queda parcial y ML06.05 permanece sin ejecutar. AP907 conserva evidencia reproducible. AP909 y AP911 siguen parciales, y AP908/AP914 necesitan una decisión técnica sustentada y una evaluación congelada separada.
