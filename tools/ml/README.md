# Validación local de anotaciones JSONL

`validate_jsonl.py` comprueba un formato indicado por quien lo ejecuta. No selecciona ni aprueba el catálogo de intenciones o entidades. Su resultado no acredita revisión humana, consenso, procedencia, licencia, cobertura ni ausencia de todas las posibles fugas.

Cada línea debe ser un objeto JSON en UTF-8. Se indican los nombres de los campos para texto, lista de entidades e inicio y fin exclusivo de cada span. También pueden indicarse el campo de valor literal, un identificador único y campos de agrupación. Los offsets se interpretan como puntos de código Unicode. Los campos de grupo obligatorios deben estar presentes; los opcionales se verifican cuando tienen valor.

Ejemplo de invocación con nombres de campos candidatos y archivos ficticios locales ya existentes:

```text
python tools/ml/validate_jsonl.py --split train train.jsonl --split test test.jsonl --text text --entities entities --start start --end end --value value --id-field id --group-field template_group --optional-group-field speaker_group
```

Comprueba JSON y claves duplicadas, tipos básicos, límites y valores de spans, solapamiento, texto e identificadores duplicados y grupos presentes en distintos splits. Los duplicados de texto se detectan por coincidencia exacta; no detecta paráfrasis ni otros grupos relacionados no declarados. Informa el nombre del split y número de línea sin imprimir registros o valores. Devuelve código de salida cero si las comprobaciones pasan y uno si encuentra errores. El usuario debe seleccionar campos y splits adecuados antes de ejecutar la herramienta.

## Huellas de archivos por split

`split_hashes.py` calcula SHA-256 y tamaño sobre los bytes exactos de cada archivo ya existente. Los nombres de split son etiquetas técnicas elegidas por quien ejecuta el comando y no deben contener datos sensibles. El manifiesto no guarda rutas ni contenido; su salida se puede guardar localmente para verificar los mismos archivos más adelante.

```text
python tools/ml/split_hashes.py create --split train train.jsonl --split test test.jsonl > hashes.json
python tools/ml/split_hashes.py verify --manifest hashes.json --split train train.jsonl --split test test.jsonl
```

Los splits repetidos, archivos repetidos o contenidos con la misma huella se rechazan. La herramienta no valida JSONL, independencia de grupos, procedencia, revisión humana ni aprobación del catálogo; usar además las validaciones aplicables. Las diferencias en codificación o saltos de línea cambian la huella.

Se compara la identidad, el tamaño y la fecha de modificación del destino resuelto con el descriptor abierto antes de leer. Durante la lectura se comparan también las marcas de tiempo del descriptor, y al terminar se comprueba que la ruta siga identificándolo. Si se observa un cambio, se rechaza la operación. Estas comprobaciones dependen de los metadatos del sistema de archivos y no demuestran inmutabilidad frente a cambios que no los alteren o que ocurran fuera de la lectura.

## Comparar dos revisiones

`compare_reviews.py` compara dos exportaciones JSONL anteriores al consenso. La persona que lo ejecuta indica los campos del formato candidato y dos identificadores de revisor distintos. La herramienta comprueba que los archivos sean diferentes y que cada uno tenga IDs únicos, texto, intención y entidades con spans válidos. Empareja por ID, informa registros ausentes y compara texto, intención y entidades por tipo e intervalo, sin importar el orden de estas últimas.

```text
python tools/ml/compare_reviews.py --review revisor_1 revision_1.jsonl --review revisor_2 revision_2.jsonl --id-field id --text text --intent intent --entities entities --entity-type type --start start --end end --value value
```

Los mensajes solo incluyen números de línea y categorías de incidencia. El programa no imprime textos, etiquetas ni IDs de los ejemplos. Termina con código cero si los registros comparables coinciden y con código distinto de cero ante errores o discrepancias. Ejecutar también `validate_jsonl.py` para las comprobaciones de grupos y splits: la comparación no valida procedencia, etiquetas aprobadas, cobertura por clase, ni comprueba que las identidades correspondan a personas humanas independientes. Un resultado sin diferencias no constituye ratificación ni consenso documentado; esos pasos siguen siendo humanos.

Pruebas locales con fixtures ficticios:

```text
python -m unittest discover -s tests/ml -p "test_*.py" -v
```
