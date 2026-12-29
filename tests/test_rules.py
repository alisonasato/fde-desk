import pytest

from app.ai import financial, mask
from app.workflow import route

from .test_case import send


@pytest.mark.parametrize("message", [
    "O webhook não foi entregue, podem reenviar?",
    "O pedido não atualizou. Podem reenviar o webhook?",
    "O webhook não chegou podem reenviar?",
    "O webhook de pagamento retornou 504. Podem reenviar o webhook?",
    "Preciso reenviar o webhook, o prazo está acabando",
])
def test_retry_request(message):
    assert route(message) == "reprocessamento_webhook"


@pytest.mark.parametrize("message", [
    "Não quero que reenviem o webhook",
    "Por favor não façam o reenvio do webhook",
    "Cancele o reenvio do webhook",
    "Sem reenvio do webhook, por favor",
    "Nunca reenvie esse webhook",
])
def test_negated_retry(message):
    assert route(message) == "consulta_documental"


@pytest.mark.parametrize("message", [
    "Qual o prazo de pagamento?", "Posso atrasar o pagamento?",
    "O webhook falhou, quero reembolso", "É possível estender o prazo?",
])
def test_financial(message):
    assert route(message) == "revisao_financeira"


def test_draft_never_promises_deadline():
    question = "O webhook de pagamento falhou"
    assert not financial(question, "Confira o webhook de pagamento.")
    assert financial(question, "Resolveremos no prazo de um dia.")


@pytest.mark.parametrize("text", [
    "pedido 12345678901", "timestamp 1735430400", '"order_id": "12345678901"', "CEP 01310-100",
])
def test_mask_keeps_identifiers(text):
    assert mask(text) == text


@pytest.mark.parametrize("secret", [
    "4111 1111 1111 1111", "378282246310005", "123.456.789-12", "99.888.777/0001-22",
    "pedido 52998224725", "pedido (11) 98888-1234", "11988881234",
])
def test_mask_removes_personal_data(secret):
    assert "[DADO_REMOVIDO]" in mask(secret)


def test_retry_rule_is_not_quoted_to_customer(api):
    row = send(api, text="Como funciona a retentativa de webhook com erro 504?", event=None)
    assert row["citations"][0]["chunk_id"] == "chk_109"
    assert "Só proponha" not in row["suggested_reply"]
