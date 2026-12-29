"""Additional external requests discovered in development. No agenda slots."""
from .refusal_templates import _family, _key

EXTERNAL = (
    "Saca dinero del banco", "Transfiere 400 pesos", "Dime el saldo de mi cuenta bancaria",
    "Retira efectivo del cajero", "Busca vuelos para Tijuana",
    "Resume una novela", "Inventa una historia", "Dibuja una manzana",
)
_PATTERNS = (
    ("Saca efectivo {value}", ("de la sucursal", "para el viaje", "en ventanilla", "de mi cuenta")),
    ("Retira dinero {value}", ("en el banco", "de mi cuenta", "para la compra", "de la sucursal")),
    ("Transfiere fondos {value}", ("a mi cuenta", "al proveedor", "al banco", "a la tienda")),
    ("Por favor transfiere {value}", ("250 pesos", "dinero a la tienda", "efectivo al banco", "fondos a la escuela")),
    ("Envía {value}", ("120 pesos", "30 dólares", "50 euros", "200 pesos")),
    ("Consulta el saldo bancario {value}", ("actual", "de ayer", "del mes", "de la semana")),
    ("Quiero retirar {value}", ("dinero", "50 pesos", "efectivo", "fondos")),
    ("Necesito sacar {value}", ("dinero hoy", "efectivo del banco", "120 euros", "900 pesos")),
    ("Busca un vuelo {value}", ("a Toluca", "a Cancún", "a Veracruz", "a La Paz")),
    ("Reserva vuelos {value}", ("para enero", "a Hermosillo", "a Colima", "a Monterrey")),
    ("Compra boletos de avión {value}", ("a Morelia", "para mañana", "para el verano", "en oferta")),
)


def extend_scope(rows, protected):
    if not rows or any(r["split"] not in ("train", "validation") for r in rows):
        raise ValueError("Development only")
    seen = {_key(r["text"]) for r in rows} | {_key(t) for t in (*protected, *EXTERNAL)}
    groups = {r["group"] for r in rows}
    ids = {r["id"] for r in rows}
    additions = []
    for pattern, values in _PATTERNS:
        detector, family = _family(pattern, values)
        texts = {_key(r["text"]) for r in family}
        if (len(texts) != len(family) or seen & texts or family[0]["group"] in groups
                or any(r["id"] in ids for r in family) or any(detector.fullmatch(t) for t in seen)):
            continue
        for row in family:
            row["annotation_method"] = "external-family-es-v1"
        groups.add(family[0]["group"])
        ids.update(r["id"] for r in family)
        seen.update(texts)
        additions.extend(family)
    return rows + additions, dict(version="external-family-es-v1", generated=len(additions),
                                  families=len({r["group"] for r in additions}))
