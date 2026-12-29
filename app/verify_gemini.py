"""Teste voluntário com o Gemini real. Pode consumir cota e indexa as fontes vigentes."""
from .ai import Engine, ProviderError
from .rag import draft


def main():
    engine = Engine()
    if engine.provider != "gemini" or not engine.client:
        raise SystemExit("Gemini inativo. Confira AI_PROVIDER e GEMINI_API_KEY no .env.")
    history = [
        ("customer", "Minha integração de pedidos retornou o código ERR_4022."),
        ("reply", "Vou conferir esse código no manual da integração."),
    ]
    try:
        text, refs = draft(engine, "Qual campo eu preciso corrigir?", history)
    except ProviderError as exc:
        raise SystemExit(str(exc)) from None
    finally:
        engine.client.close()
    if "chk_110" not in {r["chunk_id"] for r in refs} or "order_id" not in text.lower():
        raise SystemExit("O teste não confirmou simultaneamente o campo order_id e a fonte chk_110.")
    print("Gemini OK |", engine.model, "|", engine.vector_model, "| chk_110 | order_id")
    print(text)


if __name__ == "__main__":
    main()
