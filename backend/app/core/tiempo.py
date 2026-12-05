"""Hora de México (`01-architecture §9`: UTC en la DB, hora local en lo fiscal y en la UI)."""
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

MX = ZoneInfo("America/Mexico_City")


def ahora_mx() -> datetime:
    """Ahora en México, sin zona (como se comparan las fechas/horas capturadas por el admin)."""
    return datetime.now(MX).replace(tzinfo=None)


def hoy_mx() -> date:
    return datetime.now(MX).date()


def a_hora_mx(momento: datetime) -> datetime:
    """Un instante guardado en UTC (con o sin tzinfo: SQLite lo devuelve sin) → hora local de México sin zona."""
    if momento.tzinfo is None:
        momento = momento.replace(tzinfo=UTC)
    return momento.astimezone(MX).replace(tzinfo=None)


def mx_a_utc(momento_mx: datetime) -> datetime:
    """Hora de México sin zona → instante UTC (para guardar en la DB)."""
    return momento_mx.replace(tzinfo=MX).astimezone(UTC)


def horarios_del_dia(fecha: date, destinos: int) -> list[datetime]:
    """Hora (México) de salida del origen y de llegada a cada destino de un servicio que ya se hizo
    pero no trae horas: salida 9:00 y una hora por destino; si es de hoy, termina antes de ahora."""
    paso = timedelta(hours=1)
    base = datetime.combine(fecha, time(9, 0))
    if fecha >= hoy_mx():
        paso = timedelta(minutes=15)
        base = max(datetime.combine(fecha, time(0, 5)), ahora_mx() - paso * (destinos + 1))
    return [base + paso * i for i in range(destinos + 1)]
