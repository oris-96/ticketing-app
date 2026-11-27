import logging

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from ..database import get_db
from ..models import Comment, Ticket, TicketPriority, TicketStatus, User, utcnow
from ..schemas import CommentCreate, CommentOut, TicketCreate, TicketDetail, TicketOut, TicketStats, TicketUpdate
from ..security import get_current_user

log = logging.getLogger("tickets")
router = APIRouter(prefix="/api/tickets", tags=["tickets"])


def _get_ticket(db: Session, ticket_id: int) -> Ticket:
    ticket = db.scalar(
        select(Ticket).where(Ticket.id == ticket_id).options(selectinload(Ticket.comments))
    )
    if ticket is None:
        raise HTTPException(status_code=404, detail="Ticket not found")
    return ticket


def _check_assignee(db: Session, assignee_id: int | None) -> None:
    if assignee_id is not None and db.get(User, assignee_id) is None:
        raise HTTPException(status_code=422, detail="Assignee does not exist")


@router.get("", response_model=list[TicketOut])
def list_tickets(
    status_: TicketStatus | None = Query(default=None, alias="status"),
    priority: TicketPriority | None = None,
    assignee_id: int | None = None,
    mine: bool = False,
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    stmt = select(Ticket)
    if status_:
        stmt = stmt.where(Ticket.status == status_)
    if priority:
        stmt = stmt.where(Ticket.priority == priority)
    if assignee_id is not None:
        stmt = stmt.where(Ticket.assignee_id == assignee_id)
    if mine:
        stmt = stmt.where(Ticket.assignee_id == user.id)
    if q:
        like = f"%{q}%"
        stmt = stmt.where(or_(Ticket.title.ilike(like), Ticket.description.ilike(like)))
    stmt = stmt.order_by(Ticket.updated_at.desc(), Ticket.id.desc()).limit(limit).offset(offset)
    return db.scalars(stmt).unique().all()


@router.get("/stats", response_model=TicketStats)
def ticket_stats(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    rows = db.execute(select(Ticket.status, func.count()).group_by(Ticket.status)).all()
    counts = {s.value: 0 for s in TicketStatus}
    for st, n in rows:
        counts[st.value] = n
    return TicketStats(**counts)


@router.post("", response_model=TicketDetail, status_code=status.HTTP_201_CREATED)
def create_ticket(data: TicketCreate, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _check_assignee(db, data.assignee_id)
    ticket = Ticket(
        title=data.title.strip(),
        description=data.description,
        priority=data.priority,
        assignee_id=data.assignee_id,
        created_by_id=user.id,
    )
    db.add(ticket)
    db.commit()
    log.info("ticket created id=%s by user=%s", ticket.id, user.id)
    return _get_ticket(db, ticket.id)


@router.get("/{ticket_id}", response_model=TicketDetail)
def get_ticket(ticket_id: int, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return _get_ticket(db, ticket_id)


@router.patch("/{ticket_id}", response_model=TicketDetail)
def update_ticket(
    ticket_id: int, data: TicketUpdate, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    ticket = _get_ticket(db, ticket_id)
    changes = data.model_dump(exclude_unset=True)
    if "assignee_id" in changes:
        _check_assignee(db, changes["assignee_id"])
    for field, value in changes.items():
        setattr(ticket, field, value)
    db.commit()
    log.info("ticket updated id=%s by user=%s fields=%s", ticket.id, user.id, sorted(changes))
    db.expire_all()
    return _get_ticket(db, ticket_id)


@router.delete("/{ticket_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_ticket(ticket_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    ticket = _get_ticket(db, ticket_id)
    if ticket.created_by_id != user.id:
        raise HTTPException(status_code=403, detail="Only the person who opened a ticket can delete it")
    db.delete(ticket)
    db.commit()
    log.info("ticket deleted id=%s by user=%s", ticket_id, user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{ticket_id}/comments", response_model=CommentOut, status_code=status.HTTP_201_CREATED)
def add_comment(
    ticket_id: int, data: CommentCreate, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    ticket = _get_ticket(db, ticket_id)
    comment = Comment(ticket_id=ticket.id, author_id=user.id, body=data.body.strip())
    db.add(comment)
    ticket.updated_at = utcnow()  # so commented tickets rise to the top of the list
    db.commit()
    db.refresh(comment)
    return comment
