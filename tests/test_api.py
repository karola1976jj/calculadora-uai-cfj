from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_evaluate_ok():
    res = client.post("/api/evaluate", json={"expression": "2^10 + sqrt(16)"})
    assert res.status_code == 200
    body = res.json()
    assert body["result"] == 1028
    assert body["display"] == "1028"
    assert body["angle_mode"] == "deg"


def test_evaluate_angle_mode():
    res = client.post("/api/evaluate", json={"expression": "cos(pi)", "angle_mode": "rad"})
    assert res.status_code == 200
    assert res.json()["result"] == -1


def test_evaluate_math_error_returns_400():
    res = client.post("/api/evaluate", json={"expression": "1/0"})
    assert res.status_code == 400
    assert "cero" in res.json()["error"]


def test_evaluate_validation_errors():
    assert client.post("/api/evaluate", json={"expression": ""}).status_code == 422
    assert client.post("/api/evaluate", json={"expression": "1", "angle_mode": "x"}).status_code == 422
    assert client.post("/api/evaluate", json={"expression": "1" * 501}).status_code == 422


def test_functions_endpoint():
    body = client.get("/api/functions").json()
    assert "sin" in body["functions"]
    assert "pi" in body["constants"]


def test_frontend_is_served():
    res = client.get("/")
    assert res.status_code == 200
    assert "Calculadora científica" in res.text
    assert client.get("/static/app.js").status_code == 200
    assert client.get("/static/styles.css").status_code == 200
