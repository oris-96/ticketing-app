# Ticket desk

A small ticketing app (users, tickets, statuses, priorities, assignees, comments) built to be
carried through a cloud engineering learning path: static hosting, EC2, containers, serverless,
Kubernetes, security tooling, and later an AI feature.

```
frontend/   Static HTML/CSS/JS, no build step  -> S3 + CloudFront, nginx, a container...
backend/    FastAPI REST API + SQLAlchemy        -> EC2, ECS, Lambda, EKS...
database    SQLite locally, Postgres optional    -> RDS / Aurora (or DynamoDB if you redesign)
```

## Run it locally

You need Python 3.11+.

```bash
# 1. Backend
cd backend
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
python -m app.seed                 # optional demo data
uvicorn app.main:app --reload --port 8000

# 2. Frontend (new terminal)
cd frontend
python -m http.server 5500
```

Open http://localhost:5500 and sign in with `ana@example.com` / `password123` (if you seeded),
or create an account. Interactive API docs are at http://localhost:8000/docs.

### Using Postgres instead of SQLite

```bash
docker compose up -d db
export DATABASE_URL=postgresql+psycopg://tickets:tickets@localhost:5432/tickets
cd backend && python -m app.seed && uvicorn app.main:app --reload --port 8000
```

Switching databases is just an environment variable. That's deliberate: in Project 2 you'll
point the same code at RDS by changing `DATABASE_URL`.

### Tests

```bash
cd backend && pytest -q
```

These are what your CI pipeline should run on every push.

## Configuration

Everything is set with environment variables (see `backend/.env.example`).

| Variable | Default | Notes |
|---|---|---|
| `APP_ENV` | `development` | `production` hides `/docs` and refuses to start with the dev JWT secret |
| `DATABASE_URL` | `sqlite:///./tickets.db` | Any SQLAlchemy URL |
| `JWT_SECRET` | dev value | Put the real one in Secrets Manager / SSM, never in code |
| `JWT_EXPIRE_MINUTES` | `60` | |
| `CORS_ORIGINS` | `http://localhost:5500,...` | Must include wherever the frontend is served from |
| `LOG_LEVEL` | `INFO` | |

The frontend's only setting is `API_BASE_URL` in `frontend/config.js`. Your pipeline should
write this file per environment at deploy time.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/healthz` | Liveness: is the process up (no DB check) |
| GET | `/readyz` | Readiness: can it reach the database (use for ALB / K8s readiness) |
| POST | `/api/auth/register`, `/api/auth/login` | Returns a JWT |
| GET | `/api/auth/me`, `/api/users` | Current user, user list for assignment |
| GET/POST | `/api/tickets` | List (filters: `status`, `priority`, `assignee_id`, `mine`, `q`) / create |
| GET | `/api/tickets/stats` | Counts by status |
| GET/PATCH/DELETE | `/api/tickets/{id}` | Detail / update / delete (creator only) |
| POST | `/api/tickets/{id}/comments` | Add a comment |

Every response carries an `x-request-id` header, and each request is logged with method, path,
status, and duration, which gives you something real to ship to CloudWatch and alert on.

## How it maps to the learning projects

1. **Static frontend**: upload `frontend/` to a private S3 bucket behind CloudFront. Set
   `API_BASE_URL` once the backend exists. Terraform it, deploy with GitHub Actions via OIDC.
2. **EC2 3-tier**: run the backend on an Auto Scaling group behind an ALB (health check
   `/readyz`), Postgres on RDS in private subnets, `JWT_SECRET` and DB credentials from
   Secrets Manager. You'll also need to decide how the frontend reaches the API (same domain
   via CloudFront path routing avoids CORS entirely; worth thinking about why).
3. **Containers**: write the Dockerfiles yourself (there are none on purpose). Multi-stage,
   non-root, pinned base image. Then ECS Fargate, scanning, signing.
4. **Serverless**: the routers are small enough to run on Lambda (look at Mangum as an adapter),
   or redesign the data model for DynamoDB and compare.
5. **EKS**: liveness probe on `/healthz`, readiness on `/readyz`, config via ConfigMaps and
   secrets via an external secrets operator.
6. **AI layer**: add semantic search or "summarize this ticket thread" and threat-model it.
   Ticket text is user-controlled, so it's a natural place to study indirect prompt injection.

## Known gaps (your security backlog)

These are intentional starting points, not oversights. Fixing them is part of the work.

- The JWT is stored in `localStorage`, readable by any script on the page. Compare with
  httpOnly cookies and think through the CSRF tradeoff.
- No rate limiting on login, so brute force is possible. Consider WAF rate rules or app-level limits.
- Any signed-in user can view and edit any ticket. There are no roles (agent vs requester).
- Tables are created on startup. Introduce Alembic migrations and run them as a pipeline step.
- No security headers (CSP, HSTS, X-Content-Type-Options). CloudFront response headers
  policies are one place to add them.
- The frontend loads a font from Google Fonts. A strict CSP will make you decide whether to
  allow it or self-host it.
- No audit trail of who changed what on a ticket.
- Logs are plain text. Switching to JSON makes CloudWatch Logs Insights queries much easier.
