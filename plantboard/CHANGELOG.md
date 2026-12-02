# Changelog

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
