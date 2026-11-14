"""Envelope encryption with one data key per client, so a client can be crypto-shredded.

Each client gets a random 256-bit data key (DEK). The DEK is stored only wrapped (AES-GCM) by the
MASTER_KEY from .env. Notes and fact values are encrypted with the client's DEK. Deleting the
client's key document makes every copy of their data (including backups) unreadable.
"""
import base64
import json
import os
from datetime import datetime, timezone

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from . import config
from .db import db

_cache: dict[str, bytes] = {}


class Shredded(Exception):
    pass


def _master() -> AESGCM:
    if not config.MASTER_KEY:
        raise RuntimeError("MASTER_KEY is not set in .env (run scripts/make_secrets.py)")
    return AESGCM(base64.b64decode(config.MASTER_KEY))


def _b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def create_client_key(client_id: str) -> None:
    dek = AESGCM.generate_key(bit_length=256)
    nonce = os.urandom(12)
    wrapped = _master().encrypt(nonce, dek, client_id.encode())
    db().client_keys.replace_one(
        {"_id": client_id},
        {"_id": client_id, "wrapped_dek": _b64(wrapped), "nonce": _b64(nonce), "created_at": datetime.now(timezone.utc)},
        upsert=True,
    )
    _cache[client_id] = dek


def _dek(client_id: str) -> bytes:
    if client_id in _cache:
        return _cache[client_id]
    doc = db().client_keys.find_one({"_id": client_id})
    if not doc:
        raise Shredded(client_id)
    dek = _master().decrypt(base64.b64decode(doc["nonce"]), base64.b64decode(doc["wrapped_dek"]), client_id.encode())
    _cache[client_id] = dek
    return dek


def encrypt(client_id: str, value) -> dict:
    nonce = os.urandom(12)
    ct = AESGCM(_dek(client_id)).encrypt(nonce, json.dumps(value).encode(), client_id.encode())
    return {"ct": _b64(ct), "nonce": _b64(nonce)}


def decrypt(client_id: str, enc: dict):
    raw = AESGCM(_dek(client_id)).decrypt(base64.b64decode(enc["nonce"]), base64.b64decode(enc["ct"]), client_id.encode())
    return json.loads(raw)


def try_decrypt(client_id: str, enc: dict | None, default="[shredded]"):
    if not enc:
        return default
    try:
        return decrypt(client_id, enc)
    except Shredded:
        return default


def shred(client_id: str) -> bool:
    _cache.pop(client_id, None)
    return db().client_keys.delete_one({"_id": client_id}).deleted_count == 1
