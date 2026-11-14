"""Call a tool on one of our MCP servers, forwarding the caller's bearer token."""
import json

import httpx2
from mcp import Client
from mcp.client.streamable_http import streamable_http_client


class ToolError(Exception):
    pass


def _unwrap(v):
    if isinstance(v, dict) and len(v) == 1 and next(iter(v)) in ("items", "result"):
        return next(iter(v.values()))
    return v


def _parse(result):
    if getattr(result, "structured_content", None):
        return _unwrap(result.structured_content)
    texts = [c.text for c in result.content if getattr(c, "type", "") == "text"]
    if not texts:
        return None
    joined = texts[0] if len(texts) == 1 else "[" + ",".join(texts) + "]"
    try:
        return _unwrap(json.loads(joined))
    except json.JSONDecodeError:
        return joined


async def call(url: str, token: str, tool: str, args: dict | None = None):
    hc = httpx2.AsyncClient(headers={"Authorization": f"Bearer {token}"}, timeout=120)
    async with Client(streamable_http_client(url, http_client=hc)) as c:
        r = await c.call_tool(tool, args or {})
    if r.is_error:
        msg = " ".join(getattr(c, "text", "") for c in r.content)
        raise ToolError(msg.replace("Error executing tool " + tool + ": ", ""))
    return _parse(r)


async def list_tools(url: str, token: str):
    hc = httpx2.AsyncClient(headers={"Authorization": f"Bearer {token}"}, timeout=60)
    async with Client(streamable_http_client(url, http_client=hc)) as c:
        return (await c.list_tools()).tools
