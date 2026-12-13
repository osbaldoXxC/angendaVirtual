# Evaluación sintética de voz

Desde la raíz se puede reproducir la medición con PowerShell 7 en Windows, System.Speech, Python 3.12 y los modelos locales indicados en [la evidencia de Vosk](../../../docs/ml/EVIDENCIA-STT-SINTETICO.json). La prueba del backend también necesita el entorno de PyTorch en `~/.codex/venvs/agenda-torch` y el ciclo de desarrollo local verificado.

```powershell
$lab = Join-Path $env:LOCALAPPDATA 'AgendaVirtual/ML/stt-lab'
$python = Join-Path $lab 'venv/Scripts/python.exe'
$model = Join-Path $lab 'vosk-model-small-es-0.42'
foreach ($voice in 'Microsoft Helena Desktop','Microsoft Pablo') {
    & ./packages/agenda_nlu/experiments/Measure-SyntheticStt.ps1 -Voice $voice -Python $python -Model $model
}
$env:AGENDA_SYNTHETIC_VOICE_MODEL = '1'
& ./node_modules/.bin/vitest.cmd run apps/backend/tests/nlu-text-turn.test.ts --maxWorkers=1
```

El generador usa ocho frases ficticias. Repite cada frase con ruido uniforme de semilla fija. El audio PCM16 mono de 16 kHz pasa por memoria a un proceso nuevo por muestra. Los resultados agregados comparan cada texto normalizado y cuentan la presencia literal de los términos críticos. La latencia incluye el arranque del proceso y la carga del modelo. La prueba integrada utiliza sesión y base de datos simuladas y comprueba el rechazo de un correo personal y la revisión de una cita tras corregir el texto.

Ambas voces corresponden a es-ES. Quedan pendientes la evaluación con hablantes de español de México, micrófonos físicos y las mediciones de capacidad conjunta en el entorno ARM64 autorizado. La selección del motor continúa abierta.
