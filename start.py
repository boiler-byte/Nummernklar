#!/usr/bin/env python3
"""Startet Nummernklar lokal. Keine zusaetzlichen Python-Pakete erforderlich."""
import functools
import http.server
from pathlib import Path
import sys
import threading
import webbrowser


def main():
    if sys.version_info < (3, 8):
        print("Bitte Python 3.8 oder neuer verwenden.")
        return 1
    app = Path(__file__).resolve().parent
    required = ["index.html", "app.js", "engine.js", "vendor/tesseract.min.js",
                "vendor/worker.min.js", "vendor/tesseract-core-lstm.js",
                "vendor/tesseract-core-lstm.wasm", "vendor/eng.traineddata", "manifest.webmanifest", "sw.js", "pwa.js"]
    missing = [name for name in required if not (app / name).is_file()]
    if missing:
        print("Anwendungsdateien fehlen: " + ", ".join(missing))
        print("Bitte die gesamte ZIP-Datei mit allen Unterordnern entpacken.")
        return 1

    class Handler(http.server.SimpleHTTPRequestHandler):
        extensions_map = dict(http.server.SimpleHTTPRequestHandler.extensions_map,
                              **{".wasm": "application/wasm", ".js": "text/javascript", ".webmanifest": "application/manifest+json"})

        def log_message(self, fmt, *args):
            pass

        def end_headers(self):
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

    handler = functools.partial(Handler, directory=str(app))
    try:
        server_instance = http.server.ThreadingHTTPServer(("127.0.0.1", 8765), handler)
    except OSError as error:
        print("Port 8765 konnte nicht geoeffnet werden: " + str(error))
        print("Falls Nummernklar bereits laeuft: http://127.0.0.1:8765/ im Browser oeffnen.")
        return 1
    with server_instance as server:
        server.daemon_threads = True
        url = "http://127.0.0.1:{}/".format(server.server_address[1])
        print("Nummernklar 2.0 laeuft: " + url, flush=True)
        print("Falls sich kein Browser oeffnet, diese Adresse im Browser aufrufen.", flush=True)
        print("Dieses Fenster geoeffnet lassen. Beenden mit Strg+C oder Fenster schliessen.", flush=True)
        print("Bildverarbeitung lokal auf diesem Computer; kein Internet erforderlich.", flush=True)
        if "--no-browser" not in sys.argv:
            timer = threading.Timer(0.5, lambda: webbrowser.open(url))
            timer.daemon = True
            timer.start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nNummernklar beendet.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
