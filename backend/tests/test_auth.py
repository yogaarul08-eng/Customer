def test_health_check(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "healthy"
    assert body["app"] == "Customer360 AI"
    assert body["database_dialect"] in ("sqlite", "postgresql")


def test_register_login_and_me_flow(client):
    # Register
    reg = client.post(
        "/api/auth/register",
        json={
            "email": "Founder@Acme.io",
            "full_name": "Alex Morgan",
            "company_name": "Acme SaaS",
            "role": "VP Growth",
            "password": "SecurePassword99!",
        },
    )
    assert reg.status_code == 201
    data = reg.json()
    assert data["token_type"] == "bearer"
    assert data["user"]["email"] == "founder@acme.io"
    token = data["access_token"]

    # Duplicate email fails
    dup = client.post(
        "/api/auth/register",
        json={
            "email": "founder@acme.io",
            "full_name": "Alex Duplicate",
            "password": "SecurePassword99!",
        },
    )
    assert dup.status_code == 409

    # Me endpoint succeeds with token
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["full_name"] == "Alex Morgan"

    # Me fails without token
    unauth = client.get("/api/auth/me")
    assert unauth.status_code == 401

    # Login succeeds and wrong password fails
    bad_login = client.post(
        "/api/auth/login",
        json={"email": "founder@acme.io", "password": "WrongPassword"},
    )
    assert bad_login.status_code == 401

    good_login = client.post(
        "/api/auth/login",
        json={"email": "founder@acme.io", "password": "SecurePassword99!"},
    )
    assert good_login.status_code == 200
    assert good_login.json()["user"]["company_name"] == "Acme SaaS"
