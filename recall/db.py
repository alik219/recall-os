"""MongoDB connection, collection schemas ($jsonSchema validators) and indexes."""
from functools import lru_cache

from pymongo import ASCENDING, MongoClient
from pymongo.errors import CollectionInvalid, OperationFailure
from pymongo.operations import SearchIndexModel

from . import config


@lru_cache
def client() -> MongoClient:
    if not config.MONGODB_URI:
        raise RuntimeError("MONGODB_URI is not set in .env")
    return MongoClient(config.MONGODB_URI, appname="recall-os", tz_aware=False)


def db():
    return client()[config.MONGODB_DB]


DATE = {"bsonType": "date"}
STR = {"bsonType": "string"}
ENC = {"bsonType": "object", "required": ["ct", "nonce"], "properties": {"ct": STR, "nonce": STR}}

SCHEMAS = {
    "users": {
        "required": ["_id", "name", "role"],
        "properties": {"role": {"enum": ["advisor", "compliance"]}, "name": STR},
    },
    "clients": {
        "required": ["_id", "name", "segment", "advisor_id"],
        "properties": {"segment": {"enum": ["retail", "retail_hnw", "business"]}, "advisor_id": STR},
    },
    "notes": {
        "required": ["client_id", "meeting_date", "title", "status", "source"],
        "properties": {
            "client_id": STR,
            "meeting_date": DATE,
            "enc": ENC,
            "status": {"enum": ["active", "forgotten", "shredded"]},
            "source": {"enum": ["seed", "writeback"]},
        },
    },
    "facts": {
        "required": ["client_id", "attribute", "category", "valid_from", "recorded_at", "status"],
        "properties": {
            "client_id": STR,
            "attribute": STR,
            "category": {"enum": ["employment", "income", "debt", "credit", "assets", "business", "preference", "goal"]},
            "valid_from": DATE,
            "recorded_at": DATE,
            "status": {"enum": ["active", "superseded", "pending", "rejected", "forgotten", "shredded"]},
            "enc": ENC,
        },
    },
    "access_ledger": {
        "required": ["seq", "ts", "actor", "action", "allowed", "prev_hash", "hash"],
        "properties": {"seq": {"bsonType": ["int", "long"]}, "allowed": {"bsonType": "bool"}, "hash": STR, "prev_hash": STR},
    },
    "lender_rules": {
        "required": ["rule_id", "version", "lender", "product", "checks", "active"],
        "properties": {"version": {"bsonType": ["int", "long"]}, "active": {"bsonType": "bool"}},
    },
    "client_keys": {"required": ["_id", "wrapped_dek", "nonce"], "properties": {}},
    "counters": {"required": ["_id"], "properties": {}},
}


def ensure_schema(drop: bool = False) -> None:
    d = db()
    if drop:
        for name in list(SCHEMAS):
            d.drop_collection(name)
    existing = set(d.list_collection_names())
    for name, s in SCHEMAS.items():
        validator = {"$jsonSchema": {"bsonType": "object", **s}}
        if name in existing:
            d.command("collMod", name, validator=validator, validationAction="error")
        else:
            try:
                d.create_collection(name, validator=validator, validationAction="error")
            except CollectionInvalid:
                pass

    d.notes.create_index([("client_id", ASCENDING), ("meeting_date", ASCENDING)])
    d.facts.create_index([("client_id", ASCENDING), ("attribute", ASCENDING), ("recorded_at", ASCENDING)])
    d.facts.create_index("source_note_id")
    d.access_ledger.create_index("seq", unique=True)
    d.access_ledger.create_index([("client_id", ASCENDING), ("ts", ASCENDING)])
    d.lender_rules.create_index([("rule_id", ASCENDING), ("version", ASCENDING)], unique=True)
    ensure_vector_index()


def ensure_vector_index() -> None:
    """Atlas Vector Search index on notes.embedding, with client_id + status as pre-filter fields."""
    model = SearchIndexModel(
        name="notes_vec",
        type="vectorSearch",
        definition={
            "fields": [
                {"type": "vector", "path": "embedding", "numDimensions": config.EMBED_DIMS, "similarity": "cosine"},
                {"type": "filter", "path": "client_id"},
                {"type": "filter", "path": "status"},
            ]
        },
    )
    try:
        names = {i["name"] for i in db().notes.list_search_indexes()}
        if "notes_vec" not in names:
            db().notes.create_search_index(model)
    except OperationFailure as e:  # e.g. local mongod without Atlas Search
        print(f"[warn] vector index not created: {e}")
