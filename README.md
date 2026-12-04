# Wohnungsübergabe Immobase AG

Statische Web-App für Wohnungsübergabe und Mängelliste. Sie speichert keine Daten und sendet nichts an einen Server.

## Ablauf
1. **Vermieterin:** «Neue Übergabe» → Objekt, Mieter, Rücksendung, Mängel & Hinweise, Zähler und Schlüssel erfassen → «Link erstellen» → Link per E-Mail oder WhatsApp an die Mieterschaft.
2. **Mieterschaft:** öffnet den Link, erfasst Mängel mit Fotos, kommentiert die Einträge der Vermieterin, unterschreibt → «PDF erstellen und teilen» → per Mail oder WhatsApp zurück. Ein Entwurf bleibt bis zur Bestätigung im Browser der Mieterschaft (max. 30 Tage).
3. **Vermieterin:** «PDF der Mieterschaft einlesen» → Einträge kommentieren, unterschreiben → «Finales PDF erstellen» → an Mieterschaft senden, sich selbst in CC.

Die Vorgaben stecken im Link nach `#d=` (dieser Teil wird nie an den Server übertragen). Die Antworten der Mieterschaft sind im PDF eingebettet.

## Einstellungen
Rücksende-Angaben (E-Mail, WhatsApp) werden pro Übergabe in Reiter 1 erfasst.
Optional können oben in `app.js` im Block `CONFIG` Standardwerte gesetzt werden (Firma, Ort).

## Veröffentlichen mit GitHub Pages
Settings → Pages → Source: «Deploy from a branch» → Branch `main`, Ordner `/ (root)` → Save.

## Bibliotheken (in `lib/`)
- jsPDF 2.5.1 und jsPDF-AutoTable 3.8.4 (MIT)
- pdf-lib 1.17.1 (MIT)
