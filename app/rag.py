"""Busca exata sobre corpus pequeno. Vetores persistidos e BM25 calculado por consulta."""
import json
import math
import re
from collections import Counter

from .ai import ABSTAIN, MONEY, mask, normalize, tokens
from .db import TENANT, db


def index(engine):
    """Atualiza só revisões vigentes que ainda não têm o vetor do provedor atual."""
    engine.require_key()
    with db() as con:
        pending = con.execute(
            """SELECT c.* FROM eligible c LEFT JOIN embeddings e
               ON e.tenant=c.tenant AND e.chunk_id=c.chunk_id AND e.revision=c.revision
               AND e.model=%s WHERE c.tenant=%s AND e.chunk_id IS NULL ORDER BY c.chunk_id""",
            (engine.vector_model, TENANT),
        ).fetchall()
    indexed = 0
    for start in range(0, len(pending), 16):
        batch = pending[start:start + 16]
        vectors = engine.embed([f"{x['doc']} {x['section']}\n{x['content']}" for x in batch])
        with db() as con:
            for row, vec in zip(batch, vectors, strict=True):
                indexed += con.execute(
                    """INSERT INTO embeddings (tenant,chunk_id,revision,model,embedding)
                       SELECT tenant,chunk_id,revision,%s,%s::vector FROM eligible
                       WHERE tenant=%s AND chunk_id=%s AND revision=%s
                       ON CONFLICT (tenant,chunk_id,model) DO UPDATE
                       SET revision=EXCLUDED.revision, embedding=EXCLUDED.embedding
                       WHERE embeddings.revision < EXCLUDED.revision""",
                    (engine.vector_model, json.dumps(vec), TENANT, row["chunk_id"], row["revision"]),
                ).rowcount
    return indexed


def rank(rows, question, online, *, latest=None):
    if not rows:
        return []
    query = set(tokens(question))
    corpus = [Counter(tokens(f"{r['doc']} {r['section']} {r['content']}")) for r in rows]
    n = len(corpus)
    mean_len = sum(c.total() for c in corpus) / n or 1
    freq = {t: sum(t in c for c in corpus) for t in query}
    ranked = []
    codes = set(re.findall(r"\berr_\d+\b", (latest or question).lower()))
    for row, doc in zip(rows, corpus, strict=True):
        if codes and not codes.issubset(doc.keys()):
            continue
        bm25 = 0.0
        for term in query.intersection(doc):
            idf = math.log(1 + (n - freq[term] + 0.5) / (freq[term] + 0.5))
            bm25 += idf * doc[term] * 2.2 / (doc[term] + 1.2 * (0.25 + 0.75 * doc.total() / mean_len))
        cos = max(0.0, row["cosine"] or 0.0)
        if bm25 < 0.30 and (not online or cos < 0.39):
            continue
        row["score"] = round(0.60 * cos + 0.40 * bm25 / (1 + bm25), 4)
        row["bm25"] = round(bm25, 4)
        row["cosine"] = round(cos, 4)
        ranked.append(row)
    return sorted(ranked, key=lambda r: (-r["score"], r["chunk_id"]))[:3]


def retrieval_query(message, history):
    """Prioriza o assunto atual. Códigos históricos não viram filtros obrigatórios."""
    if not history or re.search(r"\b(?:err_\d+|[45]\d\d|webhooks?|idempot\w*)\b", message, re.I):
        return message
    previous = [mask(body)[-350:] for kind, body in history[-4:] if kind in {"customer", "reply"}]
    return message + "\nContexto recente: " + "\n".join(previous)[-950:]


def retrieve(engine, message, history=()):
    index(engine)
    query = retrieval_query(mask(message), history)
    vector = engine.embed([query], query=True)[0]
    with db() as con:
        rows = con.execute(
            """SELECT c.chunk_id,c.doc,c.section,c.content,c.revision,
                      1-(e.embedding <=> %s::vector) AS cosine
               FROM eligible c JOIN embeddings e USING (tenant,chunk_id,revision)
               WHERE c.tenant=%s AND e.model=%s""",
            (json.dumps(vector), TENANT, engine.vector_model),
        ).fetchall()
    # Um ERR_* explícito na pergunta prevalece sobre assuntos de turnos anteriores.
    return rank(rows, query, engine.online, latest=message)


def draft(engine, message, history=()):
    if MONEY.search(normalize(message)):
        return ABSTAIN, []
    candidates = retrieve(engine, message, history)
    if not candidates and engine.provider != "gemini":
        return ABSTAIN, []
    result = engine.answer(message, candidates, history)
    by_id = {r["chunk_id"]: r for r in candidates}
    text = mask(result.draft_response.strip())
    if (not result.supported or not result.chunk_ids or not text or len(text) > 2300
            or not set(result.chunk_ids).issubset(by_id) or MONEY.search(normalize(text))):
        return ABSTAIN, []
    return text, [by_id[key] for key in dict.fromkeys(result.chunk_ids)]
