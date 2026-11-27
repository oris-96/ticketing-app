"""Load demo users and tickets so the app isn't empty.

Run from the backend folder:  python -m app.seed
All demo users share the password: password123
"""
from sqlalchemy import select

from .database import Base, SessionLocal, engine
from .models import Comment, Ticket, TicketPriority as P, TicketStatus as S, User
from .security import hash_password

USERS = [
    ("ana@example.com", "Ana Diaz"),
    ("ben@example.com", "Ben Okafor"),
    ("chen@example.com", "Chen Wei"),
]

TICKETS = [
    ("VPN disconnects every hour", "Since Monday the VPN drops roughly every 60 minutes and I have to reconnect.", P.high, S.open, 0, 1),
    ("Checkout page returns 502 for some users", "Intermittent 502s on /checkout, mostly in the afternoon. Load related?", P.urgent, S.in_progress, 1, 2),
    ("Request access to the analytics dashboard", "Need read-only access for the Q4 review.", P.low, S.open, 2, None),
    ("Laptop fan is very loud", "Started after the last OS update.", P.medium, S.resolved, 0, 1),
    ("Password reset email never arrives", "Tried three times, nothing in spam either.", P.high, S.open, 2, 0),
    ("Printer on floor 3 shows offline", "", P.low, S.closed, 1, None),
]


def run() -> None:
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        if db.scalar(select(User).limit(1)):
            print("Database already has data; skipping seed.")
            return
        users = [User(email=e, full_name=n, password_hash=hash_password("password123")) for e, n in USERS]
        db.add_all(users)
        db.flush()
        for title, desc, prio, status, creator, assignee in TICKETS:
            t = Ticket(
                title=title, description=desc, priority=prio, status=status,
                created_by_id=users[creator].id,
                assignee_id=users[assignee].id if assignee is not None else None,
            )
            db.add(t)
            db.flush()
            if status == S.in_progress:
                db.add(Comment(ticket_id=t.id, author_id=users[assignee].id, body="Seeing it in the ALB logs too. Investigating."))
        db.commit()
        print(f"Seeded {len(USERS)} users and {len(TICKETS)} tickets. Sign in as ana@example.com / password123")


if __name__ == "__main__":
    run()
