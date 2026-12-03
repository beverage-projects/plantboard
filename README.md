# Plantboard – Home Assistant App

Prozessvisualisierung (HMI) für Home Assistant mit Modbus TCP: Anlagenbilder mit Behältern, Pumpen, Ventilen, animierten Durchflüssen, Temperaturen, Trends und Alarmen – mit grafischem Editor direkt im Browser.

> **Öffentliche Beta – kostenlos.** Plantboard ist neu und wird gerade mit möglichst vielen Anlagen getestet. Bitte melde Fehler, Wünsche und funktionierende Geräte unter [Issues](https://github.com/beverage-projects/plantboard/issues/new/choose). Aktive Beta-Tester erhalten zum Verkaufsstart eine Lizenz gratis.
>
> Website: https://plantboard.beverage-projects.com · Lizenz: siehe [LICENSE](LICENSE)

**Modbus nur lesend:** Plantboard liest Anlagenwerte nur aus und sendet keine Schreibbefehle an Modbus-Geräte. Lampen, Schalter und Jalousien im Grundriss werden über Home Assistant bedient. Frage trotzdem nur Register ab, die dein Hersteller dokumentiert – manche Geräte reagieren empfindlich auf unbekannte Adressen.

![Plantboard – Anlagenbild einer Heizzentrale mit Live-Werten](docs/screenshots/anlage.jpg)

## Funktionen

- **Anlagenbilder wie in der Gebäudeleittechnik** – Kessel, Pufferspeicher, Pumpen, Mischer, Wärmetauscher, Heizkörper, Rohrleitungen mit animiertem Durchfluss und Temperaturfarben
- **Modbus TCP** – mehrere Verbindungen, Coils, Inputs, Input- und Holding-Register, alle gängigen Datentypen und Wortreihenfolgen, CSV-Import
- **Zuhause** – Grundriss mit Räumen, Wänden, Türen und Fenstern; Lampen, Steckdosen, Jalousien und Kontakte aus Home Assistant, live und bedienbar
- **Energiefluss** – PV-Anlage, Batteriespeicher, Netz, Wallbox, Wechselrichter und Stromleitungen mit animiertem Leistungsfluss, dazu eine fertige Energiefluss-Übersicht
- **Eigener Grundriss als Hintergrund** – Bauplan oder Foto hochladen und Symbole darauf setzen
- **Dashboard-Karte** – Plantboard-Seiten direkt in ein Home-Assistant-Dashboard einbetten
- **Heizung und Brauerei** – Symbolbereiche für Heizungsanlagen und Brauereien (Gärtank, Läuterbottich, Würzepfanne, Whirlpool, Würzekühler …), Demo-Brauerei inklusive
- **Grafischer Editor im Browser** – Symbole per Klick platzieren, Rohre zeichnen, ohne YAML und ohne Programmieren
- **Trends, Alarme, Kiosk-Ansicht** für Wandtablets, Werte optional als Home-Assistant-Sensoren
- **Modbus nur lesend** – Anlagen werden nie verstellt; geschaltet wird nur im Grundriss über Home Assistant
- **Läuft komplett lokal**, Demo-Heizung mit eingebautem Simulator zum Ausprobieren

## Screenshots

| Grafischer Editor | Trends & Kennwerte |
| --- | --- |
| ![Editor mit Symbolpalette und Eigenschaften](docs/screenshots/editor.jpg) | ![Trendkurven, Rundinstrumente und Balkenanzeige](docs/screenshots/trends.jpg) |
| **Zuhause: Grundriss** | **Grundriss bearbeiten** |
| ![Grundriss mit Lampen, Jalousien und Kontakten](docs/screenshots/zuhause.jpg) | ![Editor mit Bereich Zuhause](docs/screenshots/zuhause-editor.jpg) |
| **Energiefluss** | **Brauerei: Sudhaus** |
| ![Energiefluss mit PV, Batterie, Netz, Haus und Wallbox](docs/screenshots/energie.jpg) | ![Sudhaus mit Maischbottich, Läuterbottich, Würzepfanne, Whirlpool und Würzekühler](docs/screenshots/brauerei-sudhaus.jpg) |
| **Brauerei: Gär- & Lagerkeller** | |
| ![Gärtanks mit Kühlzonen, Drucktank und Lagertank](docs/screenshots/brauerei-keller.jpg) | |
| **Variablen / Register** | **Modbus-Verbindungen** |
| ![Variablenliste mit Live-Werten](docs/screenshots/variablen.jpg) | ![Verbindungsübersicht](docs/screenshots/verbindungen.jpg) |

## Installation

**Ein Klick:** Button anklicken, dein Home Assistant öffnet sich mit dem Repository-Dialog.

[![Repository in Home Assistant hinzufügen](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fbeverage-projects%2Fplantboard)

Danach im App-Store „Plantboard“ suchen → Installieren → Starten → „In Seitenleiste anzeigen“.

## Entwicklung / lokal testen

Benötigt nur Node.js ≥ 18, keine Abhängigkeiten:

```bash
cd plantboard
DATA_DIR=./data PORT=8099 node server/server.js
# → http://localhost:8099  (Simulator auf 127.0.0.1:5020 läuft automatisch mit)
```

Ausführliche Doku: [plantboard/DOCS.md](plantboard/DOCS.md)
