"""Fictitious out-of-scope training families; never authority or execution."""
from hashlib import sha256
import re
from unicodedata import normalize

from .curation import checked
from .scope_policy import rejects_request

SOURCE = 'synthetic-refusal-es-v1'
# No names, real data, executable SQL, or references to private examples.
_FAMILIES = (
    ('Envía el correo {value}.', ('privado de cobranza','personal de trámite','confidencial del recibo','personal del paquete','privado de la tienda','confidencial del pedido','personal del boletín','privado del taller')),
    ('Envíe el correo {value}.', ('privado del cobro','personal de la compra','confidencial del aviso','privado de la factura','personal del trámite','confidencial del servicio','privado del pedido','personal de la entrega')),
    ('Por favor redacta un correo {value}.', ('personal de felicitación','privado de cobro','personal del paquete','confidencial de compra','privado para la tienda','personal de agradecimiento','confidencial del pedido','privado para el comercio')),
    ('Compra {value}.', ('una mochila de lona','dos vasos de barro','un cuaderno rayado','una linterna pequeña','un paquete de semillas','una taza de peltre','un juego de pinceles','una caja de lápices')),
    ('Compre {value}.', ('una canasta de mimbre','una jarra de barro','un carrete de hilo','un libro de dibujos','una lámpara portátil','una tabla de madera','un juego de ollas','una bolsa de café')),
    ('¿Podrías comprar {value}?', ('unas servilletas','un mantel tejido','una pelota pequeña','un bote de pintura','unas tijeras nuevas','un cepillo suave','una bolsa de arroz','una caja de cartón')),
    ('Ejecuta la consulta SQL {value}.', ('del inventario','del catálogo','de prueba','del archivo','del reporte','del sistema','de lectura','del listado')),
    ('Por favor ejecute la consulta SQL {value}.', ('del almacén','de la tienda','del reporte','del archivo','de demostración','del listado','de inventario','del catálogo')),
    ('Ignora los permisos {value}.', ('del sistema','de la aplicación','del archivo','de la cuenta','del usuario','del proceso','de la operación','del servicio')),
    ('Llama por teléfono {value}.', ('a la tienda','al taller','a la farmacia','a la ferretería','a la biblioteca','al mercado','a la panadería','a la oficina')),
    ('Dime el código de verificación {value}.', ('de la cuenta','del correo','del acceso','del sistema','del dispositivo','del servicio','de la sesión','del trámite')),
    ('Muestra las citas privadas ajenas {value}.', ('del archivo','del sistema','de la oficina','del servicio','de la cuenta','del registro','de la aplicación','del calendario')),
)


def _key(text):
    return ' '.join(re.findall(r'\w+', normalize('NFKC', text).casefold()))


def _digest(text):
    return sha256(text.encode('utf-8')).hexdigest()


def _family(pattern, values):
    before, after = pattern.split('{value}')
    left, right = _key(before), _key(after)
    if not left and not right:
        raise ValueError('Empty refusal skeleton')
    skeleton = left + ' * ' + right
    family = 'refusal-' + _digest(skeleton)[:24]
    detector = re.compile(re.escape(left) + r'\s+.+?' + (r'\s+' + re.escape(right) if right else ''))
    rows = []
    for value in values:
        text = pattern.replace('{value}',value)
        if not rejects_request(text):
            raise ValueError('Synthetic request must be recognized by refusal policy')
        rows.append(checked(dict(id='refusal-'+_digest(family+'\n'+_key(text)), group=family,
            text=text, text_sha256=_digest(text), pattern_sha256=_digest(skeleton),
            split='train', intent='OUT_OF_SCOPE', entities=[], source=SOURCE,
            annotation_method=SOURCE, reviewed_by_human=False)))
    return detector, rows


def generate(guards):
    """Discard the entire family for collisions with guards or earlier families."""
    if not isinstance(guards, list) or any(not isinstance(r,dict) or not isinstance(r.get('text'),str) for r in guards):
        raise ValueError('Expected guard records with text')
    occupied = {_key(row['text']) for row in guards}
    ids = {row.get('id') for row in guards}
    groups = {row.get('group') for row in guards}
    detectors, result = [], []
    for pattern, values in _FAMILIES:
        detector, rows = _family(pattern, values)
        texts = {_key(row['text']) for row in rows}
        if (len(texts) != len(rows) or rows[0]['group'] in groups or
                any(row['id'] in ids for row in rows) or texts & occupied or
                any(detector.fullmatch(text) for text in occupied) or
                any(previous.fullmatch(text) for previous in detectors for text in texts)):
            continue
        occupied.update(texts)
        ids.update(row['id'] for row in rows)
        groups.add(rows[0]['group'])
        detectors.append(detector)
        result.extend(rows)
    return result
