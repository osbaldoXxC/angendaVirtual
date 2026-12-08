# Validación local de anotaciones JSONL

`validate_jsonl.py` comprueba un formato indicado por quien lo ejecuta. No selecciona ni aprueba el catálogo de intenciones o entidades. Su resultado no acredita revisión humana, consenso, procedencia, licencia, cobertura ni ausencia de todas las posibles fugas.

Cada línea debe ser un objeto JSON en UTF-8. Se indican los nombres de los campos para texto, lista de entidades e inicio y fin exclusivo de cada span. También pueden indicarse el campo de valor literal, un identificador único y campos de agrupación. Los offsets se interpretan como puntos de código Unicode. Los campos de grupo obligatorios deben estar presentes; los opcionales se verifican cuando tienen valor.

Ejemplo de invocación con nombres de campos candidatos y archivos ficticios locales ya existentes:

```text
python tools/ml/validate_jsonl.py --split train train.jsonl --split test test.jsonl --text text --entities entities --start start --end end --value value --id-field id --group-field template_group --optional-group-field speaker_group
```

Comprueba JSON y claves duplicadas, tipos básicos, límites y valores de spans, solapamiento, texto e identificadores duplicados y grupos presentes en distintos splits. Los duplicados de texto se detectan por coincidencia exacta; no detecta paráfrasis ni otros grupos relacionados no declarados. Informa el nombre del split y número de línea sin imprimir registros o valores. Devuelve código de salida cero si las comprobaciones pasan y uno si encuentra errores. El usuario debe seleccionar campos y splits adecuados antes de ejecutar la herramienta.

Pruebas locales con fixtures ficticios:

```text
python -m unittest discover -s tests/ml -p "test_*.py" -v
```
