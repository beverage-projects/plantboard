# Plantboard

Prozessvisualisierung (HMI/SCADA) direkt in Home Assistant. Anlagen wie Heizungen, Lüftungen oder Wasseraufbereitungen werden grafisch dargestellt: Behälter mit Füllstand, Pufferspeicher mit Temperaturschichtung, Pumpen und Lüfter mit drehendem Laufrad, Ventile und 3-Wege-Mischer, Rohrleitungen mit animiertem Durchfluss und temperaturabhängiger Farbe, Messwerte, Trends und Alarme.

**Modbus nur lesend:** Plantboard liest Modbus-Geräte ausschließlich (FC1–FC4) und sendet keinerlei Schreibbefehle an sie. Bedienbar sind nur Grundriss-Symbole – und zwar über Home Assistant.

Die Prozessdaten kommen über **Modbus TCP** von SPS, Reglern, Gateways oder Zählern.

## Zuhause: Grundriss mit Home Assistant

Im Editor den Bereich **Zuhause (Grundriss)** wählen:

1. **Räume** aufziehen (Name, optional Temperatur und Luftfeuchte), **Wände** per Klick zeichnen, **Türen** und **Fenster** setzen (drehen über „Drehung“). Alternativ einen vorhandenen Grundriss als **Bild** hinterlegen.
2. **+ Aus Home Assistant hinzufügen**: Entität suchen – Plantboard wählt das passende Symbol (Licht → Lampe, Schalter → Steckdose, Rollladen → Jalousie, Kontakt → Melder, sonst Wert).
3. In der Anzeige: **Tippen** schaltet Lampen und Steckdosen, **langes Drücken** öffnet Dimmen bzw. Auf/Stopp/Ab und Position. Jalousien öffnen den Dialog direkt.

**Sicherheit:** Plantboard ruft ausschließlich die normalen Home-Assistant-Dienste auf (z. B. `light.toggle`, `cover.close_cover`) – nur für Entitäten, die als bedienbares Symbol im Projekt liegen. Unter **Projekt → Home Assistant** lässt sich die Bedienung ganz abschalten, je Symbol über „Bedienung erlauben“. Jede Bedienung steht im Protokoll der App. **Modbus bleibt immer nur lesend.**

**Quelle auswählen:** Ein Tipp auf ein Variablen- oder Entitätsfeld öffnet das Auswahlfenster. Suchen nach Name, Raum, Gerät oder ID, filtern nach Raum und Typ; jede Zeile zeigt den aktuellen Wert. Passende Einträge stehen oben, Diagnose- und Systemeinträge sind ausgeblendet („Systemeinträge zeigen“ blendet sie ein). Beschriftung und Messstellen-Kennung werden aus Home Assistant vorgeschlagen.

**HA-Werte in Anlagenbildern:** Jedes Variablenfeld (Messstelle, Wertanzeige, Rundinstrument, Balken, Trend, Rohrfarbe, Behältertemperatur …) bietet in der Auswahl unter **Home Assistant** auch alle HA-Entitäten an – z. B. die Außentemperatur aus Home Assistant als TI-Messstelle neben der Heizung. Trendkurven für HA-Werte sammeln ab dem Öffnen der Seite.

Die Verbindung nutzt den eingebauten Home-Assistant-Zugang der App (kein Token nötig). Den Status siehst du unter **Projekt → Home Assistant**.

## Symbole und Bereiche

Im Editor wählst du oben in der Palette den **Bereich**: Heizungsanlage, Brauerei oder nur allgemeine Symbole. Aktoren (Pumpen, Ventile, Mischer), Sensoren (Messstellen), Anzeigen und Grafik stehen in jedem Bereich zur Verfügung. Über das **Suchfeld** findest du jedes Symbol per Namen.

**Brauerei:** Gärtank (ZKG), Drucktank (BBT), Lagertank liegend, Maischbottich, Läuterbottich, Würzepfanne, Whirlpool, Würzekühler, Schrotmühle, Malzsilo, Förderschnecke. Behälter zeigen Füllstand (Farbe nach Medium), Temperatur und – wo vorhanden – Druck am Manometer. Kühl- und Heizzonen leuchten, wenn die zugeordnete Variable EIN ist; Rührwerk, Hackwerk, Mühle und Schnecke bewegen sich, solange die Rückmeldung „läuft“ EIN ist.

**Demo-Brauerei:** Projekt → *Demo-Brauerei laden* zeigt Sudhaus und Gärkeller mit dem eingebauten Simulator (ein Sud alle 6 Minuten).

## Anzeige: Zoomen und Kiosk

- **Zoomen:** Mausrad am Computer, zwei Finger am Handy oder Tablet, oder die Knöpfe **+ / −** unten rechts.
- **Verschieben:** gezoomt mit gedrückter Maus oder einem Finger ziehen.
- **Ganze Anlage:** Doppelklick bzw. Doppeltipp oder Knopf **⤢**.
- **Kiosk / Vollbild:** Knopf **⛶ Kiosk** oben rechts oder **⛶** unten rechts – Menü verschwindet, Anzeige im Vollbild. Nochmal **⛶** oder Esc beendet den Kiosk. Für ein Wandtablet die Adresse mit `?kiosk=1` als Startseite verwenden (siehe Projekt → Vollbild / Wandtablet).

## Erste Schritte

1. App starten und **„In Seitenleiste anzeigen“** aktivieren (oder „Web-UI öffnen“).
2. Beim ersten Start wird die **Demo-Heizzentrale** geladen. Sie läuft gegen den eingebauten Simulator (Option `simulator`), du siehst also sofort Live-Daten.
3. Unter **Verbindungen** deine Modbus-TCP-Geräte anlegen (IP, Port, Unit-ID, Abfragezyklus) und mit „Verbindung testen“ prüfen.
4. Unter **Variablen** die Register anlegen – einzeln, als Serie oder per CSV-Import. Mit dem **Register-Monitor** kannst du vorher Rohwerte lesen und direkt „Als Variable…“ übernehmen.
5. Unter **Anlage → ✎ Bearbeiten** das Anlagenbild zeichnen und Symbole mit Variablen verknüpfen. **Speichern** nicht vergessen (Strg+S).

## Verbindungen

| Feld | Bedeutung |
|---|---|
| IP / Port | Modbus-TCP-Server, Standard-Port 502 |
| Unit-ID | Slave-Adresse (bei Gateways auf RTU wichtig, sonst meist 1 oder 255) |
| Abfragezyklus | Zeit zwischen zwei Lesezyklen in ms |
| Adressen 1-basiert | Wenn die Doku des Geräts bei 1 zu zählen beginnt (Register 1 = Protokolladresse 0) |
| Keine Blockabfrage | Jede Variable einzeln lesen (für Geräte mit Lücken im Adressraum) |

Benachbarte Variablen werden automatisch zu **Blockabfragen** (bis 120 Register / 1960 Bits) zusammengefasst. Liefert ein Block einen Modbus-Exception-Fehler (z. B. „Illegal Data Address“ wegen einer Lücke), liest die App diesen Block automatisch einzeln weiter.

Verbindungsabbrüche werden mit steigendem Abstand (bis 30 s) neu aufgebaut. Werte ohne gültige Verbindung werden als `###` (Qualität „bad“) angezeigt.

## Variablen (Tags)

| Bereich | Funktionscodes | Zugriff |
|---|---|---|
| Coil | FC1 lesen | Bit |
| Discrete Input | FC2 | Bit, nur lesen |
| Holding Register | FC3 lesen | 16 Bit |
| Input Register | FC4 | nur lesen |

**Datentypen:** BOOL (bei Registern als Bit 0–15), INT16, UINT16, INT32, UINT32, FLOAT32, INT64, UINT64, FLOAT64, STRING.

**Byte-/Wortreihenfolge** für 32/64-Bit-Werte: `ABCD` (Big Endian, Standard), `CDAB` (Wörter getauscht – häufig bei Siemens/Schneider-Geräten mit FLOAT), `BADC`, `DCBA`. Der Register-Monitor zeigt FLOAT32 in ABCD und CDAB nebeneinander – so findest du schnell die richtige Einstellung.

**Umrechnung:** `Wert = Rohwert × Faktor + Offset` (z. B. Faktor 0,1 für Temperaturen in Zehntelgrad). Min/Max sind optional (Wertebereich).

**Alarme:** obere/untere Grenze für Zahlen, „Alarm wenn EIN“ für Störmeldungen. Anstehende Alarme erscheinen als Banner und unter **Alarme** (quittierpflichtig).

**CSV-Format** (Semikolon, erste Zeile Spaltennamen):
`name;description;connection;area;address;unitId;dataType;wordOrder;bitIndex;scale;offset;unit;decimals;writable;min;max;alarmHigh;alarmLow;alarmOn;publishHa`
`area` = `coil` | `discrete` | `holding` | `input`. Am einfachsten exportierst du eine vorhandene Liste und bearbeitest sie in Excel.

## Editor

- Symbol in der Palette anklicken (wird mittig eingefügt) oder auf die Zeichenfläche ziehen.
- **Rohrleitung:** Palette → „Rohrleitung“, dann Punkte per Klick setzen. Segmente rasten waagerecht/senkrecht ein (Shift = schräg). Doppelklick oder Enter beendet, Esc bricht ab. Doppelklick auf ein Rohr fügt einen Knick ein, Doppelklick auf einen Punkt löscht ihn.
- Rohre: Farbe fest oder **nach Temperatur** (blau → violett → rot), **Durchfluss-Animation** gekoppelt an eine Variable (z. B. „Pumpe läuft“ oder Durchfluss > Schwelle), Richtung umkehrbar.
- Mehrfachauswahl mit Shift+Klick oder Rahmen ziehen, dann ausrichten/verteilen.
- Tastatur: Entf, Strg+D (duplizieren), Strg+C/V, Pfeiltasten (Shift = 1 px), Strg+Z/Y, Strg+S, Strg+Mausrad = Zoom.
- Mehrere Seiten (z. B. Übersicht, Heizkreise, Trends) über **Seiten…**; Seitenwechsel per Schaltfläche mit Aktion „Seite wechseln“.
- Jedes Symbol kann über „Nur sichtbar wenn Variable EIN“ ein-/ausgeblendet werden.

### Symbole

Rohrleitung · Behälter (Füllstand) · Pufferspeicher (3 Temperaturen, Schichtung) · Heizkessel (Flamme, Modulation) · Wärmepumpe · Solarkollektor · Pumpe · Lüfter · Ventil · 3-Wege-Mischer · Wärmetauscher · Heizkörper/Verbraucher · Fühler (TI/PI/FI …) · Wertanzeige · Zustandstext (Wert → Text/Farbe) · Balkenanzeige · Rundinstrument · Meldeleuchte · Trendkurve · Navigations-Schaltfläche (Seite wechseln) · Sollwert-Anzeige · Text · Rahmen · Bild

Pumpen, Lüfter, Ventile, Kessel und Wärmepumpen zeigen **Betrieb** (grün, animiert), **Stillstand** (grau) und **Störung** (rot blinkend).

## Wandtablet / Vollbild

`…?kiosk=1` blendet alle Menüs aus, `&page=Name` wählt die Startseite. Über Home Assistant (Ingress) ist der Zugriff durch die HA-Anmeldung geschützt.

Optional kann in der App-Konfiguration unter **Netzwerk** der Port 8099 freigegeben werden (Direktzugriff `http://<HA-IP>:8099/?kiosk=1`). **Achtung:** Dieser Zugang hat keine Anmeldung – jeder im Netz kann dann die Anlagenwerte sehen und das Projekt bearbeiten. Nur im vertrauenswürdigen Netz verwenden.

## Energie

Im Bereich **Zuhause → Energie** bzw. **Heizungsanlage → Strom & Energie** liegen PV-Anlage, Batteriespeicher, Stromnetz, Wallbox, Hausverbrauch, Wechselrichter, **Stromleitung** und die **Energiefluss-Übersicht**. Leistungen dürfen in W oder kW kommen (Einheit wird erkannt).

- **Vorzeichen:** Netz + = Bezug / − = Einspeisung, Batterie + = Laden / − = Entladen. Liefert dein Wechselrichter es andersherum, „Vorzeichen umkehren“ anhaken.
- **Stromleitung** wie ein Rohr zeichnen und eine Leistung zuordnen: Der Fluss läuft bei negativen Werten rückwärts und wird mit steigender Leistung schneller.
- **Energiefluss:** PV, Netz und Batterie zuordnen; ohne Hausverbrauch wird er aus der Bilanz berechnet. Die Aufteilung folgt der üblichen Logik: PV zuerst ins Haus, dann in die Batterie, Rest ins Netz.

## Eigener Grundriss als Hintergrund

Im Editor **Seiten… → Hintergrundbild → Bild wählen**: Foto oder Screenshot vom Bauplan (JPG/PNG). Große Bilder werden auf 2400 px verkleinert und ins Projekt eingebettet. Helle Pläne werden automatisch umgekehrt (dunkel) und halb durchsichtig dargestellt; beides lässt sich anpassen. Danach Räume, Lampen und Sensoren auf den Plan setzen – Räume mit „Deckkraft Boden“ 0 % lassen den Plan durchscheinen.

## Dashboard-Karte

Plantboard-Seiten lassen sich direkt in ein Home-Assistant-Dashboard einbetten:

1. **Projekt → Dashboard-Karte → In Home Assistant einrichten** (registriert die Karte als Dashboard-Ressource).
2. Dashboard neu laden, **Bearbeiten → Karte hinzufügen** → „Plantboard“ suchen – oder „Manuell“ und das angezeigte YAML einfügen:

```yaml
type: custom:plantboard-card
page: "Erdgeschoss"
aspect_ratio: "16:9"
```

Optionen: `page` (Seitenname, leer = Startseite), `aspect_ratio` oder `height` (z. B. `500px`), `controls: true` zeigt Seitenleiste und Zoom. Die Karte wird von GitHub über jsDelivr geladen und nutzt den Ingress-Zugang von Home Assistant – sie funktioniert daher für Benutzer mit Administratorrechten. Für Wandtablets mit eigenem Benutzer den Direktzugriff (Port 8099, `?kiosk=1&page=Name`) als Webseiten-Karte verwenden. Bei Updates hebt Plantboard die eingerichtete Karte automatisch auf die passende Version.

## Updates

Ist eine neue Version veröffentlicht, erscheint oben **„⬆ Update x.y.z“**. Ein Tipp zeigt die Änderungen und führt zur App-Seite in Home Assistant, wo das Update installiert wird (das Projekt bleibt erhalten). Unter **Projekt → System** lässt sich sofort prüfen.

Plantboard fragt dazu alle 6 Stunden die öffentliche Versionsnummer bei GitHub ab (github.com, ghcr.io). Dabei werden keine Daten über deine Anlage übertragen; GitHub sieht wie bei jedem Abruf die IP-Adresse. Abschalten: App-Option **„Nach Updates suchen“**. Home Assistant zeigt Updates zusätzlich selbst unter Einstellungen → Updates an.

## Werte in Home Assistant nutzen

Option `publish_to_ha: true` aktivieren und bei den gewünschten Variablen „In Home Assistant als Entität bereitstellen“ anhaken. Die Werte erscheinen als `sensor.<präfix>_<name>` bzw. `binary_sensor.<präfix>_<name>` und können in Automationen, Dashboards und der Historie verwendet werden. (Die Entitäten werden über die REST-API gesetzt und haben keine Unique-ID; nach einem HA-Neustart erscheinen sie mit dem nächsten Wertwechsel wieder.)

## Simulator (Demo-Heizzentrale)

Modbus-TCP-Server auf `127.0.0.1:5020`, Unit-ID 1. Abschalten mit `simulator: false`.

| Bereich | Adresse | Bedeutung |
|---|---|---|
| Coil | 0–6 | Anlage EIN, Freigaben P1–P4, Störung quittieren, Ventil V1 |
| Discrete Input | 0–8 | Brenner EIN, P1–P4 läuft, V1 offen, Sammelstörung, Störung Brenner |
| Holding | 0–4 | Soll Kessel / HK1 / HK2 / WW (×0,1 °C), Betriebsart |
| Holding | 5 | 1 = Brennerstörung simulieren |
| Holding | 10–11 | Kesselleistung FLOAT32 (kW) |
| Input | 0–13 | Temperaturen ×0,1 °C (Kessel, Außen, Puffer o/m/u, HK1/HK2 VL/RL, WW, Abgas), Mischer %, Modulation % |
| Input | 20–25 | Durchfluss HK1/HK2, Wärmeleistung (FLOAT32) |
| Input | 26–29 | Betriebsminuten, Brennerstarts (UINT32) |

## Testphase & Lizenz

**Öffentliche Beta:** Derzeit ist Plantboard kostenlos und läuft 90 Tage ohne Schlüssel. Fehler und Wünsche bitte unter https://github.com/beverage-projects/plantboard/issues melden.

Nach dem Verkaufsstart läuft die App 30 Tage mit vollem Funktionsumfang. Danach ist ein Lizenzschlüssel nötig – einmal kaufen, unbefristet nutzen: **Projekt → Lizenz → Schlüssel eingeben**. Der Schlüssel wird offline geprüft – die Anlage muss nicht am Internet hängen.

Ohne gültige Lizenz bleiben Projekt, Editor und Simulator nutzbar; nur Verbindungen zu echten Geräten werden pausiert. Befristete Schlüssel (z. B. für Beta-Tester) haben nach Ablauf 14 Tage Kulanz.

## Daten & Sicherung

Das Projekt liegt in `/data/project.json` (vorherige Version: `project.backup.json`) und ist in Home-Assistant-Backups enthalten. Unter **Projekt** kannst du es zusätzlich als JSON exportieren/importieren. Trendverläufe (2 h) und das Meldeprotokoll werden nur im Speicher gehalten.
