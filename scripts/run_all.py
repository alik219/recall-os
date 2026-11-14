"""Start recall-mcp (8101), lending-mcp (8102) and the API (8000) together. Ctrl+C stops all three.

Usage: .venv\\Scripts\\python.exe scripts\\run_all.py
"""
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PY = sys.executable
procs = [
    subprocess.Popen([PY, "servers/recall_mcp.py"], cwd=ROOT),
    subprocess.Popen([PY, "servers/lending_mcp.py"], cwd=ROOT),
    subprocess.Popen([PY, "-m", "uvicorn", "api.main:app", "--port", "8000"], cwd=ROOT),
]
print("recall-mcp :8101  lending-mcp :8102  api :8000  (Ctrl+C to stop)")
try:
    while all(p.poll() is None for p in procs):
        time.sleep(1)
finally:
    for p in procs:
        p.terminate()
