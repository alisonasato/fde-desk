"""Verificação voluntária que usa a API real somente com credencial configurada."""
from .ai import Engine, ProviderError
from .rag import draft


def main():
    engine = Engine()
    if engine.provider != "openai" or not engine.client:
        raise SystemExit("OpenAI inativa. Configure o .env e recrie a API com docker compose up -d api.")
    try:
        text, refs = draft(engine, "O que significa ERR_4022 no manual de integração?")
    except ProviderError as exc:
        raise SystemExit(str(exc)) from None
    finally:
        engine.client.close()
    if "chk_110" not in {ref["chunk_id"] for ref in refs}:
        raise SystemExit("Não foi possível confirmar a fonte chk_110. Revise a base e o modelo.")
    print("OpenAI OK |", engine.vector_model, "|", engine.model, "| fonte chk_110")
    print(text)


if __name__ == "__main__":
    main()
