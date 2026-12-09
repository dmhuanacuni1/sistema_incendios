import pytest
from app import create_app

@pytest.fixture
def client():
    app = create_app({"TESTING": True})
    with app.test_client() as client:
        yield client

def test_historial_alertas_sin_token(client):
    """Prueba Unitaria: El historial de alertas debe rechazar peticiones sin token."""
    response = client.get('/api/alertas/historial')
    # Esperamos un 401 porque falta el token de autenticación
    assert response.status_code == 401

def test_mis_alertas_sin_token(client):
    """Prueba Unitaria: Mis alertas debe rechazar peticiones sin token."""
    response = client.get('/api/alertas/mis-alertas')
    assert response.status_code == 401