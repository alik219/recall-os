"""Create .env from .env.example (if missing) and fill JWT_SECRET and MASTER_KEY with fresh random values."""
import base64
import re
import secrets
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
env = ROOT / ".env"
text = env.read_text(encoding="utf-8") if env.exists() else (ROOT / ".env.example").read_text(encoding="utf-8")
for key, val in {"JWT_SECRET": secrets.token_urlsafe(48), "MASTER_KEY": base64.b64encode(secrets.token_bytes(32)).decode()}.items():
    text = re.sub(rf"^{key}=\s*$", f"{key}={val}", text, flags=re.M)
env.write_text(text, encoding="utf-8")
print(f"wrote {env} (JWT_SECRET and MASTER_KEY filled where empty)")
