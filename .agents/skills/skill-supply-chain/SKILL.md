---
name: skill-supply-chain
description: Audita skills y dependencias externas bajo demanda antes de instalar o usar.
---
# skill-supply-chain

Consulta `config/skills-manifest.json`, `docs/agentes/SKILLS.md` y `PRECONFIGURACION.md`. No exigir instalar todas las skills externas antes de tareas que no las necesiten: audita una skill externa únicamente cuando vaya a utilizarse. Verifica repositorio oficial, commit/revisión exacta, licencia, scripts, permisos, rutas, colisiones y checksum/hash; no ejecutar instaladores remotos ni alterar configuración global sin autorización explícita. En dependencias de proyecto, exige versiones estables exactas, lockfile e `--ignore-scripts` cuando aplique.
