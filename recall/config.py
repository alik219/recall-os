import os
from datetime import date
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")


def env(name: str, default: str = "") -> str:
    return os.getenv(name, default) or default


MONGODB_URI = env("MONGODB_URI")
MONGODB_DB = env("MONGODB_DB", "recall_os")
GEMINI_API_KEY = env("GEMINI_API_KEY")
if GEMINI_API_KEY:  # Gemini through its OpenAI-compatible endpoint
    OPENAI_API_KEY = GEMINI_API_KEY
    OPENAI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"
    OPENAI_MODEL = env("GEMINI_MODEL", "gemini-2.5-flash")
else:
    OPENAI_API_KEY = env("OPENAI_API_KEY")
    OPENAI_BASE_URL = env("OPENAI_BASE_URL") or None
    OPENAI_MODEL = env("OPENAI_MODEL", "gpt-4.1-mini")
EMBEDDINGS = env("EMBEDDINGS", "voyage")
VOYAGE_API_KEY = env("VOYAGE_API_KEY")
VOYAGE_MODEL = env("VOYAGE_MODEL", "voyage-3.5")
ELEVENLABS_API_KEY = env("ELEVENLABS_API_KEY")
ELEVENLABS_VOICE_ID = env("ELEVENLABS_VOICE_ID", "21m00Tcm4TlvDq8ikWAM")
JWT_SECRET = env("JWT_SECRET", "dev-only-secret-change-me")
MASTER_KEY = env("MASTER_KEY")
DEMO_TODAY = date.fromisoformat(env("DEMO_TODAY", "2026-11-14"))
RECALL_MCP_URL = env("RECALL_MCP_URL", "http://127.0.0.1:8101/mcp")
LENDING_MCP_URL = env("LENDING_MCP_URL", "http://127.0.0.1:8102/mcp")

EMBED_DIMS = {"voyage": 1024, "openai": 1536, "local": 256}[EMBEDDINGS]
