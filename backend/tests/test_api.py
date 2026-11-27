from .conftest import register


def test_health(client):
    assert client.get("/healthz").json()["status"] == "ok"
    assert client.get("/readyz").json()["status"] == "ready"


def test_auth_flow(client):
    headers, user = register(client)
    assert client.get("/api/auth/me", headers=headers).json()["email"] == user["email"]

    assert client.post("/api/auth/login", json={"email": user["email"], "password": "wrong-password"}).status_code == 401
    ok = client.post("/api/auth/login", json={"email": "ANA@example.com", "password": "correct-horse"})
    assert ok.status_code == 200

    assert client.post(
        "/api/auth/register", json={"email": user["email"], "full_name": "Dup", "password": "another-pass"}
    ).status_code == 409


def test_requires_auth(client):
    assert client.get("/api/tickets").status_code == 401
    assert client.get("/api/tickets", headers={"Authorization": "Bearer nonsense"}).status_code == 401


def test_ticket_lifecycle(client):
    headers, ana = register(client)
    other_headers, ben = register(client, email="ben@example.com", name="Ben Okafor")

    r = client.post(
        "/api/tickets",
        json={"title": "VPN drops every hour", "description": "Since Monday.", "priority": "high", "assignee_id": ben["id"]},
        headers=headers,
    )
    assert r.status_code == 201
    ticket = r.json()
    assert ticket["status"] == "open" and ticket["assignee"]["id"] == ben["id"]

    # filter + search
    assert len(client.get("/api/tickets?priority=high", headers=headers).json()) == 1
    assert len(client.get("/api/tickets?q=vpn", headers=headers).json()) == 1
    assert len(client.get("/api/tickets?mine=true", headers=other_headers).json()) == 1
    assert len(client.get("/api/tickets?status=closed", headers=headers).json()) == 0

    # update + comment
    r = client.patch(f"/api/tickets/{ticket['id']}", json={"status": "in_progress"}, headers=other_headers)
    assert r.json()["status"] == "in_progress"
    r = client.post(f"/api/tickets/{ticket['id']}/comments", json={"body": "Looking into it."}, headers=other_headers)
    assert r.status_code == 201
    detail = client.get(f"/api/tickets/{ticket['id']}", headers=headers).json()
    assert detail["comments"][0]["author"]["full_name"] == "Ben Okafor"

    stats = client.get("/api/tickets/stats", headers=headers).json()
    assert stats == {"open": 0, "in_progress": 1, "resolved": 0, "closed": 0}

    # only the creator can delete
    assert client.delete(f"/api/tickets/{ticket['id']}", headers=other_headers).status_code == 403
    assert client.delete(f"/api/tickets/{ticket['id']}", headers=headers).status_code == 204
    assert client.get(f"/api/tickets/{ticket['id']}", headers=headers).status_code == 404


def test_validation(client):
    headers, _ = register(client)
    assert client.post("/api/tickets", json={"title": "x"}, headers=headers).status_code == 422
    assert client.post("/api/tickets", json={"title": "Valid title", "assignee_id": 999}, headers=headers).status_code == 422
    assert client.post("/api/tickets", json={"title": "Valid title", "priority": "whenever"}, headers=headers).status_code == 422
