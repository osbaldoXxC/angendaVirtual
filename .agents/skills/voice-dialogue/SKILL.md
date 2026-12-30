---
name: voice-dialogue
description: Integra STT autoalojado, TTS local y diálogo determinista con confirmación explícita.
---
# voice-dialogue

Consulta `docs/vigente/04-ML-VOZ-Y-CONTEXTO.md` y ficha activa. STT/NLU online EC2; audio <= 60 s y <= 10 MB en RAM acotada sin persistencia y eliminación inmediata tras transcribir. Transcripción editable ante incertidumbre; aclaración específica con alternativas autorizadas; máximo 5 instrucciones; toda mutación requiere confirmación explícita y aprobaciones mantienen OTP `APPROVAL` separado. Cola 1 activa global / 20 pendientes globales / 5 por usuario; contexto 30 min; privacidad vocal por tipo de dato y fallback textual.
