# Nummernklar 2.0 – PWA

## Lokal starten

1. Die ZIP-Datei vollständig entpacken.
2. Voraussetzung: Python 3.8 oder neuer und ein aktueller Browser, beispielsweise Edge, Chrome oder Firefox.
3. Windows: `Starten.bat` doppelt anklicken.
   macOS: `Starten.command` öffnen. Falls macOS das Öffnen verhindert, im Terminal in diesem Ordner `python3 start.py` ausführen.
   Linux: Im Terminal in diesem Ordner `python3 start.py` ausführen.
4. Der Browser öffnet sich automatisch. Andernfalls die im Konsolenfenster angezeigte Adresse aufrufen.
5. Das Konsolenfenster während der Nutzung geöffnet lassen. Zum Beenden Strg+C drücken oder das Fenster schließen.

Wichtig: `index.html` nicht direkt per Doppelklick öffnen. Die lokale HTTP-Adresse wird für OCR-Worker und WebAssembly benötigt. Der mitgelieferte Starter richtet das automatisch ein und ist nur von diesem Computer erreichbar.

Keine Python-Zusatzpakete, kein API-Schlüssel, kein ChatGPT-Login und keine Internetverbindung erforderlich. Die OCR-Bibliotheken und das Sprachmodell liegen vollständig bei. Python selbst und der Browser müssen bereits installiert sein.

## Update von einer älteren Version

Den alten Starter und die alten Browser-Tabs schließen. Diese ZIP in einen neuen Ordner entpacken und den neuen Starter verwenden. Nicht nur einzelne Dateien in einen alten Ordner kopieren.

Neu in Version 1.2: Die optionale Einstellung „Zifferngruppen pro Zeile verbinden“ fasst beispielsweise `624 403` zu `624403` zusammen. Sie ist standardmäßig ausgeschaltet und lässt sich auch nach der Erkennung ohne erneuten OCR-Lauf umschalten.

Die Startdiagnose aus Version 1.1 bleibt enthalten: technische OCR-Fehler werden von Bildproblemen unterschieden, ein Direktstart über file:// wird sofort erkannt und die Bilddaten werden als PNG an den OCR-Worker übergeben. Der Starter prüft die erforderlichen Dateien und liefert sie ohne veralteten HTTP-Cache aus.

## Wenn die Erkennung nicht startet

- Die Browser-Adresse muss mit `http://127.0.0.1:` beginnen, wenn du den lokalen Starter nutzt. Bei `file:///...` die Seite schließen und `Starten.bat` beziehungsweise `python3 start.py` verwenden.
- Die ZIP vollständig entpacken; der Ordner `vendor/` mit Sprachmodell und WebAssembly muss erhalten bleiben.
- Bei einem technischen Fehler erscheint ein dauerhafter Fehlerkasten unter dem Bild. Unter „Technische Fehlerdetails“ stehen die tatsächliche Ursache und der Verarbeitungsschritt. Diesen Text kannst du bei einer Fehlermeldung mitgeben. Er enthält weder Bilddaten noch OCR-Ergebnisse.
- Browser-Einstellungen oder Erweiterungen können Web Worker und WebAssembly blockieren. In diesem Fall nennt die Fehlermeldung die betroffene Komponente. Die Anwendung benötigt einen Browser, der diese Funktionen unterstützt.
- Eine erfolgreiche OCR ohne passende Treffer ist ein anderer Fall: Erkennungsformat, Zeichengrenze und Bildausschnitt kontrollieren. Für allgemeine RFID-Texte das Profil RFID oder Alle Kennungen verwenden; IMEI verlangt genau 15 Ziffern.

## Verwenden

- Bild per Drag & Drop, Dateiauswahl, Strg+V (Mac: ⌘+V) oder über die Zwischenablage-Schaltfläche einfügen. Die Erkennung beginnt automatisch.
- PNG, JPEG, WEBP und BMP; bis 20 MB und 45 Megapixel pro Bild.
- Formate: Alle Kennungen, IMEI, RFID und Seriennummern.
- Erlaubte Zeichen: A–Z, a–z, 0–9, Bindestrich und Unterstrich; maximal 20 Zeichen.
- IMEIs haben genau 15 Ziffern. Die Luhn-Prüfziffer wird geprüft; abweichende Ergebnisse bleiben zur Kontrolle sichtbar.
- Bildausschnitt markieren, Bild drehen und Scan-Optimierung nutzen.
- Ergebnisse sind editierbar. Ein Klick in die Kennung markiert die Fundstelle im Bild. Unsichere Treffer werden gekennzeichnet.
- Duplikate können ausgeblendet und einzelne Ergebnisse abgewählt werden.
- Unter dem Schieberegler-Symbol „Erkennungsoptionen“ die Option **„Zifferngruppen pro Zeile verbinden“** aktivieren, wenn Leerzeichen nur die Lesbarkeit verbessern: `624 403` wird zu `624403`, `000 012` zu `000012`. Die Auswertung wird sofort aktualisiert, auch wenn das Bild bereits erkannt wurde.
- Beim Verbinden gilt **eine Kennung pro Bildzeile**. Bei mehreren Nummernspalten zuerst die gewünschte Spalte im Bild markieren. Es werden nur Ziffernfolgen derselben Zeile verbunden, keine Buchstabenfolgen und keine unterschiedlichen Bildzeilen. Die maximale Zeichenlänge wird nach dem Verbinden geprüft; zu lange Kennungen werden verworfen und nicht in Teilnummern zerlegt.
- „Beispiel ausprobieren“ führt eine echte OCR auf einer erzeugten Beispieltabelle aus.
- Ein neues Bild ersetzt die bisherige Ergebnisliste.

## Excel

Kopieren erzeugt eine Kennung pro Zeile. Die Zielspalte in Excel vor dem Einfügen als **Text** formatieren, damit führende Nullen und lange Kennungen erhalten bleiben.

Der Export `Kennungen.xml` ist eine Excel-SpreadsheetML-Datei mit expliziten Textzellen, ohne Formeln oder Makros. Über „Datei > Öffnen“ in Excel öffnen; danach bei Bedarf als `.xlsx` speichern. Die Dateiendung nicht einfach in `.xlsx` umbenennen.

## Datenschutz und Grenzen

Die OCR läuft mit Tesseract.js / WebAssembly lokal im Browser. Bilddaten werden nicht hochgeladen. Die Anwendung speichert keine Bilder oder Ergebnisse dauerhaft und enthält kein Analyse-Tracking. Das OCR-Modell kann vom Browser zwischengespeichert werden. Ein Neuladen verwirft die aktuelle Ergebnisliste.

Die Zwischenablage-Schaltfläche benötigt eine Browserfreigabe. Die lokale Loopback-Adresse gilt in modernen Browsern als vertrauenswürdiger Kontext. Falls der Zugriff gesperrt ist, Strg+V oder die Dateiauswahl verwenden.

RFID bezeichnet die gedruckte Kennung, nicht das Auslesen eines Funkchips. Alphabetische Überschriften können als Kennungen erscheinen. Häufige Spaltenüberschriften werden ignoriert. Beliebige rein alphabetische Kennungen, die selbst einer Überschrift entsprechen (etwa STATUS), können daher fehlen. Zu lange oder unzulässige Tokens werden verworfen und nicht abgeschnitten.

OCR kann Zeichen verwechseln oder auslassen. Unscharfe, schiefe, komprimierte und mehrfach gescannte Vorlagen bleiben schwierig. Eine passende IMEI-Prüfziffer garantiert keine korrekte Ablesung. Wichtige Kennungen am Original prüfen.

## Dateien und Quellcode

- Root: `index.html`, `styles.css`, `engine.js`, `app.js`, `pwa.js`, `sw.js` und `manifest.webmanifest`; OCR-Dateien unter `vendor/`.
- `start.py`, `Starten.bat`, `Starten.command`: lokale Starter, nur Python-Standardbibliothek.
- `tests/engine.test.cjs`: Tests für Extraktion, Prüfziffern und Text-Export. Optional mit Node.js: `node --test tests/engine.test.cjs`.
- `Beispielbilder/`: künstlich erzeugte Testbilder, keine Kundendaten.

Alternativ lässt sich der Inhalt des App-Root-Verzeichnisses auf einem eigenen Webserver bereitstellen. Bei Bereitstellung im Netzwerk HTTPS verwenden, damit Browser den Zwischenablage-Zugriff unterstützen. Der lokale Starter ist ausschließlich für die Nutzung auf dem eigenen Computer gedacht.

Tesseract.js 7, Tesseract.js-core und das englische OCR-Sprachmodell stehen unter Apache 2.0. Lizenzhinweise liegen unter `vendor/`.


## PWA installieren und offline nutzen

Alle App-Dateien liegen direkt im Root, ohne dist-Unterordner. Zum lokalen Start wird weiterhin Python 3.8 oder neuer benötigt. Der Starter öffnet jetzt immer http://127.0.0.1:8765/ . Den Port und die Adresse nach einer Installation beibehalten, da Browser die PWA an diesen Ursprung binden. Falls der Port belegt ist, nennt der Starter den Fehler und wählt keinen anderen Port.

1. ZIP vollständig entpacken und Starten.bat oder python3 start.py ausführen.
2. Warten, bis oben „Offline bereit · OCR-Dateien gespeichert“ angezeigt wird. Dabei werden Oberfläche, OCR-Worker, WebAssembly und Sprachmodell (zusammen ungefähr 7 MB) im Browser gespeichert.
3. Sobald der Browser es anbietet, „App installieren“ oder die Installationsfunktion im Browsermenü wählen. Auf iPhone/iPad die Teilen-Funktion und „Zum Home-Bildschirm“ verwenden. Die Anzeige des Installationsangebots hängt vom Browser ab.
4. Nach erfolgreicher Vorbereitung kann die App auch ohne Internet genutzt werden. Der Service Worker liefert die OCR-Dateien aus dem Offline-Cache. Browser können diesen Speicher bei Platzmangel oder beim Löschen von Website-Daten entfernen; dann die App erneut bei erreichbarem Server laden.

Für einen eigenen Webserver den Inhalt dieses Ordners über HTTPS bereitstellen. Auch ein Unterverzeichnis ist möglich; Manifest, Scope und Ressourcenpfade sind relativ. HTTP ist für die PWA nur auf lokalen Loopback-Adressen geeignet. Nicht direkt per file:// öffnen. Bei lokaler Nutzung den Starter möglichst geöffnet lassen: Offline-Zugriffe können nach erfolgreicher Vorbereitung aus dem Cache funktionieren, Update-Prüfungen benötigen den Server. Eine installierte PWA installiert keinen Python-Dienst.

Updates werden als „Update laden“ angeboten. Nach Bestätigung wird die App neu geladen; aktuelle Bilder und ungespeicherte Ergebnisse gehen dabei verloren. Es gibt keinen automatischen Reload während einer Erkennung. Beim Schließen aller alten Fenster kann ein wartendes Update auch regulär aktiviert werden. Bei eigenen Codeänderungen die VERSION in sw.js erhöhen.

Gespeichert werden ausschließlich bekannte App-Dateien und das OCR-Modell. Bilder und Ergebnislisten werden nicht in den PWA-Cache aufgenommen. Bis auf den neuen Root und die PWA-Funktionen bleibt die OCR mit allen bisherigen Einstellungen einschließlich Zifferngruppen unverändert.

Tests (optional mit Node.js): node --test tests/engine.test.cjs tests/pwa.test.cjs . Der PWA-Test prüft auch den Offline-Abruf von Worker, Modell und WebAssembly, Unterverzeichnisbetrieb sowie die Trennung von App-Cache und fremden Daten. Eine tatsächliche Installation im Zielbrowser muss dort geprüft werden.
