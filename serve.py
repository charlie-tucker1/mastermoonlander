#!/usr/bin/env python3
"""Serve the trainer on http://localhost:8765 (needed for the keyboard link; fine for everything).

    python3 serve.py          then open http://localhost:8765/trainer.html

Progress is stored per address, so always use the same one (this, or the file opened directly).
"""
import functools
import http.server
from pathlib import Path

PORT = 8765
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(Path(__file__).resolve().parent / "dist"))
with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler) as httpd:
    print(f"Moonlander trainer: http://localhost:{PORT}/trainer.html   (Ctrl+C stops it)")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
