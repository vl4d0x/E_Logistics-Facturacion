import uuid
from datetime import date
from decimal import Decimal

from pydantic import BaseModel, Field


class CargaAdminIn(BaseModel):
    id: uuid.UUID  # lo genera la pantalla: un doble clic no duplica la carga
    fecha: date
    litros: Decimal = Field(gt=0, max_digits=7, decimal_places=3)
    importe: Decimal = Field(gt=0, max_digits=10, decimal_places=2)
