// English / German strings.
import type { Settings } from './settings';

const EN = {
  title: 'Skylite', subtitle: 'Flight Simulator',
  freeFlight: 'Free flight', flightSchool: 'Flight school', career: 'Career', challenges: 'Challenges', crashLab: 'Crash lab', daily: 'Daily challenge',
  hangar: 'Hangar & paint shop', logbook: 'Logbook', settings: 'Settings', resume: 'Resume last flight', comingSoon: 'Coming in a later build',
  aircraft: 'Aircraft', airport: 'Airport', start: 'Start position', weather: 'Weather', time: 'Time of day', fuel: 'Fuel', fly: 'Fly!', back: 'Back',
  startRunway: 'On the runway', startAir: 'In the air', startFinal: 'On final approach', startApron: 'At the gate / apron',
  offlineReady: 'Ready for offline flight', offlineDownload: 'Download for offline flight', offlineDownloading: 'Downloading…', offlineVerifying: 'Verifying files…',
  offlineFailed: 'Download failed — check your connection and retry', offlineNotInstalled: 'Tip: add Skylite to your Home Screen first, then download inside the installed app.',
  updateReady: 'An update is ready. It will be installed the next time you start Skylite.', restartNow: 'Restart now', retry: 'Retry',
  preset: 'Graphics', battery: 'Battery saver (30 fps)', assists: 'Assists', units: 'Units', language: 'Language', hud: 'HUD', colorblind: 'Colour-blind mode',
  textSize: 'Text size', reducedShake: 'Reduced camera shake', leftHanded: 'Left-handed controls', sensitivity: 'Stick sensitivity', curve: 'Stick curve',
  tilt: 'Tilt steering', calibrate: 'Calibrate', volume: 'Volume', debug: 'Debug overlay', exportSave: 'Export save file', importSave: 'Import save file',
  easy: 'Easy', realistic: 'Realistic', expert: 'Expert', aviation: 'Aviation (kt, ft)', metric: 'Metric (km/h, m)', full: 'Full', minimal: 'Minimal', off: 'Off',
  low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra',
  paused: 'Paused', menu: 'Main menu', restart: 'Restart', camera: 'Camera', view: 'View',
  brakes: 'BRAKES', flaps: 'FLAPS', gear: 'GEAR', trim: 'TRIM', engine: 'ENGINE', throttle: 'THR', rudder: 'RUDDER', spoilers: 'SPLR',
  stall: 'STALL', overspeed: 'OVERSPEED', pullUp: 'PULL UP', bankAngle: 'BANK ANGLE', gearWarn: 'GEAR', fire: 'ENGINE FIRE', terrain: 'TERRAIN',
  loading: 'Preparing the world…', tapToStart: 'Tap to start', engineStart: 'Starting engine…', parkingBrake: 'PARK BRK',
  layoutEdit: 'Edit control layout', layoutDone: 'Done', layoutReset: 'Reset layout',
  crashed: 'CRASH', gearFixed: 'Fixed landing gear', gearSquat: 'Gear lever locked on the ground', noAutopilot: 'This aircraft has no autopilot', noEngine: 'No engine',
  resumeFlight: 'Resume', checklist: 'Checklists', tablet: 'Tablet', nearest: 'Nearest airfields', wind: 'Wind', visibility: 'Visibility',
  fuelWeight: 'Fuel & weight', mass: 'Mass', speedsTitle: 'Speeds', bestGlide: 'best glide', nothingToRewind: 'Nothing to rewind yet',
  butter: 'butter!', smooth: 'smooth', firm: 'firm', hard: 'hard landing', touchdown: 'Touchdown',
  install: 'Install', installHint: 'In Safari tap Share → Add to Home Screen, then open Skylite from the Home Screen.', version: 'Version',
  daytime: 'Day', dawn: 'Dawn', dusk: 'Dusk', night: 'Night', fuelFull: 'Full', fuelHalf: 'Half', fuelQuarter: 'Quarter',
  wClear: 'Clear', wScattered: 'Scattered clouds', wOvercast: 'Overcast', wRain: 'Rain', wStorm: 'Thunderstorm', wFog: 'Fog', wSnow: 'Snow', wCrosswind: 'Strong crosswind',
  runway: 'Runway', storage: 'Storage', persisted: 'Protected from automatic deletion', notPersisted: 'Storage not protected (Safari may clear it if unused for weeks)',
  offlineSize: 'Download size', checkUpdate: 'Check for updates', upToDate: 'Up to date', soundHint: 'Tap anywhere to enable sound',
  controlsTitle: 'Controls', graphicsTitle: 'Graphics', displayTitle: 'Display', dataTitle: 'Data & offline', saved: 'Saved', imported: 'Imported', noResume: 'No saved flight',
  aircraftTrainer: 'Single-engine trainer', aircraftGlider: 'High-performance glider'
};
type Dict = typeof EN;
const DE: Dict = {
  title: 'Skylite', subtitle: 'Flugsimulator',
  freeFlight: 'Freier Flug', flightSchool: 'Flugschule', career: 'Karriere', challenges: 'Herausforderungen', crashLab: 'Crash-Labor', daily: 'Tägliche Herausforderung',
  hangar: 'Hangar & Lackiererei', logbook: 'Flugbuch', settings: 'Einstellungen', resume: 'Letzten Flug fortsetzen', comingSoon: 'Kommt in einer späteren Version',
  aircraft: 'Flugzeug', airport: 'Flugplatz', start: 'Startposition', weather: 'Wetter', time: 'Tageszeit', fuel: 'Treibstoff', fly: 'Fliegen!', back: 'Zurück',
  startRunway: 'Auf der Piste', startAir: 'In der Luft', startFinal: 'Im Endanflug', startApron: 'Am Gate / Vorfeld',
  offlineReady: 'Bereit für Offline-Flug', offlineDownload: 'Für Offline-Flug herunterladen', offlineDownloading: 'Lade herunter…', offlineVerifying: 'Prüfe Dateien…',
  offlineFailed: 'Download fehlgeschlagen – Verbindung prüfen und erneut versuchen', offlineNotInstalled: 'Tipp: Skylite zuerst zum Home-Bildschirm hinzufügen und in der installierten App herunterladen.',
  updateReady: 'Ein Update ist bereit. Es wird beim nächsten Start von Skylite installiert.', restartNow: 'Jetzt neu starten', retry: 'Erneut versuchen',
  preset: 'Grafik', battery: 'Akku sparen (30 fps)', assists: 'Hilfen', units: 'Einheiten', language: 'Sprache', hud: 'HUD', colorblind: 'Farbenblind-Modus',
  textSize: 'Textgröße', reducedShake: 'Weniger Kamerawackeln', leftHanded: 'Linkshänder-Steuerung', sensitivity: 'Knüppel-Empfindlichkeit', curve: 'Knüppel-Kurve',
  tilt: 'Neigungssteuerung', calibrate: 'Kalibrieren', volume: 'Lautstärke', debug: 'Debug-Anzeige', exportSave: 'Spielstand exportieren', importSave: 'Spielstand importieren',
  easy: 'Einfach', realistic: 'Realistisch', expert: 'Experte', aviation: 'Luftfahrt (kt, ft)', metric: 'Metrisch (km/h, m)', full: 'Voll', minimal: 'Minimal', off: 'Aus',
  low: 'Niedrig', medium: 'Mittel', high: 'Hoch', ultra: 'Ultra',
  paused: 'Pause', menu: 'Hauptmenü', restart: 'Neustart', camera: 'Kamera', view: 'Ansicht',
  brakes: 'BREMSE', flaps: 'KLAPPEN', gear: 'FAHRWERK', trim: 'TRIMM', engine: 'TRIEBWERK', throttle: 'GAS', rudder: 'SEITENRUDER', spoilers: 'STÖRKL',
  stall: 'STRÖMUNGSABRISS', overspeed: 'ÜBERGESCHWINDIGKEIT', pullUp: 'PULL UP', bankAngle: 'BANK ANGLE', gearWarn: 'FAHRWERK', fire: 'TRIEBWERKSBRAND', terrain: 'TERRAIN',
  loading: 'Welt wird vorbereitet…', tapToStart: 'Zum Starten tippen', engineStart: 'Triebwerk startet…', parkingBrake: 'PARKBREMSE',
  layoutEdit: 'Steuerung anordnen', layoutDone: 'Fertig', layoutReset: 'Zurücksetzen',
  crashed: 'ABSTURZ', gearFixed: 'Festes Fahrwerk', gearSquat: 'Fahrwerkshebel am Boden gesperrt', noAutopilot: 'Dieses Flugzeug hat keinen Autopiloten', noEngine: 'Kein Triebwerk',
  resumeFlight: 'Weiter', checklist: 'Checklisten', tablet: 'Tablet', nearest: 'Nächste Flugplätze', wind: 'Wind', visibility: 'Sicht',
  fuelWeight: 'Treibstoff & Gewicht', mass: 'Masse', speedsTitle: 'Geschwindigkeiten', bestGlide: 'bestes Gleiten', nothingToRewind: 'Noch nichts zum Zurückspulen',
  butter: 'butterweich!', smooth: 'sanft', firm: 'fest', hard: 'harte Landung', touchdown: 'Aufsetzen',
  install: 'Installieren', installHint: 'In Safari auf Teilen → Zum Home-Bildschirm tippen und Skylite dann vom Home-Bildschirm öffnen.', version: 'Version',
  daytime: 'Tag', dawn: 'Morgendämmerung', dusk: 'Abenddämmerung', night: 'Nacht', fuelFull: 'Voll', fuelHalf: 'Halb', fuelQuarter: 'Viertel',
  wClear: 'Klar', wScattered: 'Aufgelockert', wOvercast: 'Bedeckt', wRain: 'Regen', wStorm: 'Gewitter', wFog: 'Nebel', wSnow: 'Schnee', wCrosswind: 'Starker Seitenwind',
  runway: 'Piste', storage: 'Speicher', persisted: 'Vor automatischem Löschen geschützt', notPersisted: 'Speicher nicht geschützt (Safari löscht ihn evtl. nach Wochen ohne Nutzung)',
  offlineSize: 'Downloadgröße', checkUpdate: 'Nach Updates suchen', upToDate: 'Aktuell', soundHint: 'Tippen, um den Ton zu aktivieren',
  controlsTitle: 'Steuerung', graphicsTitle: 'Grafik', displayTitle: 'Anzeige', dataTitle: 'Daten & Offline', saved: 'Gespeichert', imported: 'Importiert', noResume: 'Kein gespeicherter Flug',
  aircraftTrainer: 'Einmotoriger Schulflieger', aircraftGlider: 'Hochleistungs-Segelflugzeug'
};

let current: Dict = EN;
export function setLang(s: Settings): void { current = s.lang === 'de' ? DE : EN; }
export function t(k: keyof Dict): string { return current[k] ?? EN[k] ?? k; }
export type TKey = keyof Dict;
