from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db

router = APIRouter(tags=["health"])


@router.get("/healthz")
def liveness():
    """Is the process up? Use for container/K8s liveness probes."""
    return {"status": "ok", "version": get_settings().app_version}


@router.get("/readyz")
def readiness(db: Session = Depends(get_db)):
    """Can we serve traffic? Checks the database. Use for load balancer / readiness checks."""
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        raise HTTPException(status_code=503, detail="database unavailable")
    return {"status": "ready"}
