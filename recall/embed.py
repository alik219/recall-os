"""Embeddings: Voyage AI (default), OpenAI, or an offline hash embedding for tests."""
import hashlib
import math
import re

import httpx

from . import config


def _local(text: str) -> list[float]:
    v = [0.0] * config.EMBED_DIMS
    for tok in re.findall(r"[a-z0-9$]+", text.lower()):
        h = int(hashlib.md5(tok.encode()).hexdigest(), 16)
        v[h % config.EMBED_DIMS] += 1.0 if (h >> 8) & 1 else -1.0
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / n for x in v]


def embed(texts: list[str], input_type: str = "document") -> list[list[float]]:
    if not texts:
        return []
    if config.EMBEDDINGS == "local":
        return [_local(t) for t in texts]
    if config.EMBEDDINGS == "voyage":
        out: list[list[float]] = []
        # Atlas-issued model API keys ("al-...") use MongoDB's endpoint; Voyage keys use Voyage's.
        url = ("https://ai.mongodb.com/v1/embeddings" if config.VOYAGE_API_KEY.startswith("al-")
               else "https://api.voyageai.com/v1/embeddings")
        for i in range(0, len(texts), 64):
            r = httpx.post(
                url,
                headers={"Authorization": f"Bearer {config.VOYAGE_API_KEY}"},
                json={"input": texts[i : i + 64], "model": config.VOYAGE_MODEL, "input_type": input_type},
                timeout=60,
            )
            r.raise_for_status()
            out += [d["embedding"] for d in sorted(r.json()["data"], key=lambda d: d["index"])]
        return out
    from openai import OpenAI

    r = OpenAI(api_key=config.OPENAI_API_KEY).embeddings.create(model="text-embedding-3-small", input=texts)
    return [d.embedding for d in r.data]


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(x * x for x in b)) or 1.0
    return dot / (na * nb)
