"""Gemini Developer API via HTTPS. A chave nunca vai na URL, no prompt ou no navegador."""
import json
import math
import re

import httpx
from pydantic import ValidationError

from .contracts import Answer


class ProviderError(Exception):
    """Mensagens seguras para a interface e o registro de operações."""


class Gemini:
    vector_model = "gemini-embedding-2"
    endpoint = "https://generativelanguage.googleapis.com/v1beta/models/"

    def __init__(self, key, model, transport=None):
        if not re.fullmatch(r"gemini-[a-zA-Z0-9._-]+", model):
            raise RuntimeError("GEMINI_MODEL inválido.")
        self.model = model
        self.http = httpx.Client(
            headers={"x-goog-api-key": key},
            timeout=httpx.Timeout(35, connect=6),
            transport=transport,
        )

    def close(self):
        self.http.close()

    def post(self, method, body):
        try:
            # Um caminho relativo "modelo:ação" seria interpretado como esquema de URL.
            response = self.http.post(self.endpoint + method, json=body)
            if response.status_code in (401, 403):
                raise ProviderError("O Gemini recusou a credencial ou o acesso ao modelo.")
            if response.status_code == 429:
                raise ProviderError("Limite do Gemini atingido. Confira a cota e tente novamente mais tarde.")
            if response.status_code == 404:
                raise ProviderError("Modelo indisponível. Confira GEMINI_MODEL no .env.")
            if response.status_code == 400:
                raise ProviderError("O Gemini recusou a solicitação. Confira a chave e o modelo.")
            response.raise_for_status()
            data = response.json()
            if not isinstance(data, dict):
                raise ValueError()
            return data
        except httpx.TimeoutException:
            raise ProviderError("O Gemini demorou a responder. Tente novamente.") from None
        except (httpx.HTTPError, ValueError):
            raise ProviderError("Não foi possível consultar o Gemini. Confira a conexão e tente novamente.") from None

    def embed(self, texts, *, query, dimensions):
        requests = []
        for text in texts:
            if query:
                data = f"task: question answering | query: {text}"
            else:
                title, _, content = text.partition("\n")
                data = f"title: {title} | text: {content}" if content else f"title: none | text: {text}"
            requests.append({
                "model": f"models/{self.vector_model}",
                "content": {"parts": [{"text": data}]},
                "outputDimensionality": dimensions,
            })
        if not requests:
            return []
        if len(requests) == 1:
            rows = [self.post(f"{self.vector_model}:embedContent", requests[0]).get("embedding")]
        else:
            rows = self.post(f"{self.vector_model}:batchEmbedContents", {"requests": requests}).get("embeddings")
        if not isinstance(rows, list) or len(rows) != len(requests):
            raise ProviderError("O Gemini retornou um lote de vetores incompleto.")
        result = []
        for row in rows:
            vec = row.get("values") if isinstance(row, dict) else None
            if (not isinstance(vec, list) or len(vec) != dimensions or not any(vec)
                    or any(type(x) not in (float, int) or not math.isfinite(x) for x in vec)):
                raise ProviderError("O Gemini retornou um vetor inválido.")
            result.append(vec)
        return result

    def answer(self, prompt, payload):
        data = self.post(f"{self.model}:generateContent", {
            "systemInstruction": {"parts": [{"text": prompt}]},
            "contents": [{"role": "user", "parts": [{"text": json.dumps(payload, ensure_ascii=False)}]}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "responseJsonSchema": Answer.model_json_schema(),
                "maxOutputTokens": 2048,
            },
        })
        try:
            candidate = data["candidates"][0]
            if candidate.get("finishReason") != "STOP":
                raise ValueError()
            raw = "".join(part.get("text", "") for part in candidate["content"]["parts"]
                          if not part.get("thought"))
            return Answer.model_validate_json(raw, strict=True)
        except (ValidationError, KeyError, IndexError, AttributeError, TypeError, ValueError):
            raise ProviderError("O Gemini não retornou uma resposta completa e verificável.") from None
