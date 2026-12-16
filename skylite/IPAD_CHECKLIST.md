# Skylite — Prüfliste für das echte iPad (iPad Air 5, M1, Safari)

Alle automatischen Tests liefen in Headless-Chromium mit Software-WebGL (SwiftShader) bei 1180×820 mit Touch-Emulation. **Auf einem echten iPad wurde nichts getestet.** Diese Liste deckt genau das ab, was nur ein echtes Gerät zeigen kann. Hake ab, notiere Auffälligkeiten (am besten mit Screenshot und Debug-Anzeige: Einstellungen → Debug-Anzeige).

## 1. Installation & Offline
- [ ] Seite in Safari öffnen (GitHub-Pages-URL `…/cryptocastle/skylite/`), Teilen → **Zum Home-Bildschirm**.
- [ ] App vom Home-Bildschirm starten (Vollbild, ohne Safari-Leisten, Querformat).
- [ ] **Für Offline-Flug herunterladen** → Fortschrittsbalken läuft bis 100 %, danach steht „Bereit für Offline-Flug“.
- [ ] Unter dem Hinweis steht „Speicher dauerhaft“ (persistenter Speicher gewährt). Falls „nicht dauerhaft“: notieren.
- [ ] **Flugmodus an**, App komplett schließen (App-Umschalter, wegwischen), neu starten → Menü erscheint, Flug startet.
- [ ] Im Flugmodus: Flugschule, Karriere, Crash Lab, Hangar öffnen — alles funktioniert.
- [ ] Nach einem Update (neue Version auf GitHub Pages): Hinweis „Update bereit“ erscheint nur im Menü, **nie während eines Flugs**; Spielstände, Lackierungen, Logbuch und Karriere bleiben erhalten.

## 2. Leistung (Debug-Anzeige einschalten)
- [ ] Preset **Mittel**: freier Flug über Skylite International (Stadt + Flughafen), Verfolgerkamera → **≈ 60 fps**?
- [ ] Preset **Ultra**: gleiche Stelle → **≥ 30 fps**?
- [ ] Gewitter + Nacht über der Stadt (schwerster Fall) auf Mittel → fps notieren.
- [ ] Cockpitansicht im Verkehrsflugzeug (Glascockpit) → fps notieren.
- [ ] Akkusparmodus: fps auf 30 begrenzt, Gerät bleibt kühler.
- [ ] Dynamische Auflösung: Bild wird bei Last leicht unschärfer statt zu ruckeln.
- [ ] Nach 30 Minuten Flug: Gerät nicht überhitzt, fps nicht dauerhaft gefallen, kein Absturz/Neuladen der Seite (Safari lädt bei Speichermangel neu — das wäre ein Speicherproblem).

## 3. Touch-Bedienung
- [ ] Knüppel, Gashebel, Seitenruder reagieren sofort; mehrere Finger gleichzeitig (Knüppel + Gas + Ruder).
- [ ] Kein Zoomen/Scrollen/Textmarkieren der Seite bei Doppeltipp oder Wischen.
- [ ] Ziehen auf freier Fläche dreht die Kamera, Zwei-Finger-Pinch zoomt.
- [ ] Pause → Steuerung anpassen: Elemente verschieben/vergrößern, bleibt nach Neustart erhalten.
- [ ] Linkshändermodus, Knüppelempfindlichkeit, Neigungssteuerung (Freigabe-Dialog erscheint, Kalibrieren funktioniert).
- [ ] Tablet (▦): Tabs gut treffbar, Karte flüssig, Funk-Anfragen funktionieren.
- [ ] Bildschirmränder/Kamera-Aussparung (Safe Areas): nichts wird abgeschnitten.

## 4. Ton & Sprache
- [ ] Motorgeräusch startet nach erstem Antippen; Lautstärke-Regler wirkt.
- [ ] Stummschalter/Lautstärketasten des iPads verhalten sich erwartungsgemäß.
- [ ] Funk mit Sprachausgabe (Einstellungen → ATC-Sprachausgabe): Stimme spricht Deutsch bzw. Englisch, auch im Flugmodus.
- [ ] Nach App-Wechsel und Rückkehr: Ton läuft wieder, Flug ist pausiert.

## 5. Robustheit
- [ ] App während des Flugs in den Hintergrund → zurück: Flug pausiert, **Fortsetzen** im Menü nach Neustart der App funktioniert.
- [ ] Bildschirm sperren während des Flugs → entsperren: kein schwarzes Bild (WebGL-Kontextverlust wird abgefangen).
- [ ] Mehrere Flüge nacheinander starten/beenden (10×): keine zunehmende Ruckelei.
- [ ] Crash Lab „Zerbrechen in der Luft“ und „Überschlag“ auf Ultra: Trümmer, Rauch, Feuer ohne Einbruch unter 30 fps.

## 6. Inhalte stichprobenartig
- [ ] Flugschule Lektion 1 (Rollen) und 8 (Landung) einmal komplett fliegen → Ergebnis mit Sternen.
- [ ] Herausforderung „Trägerlandung“: Haken-Taste, Fangseil greift.
- [ ] Herausforderung „Löschflugzeug“: Wasser aufnehmen, Feuer sichtbar, Abwurf zählt.
- [ ] Karriere: Auftrag fliegen, Geld wird gutgeschrieben, Basis wechselt.
- [ ] Fotomodus: Aufnehmen → iPad-Teilen-Dialog erscheint, Foto lässt sich in „Fotos“ sichern.
- [ ] Gamepad (falls vorhanden, z. B. Xbox/PS-Controller per Bluetooth): Sticks und Tasten.
- [ ] Bluetooth-Tastatur: Tastenbelegung laut README.

## 7. Speicher & Daten
- [ ] Einstellungen → Spielstand exportieren → Datei in „Dateien“ sichern; Import auf dem Gerät funktioniert.
- [ ] Einstellungen → Safari → Erweitert → Website-Daten: Größe von Skylite notieren (erwartet ~3–10 MB plus Spielstände).
