# Changelog

## 1.7.0 – Energie, eigener Grundriss, Dashboard-Karte
- Neue Energie-Symbole (Bereiche Zuhause und Heizungsanlage): PV-Anlage mit Leistung und Tagesertrag, Batteriespeicher mit Ladestand und Laden/Entladen, Stromnetz mit Bezug/Einspeisung, Wallbox, Hausverbrauch, Wechselrichter
- Stromleitung zum Zeichnen: Fluss läuft je nach Vorzeichen vorwärts oder rückwärts, Geschwindigkeit folgt der Leistung
- Energiefluss-Übersicht: PV, Netz, Batterie, Haus und Wallbox mit animierten Flüssen – Hausverbrauch wird bei Bedarf berechnet
- Leistungen in W oder kW werden automatisch erkannt und ab 1.000 W in kW angezeigt
- Eigener Grundriss als Hintergrundbild je Seite (Seiten… → Hintergrundbild): automatische Verkleinerung, Deckkraft, Farben umkehren für helle Pläne, Seitenhöhe passend zum Bild; Räume mit durchsichtigem Boden
- Dashboard-Karte „Plantboard“ für Home-Assistant-Dashboards: unter Projekt → Dashboard-Karte mit einem Klick einrichten, YAML zum Kopieren, Karten-Editor im Dashboard
- Rohrleitung: Durchfluss-Geschwindigkeit kann dem Wert folgen (Option „Geschwindigkeit folgt dem Wert“)

## 1.6.4
- Enthält das neue Auswahlfenster aus 1.6.2 (war im Release 1.6.3 nicht enthalten)
- Bessere Fehlermeldung, wenn Home Assistant keine Entitäten liefert; Verbindungsdetails im Protokoll

## 1.6.3
- Update-Hinweis: Oben erscheint „⬆ Update x.y.z“, sobald eine neue Version veröffentlicht und installierbar ist – mit Änderungsliste und Knopf zur App-Seite in Home Assistant
- „Nach Updates suchen“ unter Projekt → System
- Prüfung alle 6 Stunden, abschaltbar über die App-Option „Nach Updates suchen“

## 1.6.2
- Neues Auswahlfenster für Variablen und Entitäten: Reiter „Home Assistant“ und „Modbus“, Suchfeld, Filter nach Raum und Typ (Temperatur, Feuchte, Leistung, Energie, Batterie, Licht, Schalter, Kontakt …)
- Jede Zeile mit Symbol, Name, Raum · Gerät · ID und aktuellem Live-Wert; das Eigenschaftsfeld zeigt die gewählte Quelle ebenso
- Passende Entitäten zuerst (z. B. Temperatursensoren bei einer TI-Messstelle, Ein/Aus-Zustände bei einer Meldeleuchte); zuletzt benutzte und im Projekt verwendete oben
- Diagnose-, Konfigurations-, versteckte und System-Einträge (Updates, Buttons, Automationen …) standardmäßig ausgeblendet
- Automatische Vorschläge: Beschriftung aus dem HA-Namen, Messstellen-Kennung aus dem Sensortyp (Druck → PI, Feuchte → MI, Leistung → JI …)
- Neue Messstellen-Kennungen MI (Feuchte) und JI (Leistung/Energie)
- Räume und Geräte werden aus Home Assistant gelesen (Bereiche, Geräte, Entitätsregister)

## 1.6.1
- Home-Assistant-Entitäten als Quelle in allen Anzeigen: Messstelle, Wertanzeige, Rundinstrument, Balken, Zustandstext, Meldeleuchte, Trendkurve – und in allen Variablenfeldern (z. B. Rohrfarbe, Behältertemperatur, Sichtbarkeit). In der Auswahl unter „Home Assistant“.

## 1.6.0 – Zuhause
- Neuer Bereich „Zuhause (Grundriss)“: Räume (mit Temperatur/Luftfeuchte), Wände zum Zeichnen, Türen und Fenster mit Kontaktanzeige
- Smart-Home-Symbole mit Home-Assistant-Entitäten: Lampe (Lichtschein, Helligkeit), Schalter/Steckdose (mit Leistung), Jalousie/Rollladen (Position), Kontakt/Melder (Tür, Fenster, Bewegung, Rauch, Wasser), Entitätswert
- Bedienung über Home Assistant: Tippen schaltet, langes Drücken öffnet Dimmen bzw. Auf/Stopp/Ab/Position – Plantboard ruft nur Home-Assistant-Dienste auf
- Bedienung im Projekt abschaltbar (z. B. für Wandtablets) und je Symbol sperrbar; nur im Projekt platzierte Entitäten sind bedienbar
- „+ Aus Home Assistant hinzufügen“: Entität suchen, passendes Symbol wird automatisch gewählt
- Live-Zustände per Home-Assistant-WebSocket (Fallback: Abfrage alle 3 s)
- Modbus bleibt unverändert nur lesend

## 1.5.0 – Brauerei
- Neue Brauerei-Symbole: Gärtank (ZKG) mit drei Kühlzonen und Manometer, Drucktank (BBT) mit Karbonisierung, liegender Lagertank, Maischbottich mit Rührwerk und Heizmantel, Läuterbottich mit Senkboden und höhenverstellbarem Hackwerk, Würzepfanne mit Innenkocher und Brüden, Whirlpool, Würzekühler, Schrotmühle, Malzsilo, Förderschnecke
- Rührwerksbehälter mit Heizspirale (allgemein nutzbar)
- Füllstand mit wählbarem Medium (Würze, Bier, Maische, Wasser, Malz, Hefe, CIP-Lauge)
- Messstelle statt Fühler: TI, PI, FI, LI, QI (pH, °P), SI und weitere
- Palette mit Bereichen (Heizungsanlage, Brauerei, Allgemein), Gruppen Aktoren/Sensoren/Anzeigen und Suchfeld
- Demo-Brauerei mit Simulator (Sudhaus im Zeitraffer, Gär- und Lagerkeller) unter Projekt → Demo-Brauerei laden

## 1.4.2
- Neue Beschreibung mit Screenshots (Anlage, Editor, Trends, Variablen, Verbindungen)
- Dokumentation zu Zoom und Kiosk ergänzt

## 1.4.1
- Zoomen in der Anlagenansicht: Mausrad, zwei Finger (Pinch) am Handy/Tablet, Knöpfe + / − unten rechts; gezoomt mit Maus oder Finger verschieben, Doppelklick/Doppeltipp zeigt wieder die ganze Anlage
- Kiosk-Knopf direkt in der Anlagenansicht (⛶): blendet das Menü aus und schaltet auf Vollbild – funktioniert jetzt auch innerhalb von Home Assistant und in der Handy-App

## 1.4.0 – Nur lesend
- Plantboard liest ausschließlich: keine Schreibbefehle (FC5/6/15/16) mehr an Geräte – Schaltflächen wechseln nur noch Seiten, Sollwerte werden nur angezeigt
- Option „Beschreibbar“ bei Variablen entfernt, vorhandene Projekte werden automatisch auf nur lesend umgestellt
- Demo-Anlage ohne Bedienknöpfe

## 1.3.0 – Öffentliche Beta
- Kostenlose Beta: 90 Tage voller Funktionsumfang ohne Schlüssel, Hinweis „Beta“ und Knopf „Feedback geben“
- Vorlagen für Fehlermeldungen, Wünsche und Gerätelisten auf GitHub
- Kauflizenz: Plantboard wird einmalig gekauft und ist danach unbefristet nutzbar – kein Abo mehr
- Lizenzanzeige zeigt „unbefristet“ statt eines Ablaufdatums

## 1.2.0
- Neuer Name: **Plantboard** – Prozessvisualisierung für Home Assistant, by Beverage Projects (vorher „HMI Modbus“)
- Lizenzschlüssel beginnen jetzt mit „PB1.“
- Standard-Präfix für Home-Assistant-Entitäten: `plantboard`

## 1.1.10
- Rohrleitungen färben sich automatisch nach Temperatur, sobald eine Temperatur-Variable eingetragen ist (vorher musste zusätzlich „nach Temperatur“ gewählt werden)
- Ohne gültigen Messwert wird das Rohr grau dargestellt

## 1.1.9
- Register, auf die ein Gerät nicht antwortet, werden automatisch erkannt, dauerhaft übersprungen und in der Verbindungskarte angezeigt („Erneut prüfen“ setzt das zurück)

## 1.1.8
- Verbindungen ohne Variablen werden nicht mehr (ungenutzt) offen gehalten
- Antwortet ein Gerät auf einer bestehenden Verbindung zweimal nicht, wird einmal sauber neu verbunden (für Geräte, die ruhende Verbindungen nicht mehr bedienen, z. B. Brunner)

## 1.1.7
- Variablenliste: „Angezeigte löschen“ löscht alle Variablen des aktuellen Filters (z. B. einer Verbindung) auf einmal

## 1.1.6
- „Verbindung testen“ fragt kein festes Register (Holding 0) mehr ab, sondern nur eine angelegte Variable – wichtig für Geräte, die sich bei unbekannten Registern aufhängen (z. B. Brunner)

## 1.1.5
- Änderungen an einer Verbindung (Unit-ID, Aktivieren, Blockgröße …) verwenden die bestehende TCP-Verbindung weiter, solange IP und Port gleich bleiben

## 1.1.4
- Schonender für empfindliche Regler: Antwortet ein Gerät nicht, bleibt die TCP-Verbindung offen statt ständig neu aufgebaut zu werden
- Wartezeit nach Fehlern 5 s bis 60 s, Verbindungen werden sauber beendet

## 1.1.3
- Antwortet ein Gerät nicht auf Leseanfragen, wird der Zyklus sofort mit klarer Meldung abgebrochen (vorher minutenlanges Warten)
- Register-Monitor zeigt „Lese …“ und jede Fehlermeldung an

## 1.1.2
- Lesefehler einzelner Variablen werden in der Variablenliste und in der Verbindungskarte im Klartext angezeigt

## 1.1.1
- Behoben: Dialoge (Speichern, Löschen, Bearbeiten) öffneten sich nach Seitenwechseln mehrfach und ließen sich nicht schließen
- Modbus: Verbindung wird beim Ändern von Variablen nicht mehr neu aufgebaut
- Modbus: Antwortet ein Gerät nicht auf große Blockabfragen, wird automatisch einzeln gelesen statt die Verbindung zu trennen
- Neue Verbindungsoptionen „Max. Register pro Anfrage“ und „Pause zwischen Anfragen“
- „Verbindung testen“ nutzt eine bestehende Verbindung (für Geräte, die nur eine Verbindung erlauben)

## 1.1.0
- Lizenzierung: 30 Tage Testphase, Jahresabo mit offline prüfbarem Lizenzschlüssel, 14 Tage Kulanz, automatische Verlängerung über den Lizenzserver
- Nach Ablauf: Projekt, Editor und Simulator bleiben nutzbar, Verbindungen zu echten Geräten pausieren
- Eingabe von Dezimalzahlen mit Komma

## 1.0.0
- Erste Version: Modbus-TCP-Client (FC 1/2/3/4/5/6/15/16), Blockabfrage, Datentypen BOOL bis FLOAT64/STRING, Byte-/Wortreihenfolge, Skalierung
- Grafischer HMI-Editor mit 24 Symbolen, animierten Rohrleitungen, mehreren Seiten, Undo/Redo
- Alarme, Trends, Register-Monitor, CSV-Import/-Export
- Eingebauter Simulator mit Demo-Heizzentrale
- Optionale Bereitstellung von Werten als Home-Assistant-Entitäten
