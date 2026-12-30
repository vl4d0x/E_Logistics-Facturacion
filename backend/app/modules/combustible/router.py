"""Captura de gasolina por el admin, sobre servicios ya hechos. Solo admin.

Usa la misma tabla que el cierre del operador (`carga_combustible`). Vale para cualquier servicio
no cancelado, esté o no facturado: la gasolina no es un dato fiscal y no toca el CFDI.
"""
import uuid

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlmodel import Session

from app.core.db import get_session
from app.core.deps import require_role
from app.modules.auth.models import RolUsuario, Usuario
from app.modules.combustible import analisis, service
from app.modules.combustible.schemas import CargaAdminEdit, CargaAdminIn

router = APIRouter(dependencies=[Depends(require_role(RolUsuario.admin))])


@router.get("/combustible")
def listar(session: Session = Depends(get_session)) -> dict:
    return {"items": service.listar(session)}


@router.get("/combustible/analisis")
def ver_analisis(
    periodo: str = Query(default="12", pattern=r"^(0|[1-9]\d?|\d{4}-(0[1-9]|1[0-2]))$"),
    unidad_id: uuid.UUID | None = None,
    cliente_id: uuid.UUID | None = None,
    session: Session = Depends(get_session),
) -> dict:
    return analisis.analisis(session, periodo, unidad_id, cliente_id)


@router.put("/combustible/cargas/{carga_id}")
def editar(carga_id: uuid.UUID, body: CargaAdminEdit, session: Session = Depends(get_session)) -> dict:
    return service.editar(session, carga_id, body)


@router.post("/servicios/{servicio_id}/cargas", status_code=201)
def agregar(
    servicio_id: str,
    body: CargaAdminIn,
    session: Session = Depends(get_session),
    user: Usuario = Depends(require_role(RolUsuario.admin)),
) -> dict:
    return service.agregar(session, servicio_id, body, user)


@router.get("/export/combustible.xlsx")
def exportar(session: Session = Depends(get_session)) -> Response:
    return Response(
        service.xlsx(session),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="gasolina.xlsx"'},
    )
