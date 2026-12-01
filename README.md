# Plantboard – Home Assistant App

Prozessvisualisierung (HMI) für Home Assistant mit Modbus TCP: Anlagenbilder mit Behältern, Pumpen, Ventilen, animierten Durchflüssen, Temperaturen, Trends und Alarmen – mit grafischem Editor direkt im Browser.

> **Öffentliche Beta – kostenlos.** Plantboard ist neu und wird gerade mit möglichst vielen Anlagen getestet. Bitte melde Fehler, Wünsche und funktionierende Geräte unter [Issues](https://github.com/beverage-projects/plantboard/issues/new/choose). Aktive Beta-Tester erhalten zum Verkaufsstart eine Lizenz gratis.
>
> Website: https://plantboard.beverage-projects.com · Lizenz: siehe [LICENSE](LICENSE)

**Nur lesend:** Plantboard liest Werte aus und sendet keine Schreibbefehle an deine Anlage. Frage trotzdem nur Register ab, die dein Hersteller dokumentiert – manche Geräte reagieren empfindlich auf unbekannte Adressen.

## Installation

**Ein Klick:** Button anklicken, dein Home Assistant öffnet sich mit dem Repository-Dialog.

[![Repository in Home Assistant hinzufügen](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fbeverage-projects%2Fplantboard)

Danach im App-Store „Plantboard“ suchen → Installieren → Starten → „In Seitenleiste anzeigen“.

**Variante A – als lokale App (ohne GitHub)**

1. In Home Assistant die App **Samba share** oder **Studio Code Server** installieren, um an den Ordner `/addons` zu kommen.
2. Den Ordner `plantboard` aus diesem Paket nach `/addons/plantboard` kopieren.
3. *Einstellungen → Apps (Add-ons) → App-Store → ⋮ → Nach Updates suchen*. Unter **Lokale Apps** erscheint „Plantboard“.
4. Installieren (der Container wird lokal gebaut, dauert 1–3 Minuten), starten, „In Seitenleiste anzeigen“ aktivieren.

**Variante B – als Repository**

1. Diesen Ordner als GitHub-Repository hochladen und in `repository.yaml` und `plantboard/config.yaml` die URL anpassen.
2. *App-Store → ⋮ → Repositories* → URL hinzufügen → „Plantboard“ installieren.

## Entwicklung / lokal testen

Benötigt nur Node.js ≥ 18, keine Abhängigkeiten:

```bash
cd plantboard
DATA_DIR=./data PORT=8099 node server/server.js
# → http://localhost:8099  (Simulator auf 127.0.0.1:5020 läuft automatisch mit)
```

Ausführliche Doku: [plantboard/DOCS.md](plantboard/DOCS.md)
