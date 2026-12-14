"""Conjunto DEMOSTRATIVO del mercado (8 productores · 12 fincas · 24 cultivos · 24 ofertas).

Todo es FICTICIO: nombres comerciales, cantidades, precios y coordenadas. No representa a productores reales.
Solo los códigos territoriales son reales y se RESUELVEN consultando geo_units (nunca se inventan).

Identificación (sin tocar el esquema): ids deterministas (uuid5) + marcador visible "[DEMO]" en nombres y
descripciones + document_type 'DEMO'. La limpieza solo borra filas cuyo id esté en este conjunto Y conserve el marcador.
"""

import uuid
from dataclasses import dataclass

DEMO_NAMESPACE = uuid.UUID("5e0c1c8a-4f1d-4c53-9a0e-0d3e7a52a001")
MARKER = "[DEMO]"
DEMO_DOC_TYPE = "DEMO"
DEMO_ORG = "DEMO · Datos demostrativos"
DEMO_NOTE = f"{MARKER} Dato ficticio de demostración; no corresponde a un productor ni a una oferta real."

# Fechas de vigencia: cubren la demostración (10–11 dic 2026) con margen.
AVAILABLE_FROM = "2026-12-01"

# (clave, producto de catálogo EVA, ver CROP_CATALOG)
CROP_CATALOG = {
    "cafe": "Café", "cacao": "Cacao", "platano": "Plátano", "aguacate": "Aguacate",
    "papa": "Papa", "maiz": "Maíz", "cana": "Caña", "yuca": "Yuca",
}


@dataclass(frozen=True)
class DemoProducer:
    key: str
    name: str


@dataclass(frozen=True)
class DemoFarm:
    key: str
    producer: str
    name: str
    department: str  # nombre; el código se resuelve en geo_units
    municipality: str
    area_ha: float
    offset: tuple[float, float]  # desplazamiento ficticio (lat, lon) respecto al centroide del municipio


@dataclass(frozen=True)
class DemoOffer:
    quantity: float
    unit: str
    price: int  # COP por unidad (ficticio)
    until: str
    harvest: str


@dataclass(frozen=True)
class DemoCrop:
    key: str
    farm: str
    crop: str  # clave de CROP_CATALOG
    area_ha: float
    offer: DemoOffer


PRODUCERS = [
    DemoProducer("p1", "Cafetales La Aurora (demo)"),
    DemoProducer("p2", "Asociación Raíces del Macizo (demo)"),
    DemoProducer("p3", "Finca Agroecológica El Cedral (demo)"),
    DemoProducer("p4", "Cooperativa Valle Verde (demo)"),
    DemoProducer("p5", "Huertas del Alto Magdalena (demo)"),
    DemoProducer("p6", "Productores Andinos del Sur (demo)"),
    DemoProducer("p7", "Plataneros del Eje Cafetero (demo)"),
    DemoProducer("p8", "Agroindustria Panelera San Isidro (demo)"),
]

FARMS = [
    DemoFarm("f1", "p1", "Finca La Aurora", "Cauca", "Popayán", 6.5, (0.012, -0.010)),
    DemoFarm("f2", "p2", "Finca El Mirador", "Cauca", "Piendamó", 4.2, (-0.008, 0.011)),
    DemoFarm("f3", "p2", "Parcela Los Alisos", "Cauca", "Timbío", 3.1, (0.006, 0.009)),
    DemoFarm("f4", "p4", "Hacienda Valle Verde", "Valle del Cauca", "Jamundí", 12.0, (0.010, 0.012)),
    DemoFarm("f5", "p8", "Trapiche San Isidro", "Valle del Cauca", "Palmira", 18.5, (-0.011, 0.007)),
    DemoFarm("f6", "p3", "Finca El Cedral", "Valle del Cauca", "Tuluá", 5.8, (0.009, -0.006)),
    DemoFarm("f7", "p5", "Huerta Alto Magdalena", "Huila", "Pitalito", 7.4, (-0.007, -0.012)),
    DemoFarm("f8", "p5", "Finca La Esperanza", "Huila", "Garzón", 5.0, (0.011, 0.005)),
    DemoFarm("f9", "p6", "Parcela Andina Uno", "Nariño", "Pasto", 2.8, (0.005, -0.009)),
    DemoFarm("f10", "p6", "Parcela Andina Dos", "Nariño", "La Unión", 4.6, (-0.010, 0.008)),
    DemoFarm("f11", "p7", "Platanera El Edén", "Quindío", "Montenegro", 6.0, (0.008, 0.010)),
    DemoFarm("f12", "p1", "Finca Cumbres Verdes", "Quindío", "Armenia", 3.6, (-0.006, -0.007)),
]


def _o(q, unit, price, until, harvest):
    return DemoOffer(q, unit, price, until, harvest)


# 2 cultivos por finca = 24; 1 oferta por cultivo = 24.
CROPS = [
    DemoCrop("c01", "f1", "cafe", 3.0, _o(1200, "kg", 18500, "2027-03-31", "2027-01-15")),
    DemoCrop("c02", "f1", "yuca", 1.2, _o(800, "kg", 1900, "2027-02-28", "2027-01-10")),
    DemoCrop("c03", "f2", "cafe", 2.0, _o(900, "kg", 17800, "2027-03-15", "2027-01-20")),
    DemoCrop("c04", "f2", "platano", 1.5, _o(1500, "kg", 1700, "2027-02-15", "2026-12-20")),
    DemoCrop("c05", "f3", "cana", 1.8, _o(3, "ton", 780000, "2027-04-30", "2027-02-10")),
    DemoCrop("c06", "f3", "maiz", 0.9, _o(600, "kg", 2400, "2027-03-01", "2027-01-30")),
    DemoCrop("c07", "f4", "cana", 8.0, _o(12, "ton", 760000, "2027-05-31", "2027-03-01")),
    DemoCrop("c08", "f4", "aguacate", 2.5, _o(2000, "kg", 5200, "2027-03-31", "2027-01-25")),
    DemoCrop("c09", "f5", "cana", 14.0, _o(20, "ton", 740000, "2027-06-30", "2027-03-15")),
    DemoCrop("c10", "f5", "maiz", 2.0, _o(2500, "kg", 2300, "2027-02-28", "2027-01-12")),
    DemoCrop("c11", "f6", "cacao", 2.2, _o(450, "kg", 14500, "2027-04-15", "2027-02-01")),
    DemoCrop("c12", "f6", "platano", 2.0, _o(2200, "kg", 1650, "2027-02-20", "2026-12-28")),
    DemoCrop("c13", "f7", "cafe", 3.5, _o(1800, "kg", 18200, "2027-03-31", "2027-01-18")),
    DemoCrop("c14", "f7", "cacao", 1.4, _o(300, "kg", 15000, "2027-04-30", "2027-02-05")),
    DemoCrop("c15", "f8", "cafe", 2.5, _o(1000, "kg", 17900, "2027-03-20", "2027-01-22")),
    DemoCrop("c16", "f8", "yuca", 1.0, _o(900, "kg", 2000, "2027-02-25", "2027-01-08")),
    DemoCrop("c17", "f9", "papa", 1.6, _o(3500, "kg", 1500, "2027-02-28", "2027-01-05")),
    DemoCrop("c18", "f9", "maiz", 0.7, _o(500, "kg", 2500, "2027-03-10", "2027-02-02")),
    DemoCrop("c19", "f10", "papa", 2.4, _o(5000, "kg", 1450, "2027-03-05", "2027-01-14")),
    DemoCrop("c20", "f10", "cafe", 1.2, _o(450, "kg", 18800, "2027-03-31", "2027-02-08")),
    DemoCrop("c21", "f11", "platano", 3.5, _o(4000, "kg", 1600, "2027-02-28", "2026-12-22")),
    DemoCrop("c22", "f11", "aguacate", 1.8, _o(1500, "kg", 5400, "2027-03-31", "2027-01-27")),
    DemoCrop("c23", "f12", "cafe", 2.0, _o(950, "kg", 19000, "2027-03-31", "2027-01-16")),
    DemoCrop("c24", "f12", "aguacate", 1.0, _o(700, "kg", 5600, "2027-04-10", "2027-02-12")),
]

# Los productores se muestran públicamente con estos nombres; ninguno es una persona real.


def demo_id(kind: str, key: str) -> str:
    return str(uuid.uuid5(DEMO_NAMESPACE, f"{kind}:{key}"))


def all_ids() -> dict[str, list[str]]:
    return {
        "producers": [demo_id("producer", p.key) for p in PRODUCERS],
        "farms": [demo_id("farm", f.key) for f in FARMS],
        "farm_crops": [demo_id("farm_crop", c.key) for c in CROPS],
        "production_offers": [demo_id("offer", c.key) for c in CROPS],
    }


def producer_row(p: DemoProducer) -> dict:
    return {
        "id": demo_id("producer", p.key),
        "name": f"{MARKER} {p.name}",
        "document_type": DEMO_DOC_TYPE,
        "document_number": f"DEMO-{p.key.upper()}",
        "organization": DEMO_ORG,
        "active": True,
    }


def farm_row(f: DemoFarm, municipality: dict, source_id: str | None) -> dict:
    lat, lon = municipality["lat"] + f.offset[0], municipality["lon"] + f.offset[1]
    return {
        "id": demo_id("farm", f.key),
        "producer_id": demo_id("producer", f.producer),
        "name": f"{MARKER} {f.name}",
        "description": DEMO_NOTE,
        "municipality_id": municipality["id"],
        "municipality_code": municipality["dane_code"],
        "department_code": municipality["department_code"],
        "latitude": round(lat, 6),
        "longitude": round(lon, 6),
        "area_ha": f.area_ha,
        "active": True,
        "source_id": source_id,
    }


def crop_row(c: DemoCrop) -> dict:
    return {
        "id": demo_id("farm_crop", c.key),
        "farm_id": demo_id("farm", c.farm),
        "crop_name": CROP_CATALOG[c.crop],
        "description": DEMO_NOTE,
        "area_hectares": c.area_ha,
    }


def offer_row(c: DemoCrop) -> dict:
    o = c.offer
    return {
        "id": demo_id("offer", c.key),
        "farm_crop_id": demo_id("farm_crop", c.key),
        "available_quantity": o.quantity,
        "unit": o.unit,
        "availability_start": AVAILABLE_FROM,
        "availability_end": o.until,
        "expected_harvest_at": o.harvest,
        "price_per_unit": o.price,
        "description": f"{MARKER} Oferta demostrativa de {CROP_CATALOG[c.crop].lower()}. Cantidad y precio ficticios.",
        "notes": DEMO_NOTE,
        "status": "available",
    }
