"""End-to-end smoke test against the running API (scripts/run_all.py must be running)."""
import time

import httpx

B = "http://127.0.0.1:8000/api"
for _ in range(30):
    try:
        httpx.get(B + "/config", timeout=2)
        break
    except Exception:
        time.sleep(1)


def login(u):
    t = httpx.post(B + "/login", json={"user": u}).json()["token"]
    return {"Authorization": f"Bearer {t}"}


def get(h, path, **params):
    r = httpx.get(B + path, headers=h, params=params, timeout=120)
    return r.status_code, (r.json() if r.headers.get("content-type", "").startswith("application/json") else r.text)


sam, lee, priya = login("sam"), login("lee"), login("priya")
print("sam clients:", [c["name"] for c in get(sam, "/clients")[1]])
print("lee clients:", [c["name"] for c in get(lee, "/clients")[1]])
print("sam -> Kofi (should be 403):", get(sam, "/clients/c3/facts"))
print("priya -> content (should be 403):", get(priya, "/clients/c1/facts")[0])

for cid, product in [("c1", "plc"), ("c2", "mortgage"), ("c3", "business_card")]:
    h = lee if cid == "c3" else sam
    s, e = get(h, f"/clients/{cid}/explain", product=product, lender="Maple Harbour Bank")
    if s != 200:
        print(cid, s, e)
        continue
    st = {k: v["decision"]["outcome"] for k, v in e["states"].items()}
    print(cid, product, st, "causal:", [(c["attribute"], c["reverted_to"]["value"], "->", (c["fact"] or {}).get("value")) for c in e["causal_facts"]])

s, grid = get(sam, "/clients/c2/prequal")
print("elena grid:", [(g["lender"][:6], g["product"], g["outcome"]) for g in grid])
s, facts = get(sam, "/clients/c3/facts".replace("c3", "c1"), today="2027-08-01")
print("noah stale at 2027-08:", [f["attribute"] for f in facts if f["freshness"] == "stale"])
print("recall:", [(h["date"], h["score"]) for h in get(sam, "/clients/c2/recall", q="leaving the firm")[1]][:3])
s, led = get(priya, "/ledger", limit=5)
print("ledger verify:", led["verify"], "blocked entries:", sum(1 for e in led["entries"] if not e["allowed"]))
