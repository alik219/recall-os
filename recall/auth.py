"""Demo identities and signed JWTs. Identity always comes from the token, never from tool arguments."""
import time

import jwt
from mcp.server.auth.provider import AccessToken

from . import config

USERS = {
    "sam": {"name": "Sam Okafor", "role": "advisor"},
    "lee": {"name": "Lee Park", "role": "advisor"},
    "priya": {"name": "Priya Nair", "role": "compliance"},
}

ISSUER = "recall-os-demo"


def issue_token(user_id: str, ttl: int = 8 * 3600) -> str:
    u = USERS[user_id]
    now = int(time.time())
    return jwt.encode(
        {"sub": user_id, "role": u["role"], "name": u["name"], "iss": ISSUER, "iat": now, "exp": now + ttl},
        config.JWT_SECRET,
        algorithm="HS256",
    )


def decode(token: str) -> dict:
    return jwt.decode(token, config.JWT_SECRET, algorithms=["HS256"], issuer=ISSUER)


class JWTVerifier:
    """MCP TokenVerifier: turns a bearer JWT into an AccessToken carrying the user's role."""

    async def verify_token(self, token: str) -> AccessToken | None:
        try:
            c = decode(token)
        except jwt.PyJWTError:
            return None
        return AccessToken(
            token=token, client_id=c["sub"], subject=c["sub"], scopes=[c["role"]], expires_at=c["exp"], claims=c
        )
