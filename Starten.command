#!/bin/sh
cd -- "$(dirname -- "$0")" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
    printf '%s\n' 'Python 3.8 oder neuer wird zum lokalen Start benoetigt.'
    printf '%s\n' 'Danach diese Datei erneut starten.'
    printf '%s' 'Mit Eingabetaste schliessen: '
    read -r answer
    exit 1
fi
exec python3 start.py
