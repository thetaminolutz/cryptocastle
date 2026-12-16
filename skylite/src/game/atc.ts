// Air traffic control: text radio with context-aware requests. Picks the runway in use
// from the wind, knows about circuit traffic, gives clearances, weather, vectors to the
// nearest field in an emergency and ILS vectors. Optional speech (on-device voices only).
import { AIRPORTS, runwayNames, type Airport } from '../world/airports';
import { AIRPORT_GEO } from '../world/terrain';
import { NAVAIDS, type NavSystem } from './nav';
import type { TrafficSystem } from './traffic';
import type { AircraftSim } from '../physics/aircraft';
import type { WeatherParams } from '../world/weather';
import { L, lang, type Txt } from '../core/i18n';

const D2R = Math.PI / 180, FT = 0.3048;
const tx = (en: string, de: string): Txt => ({ en, de });
const hdg3 = (r: number) => String(Math.round(((r / D2R) % 360 + 360) % 360) || 360).padStart(3, '0');

export interface AtcMsg { t: number; from: 'atc' | 'you'; text: string; station: string }
export interface AtcRequest { id: string; label: string }

export interface AtcCtx { sim: AircraftSim; nav: NavSystem; traffic: TrafficSystem | null; weather: WeatherParams; callsign: string; time: number }

/** has a control tower (otherwise it is "traffic" / unicom) */
const towered = (ap: Airport) => !!ap.tower || ap.type === 'international' || ap.carrier === true;

export class Atc {
  log: AtcMsg[] = [];
  voice = false;
  onMessage: (m: AtcMsg) => void = () => {};
  private cleared: { takeoff: string | null; landing: string | null } = { takeoff: null, landing: null };
  private wasOnGround = true;
  private squawk = '';
  private lastNearest = '';

  nearest(c: AtcCtx): { ap: Airport; dist: number; elev: number } {
    let best = AIRPORTS[0], bd = Infinity;
    for (const ap of AIRPORTS) { const d = Math.hypot(ap.x - c.sim.pos.x, ap.z - c.sim.pos.z); if (d < bd) { bd = d; best = ap; } }
    return { ap: best, dist: bd, elev: AIRPORT_GEO.find((g) => g.ap === best)!.elev };
  }

  /** runway in use: the end with the most headwind */
  activeRunway(ap: Airport, w: WeatherParams): { idx: number; end: 0 | 1; name: string; hdg: number } {
    let best = { idx: 0, end: 0 as 0 | 1, score: -Infinity };
    ap.runways.forEach((rw, i) => {
      for (const end of [0, 1] as const) {
        const h = (rw.heading + (end ? 180 : 0)) * D2R;
        const head = Math.cos(h - w.windDir * D2R) * w.windSpeed + rw.length / 10000 + (rw.ils ? 0.01 : 0);
        if (head > best.score) best = { idx: i, end, score: head };
      }
    });
    const h = (ap.runways[best.idx].heading + (best.end ? 180 : 0)) * D2R;
    return { idx: best.idx, end: best.end, name: runwayNames(ap, best.idx)[best.end], hdg: h };
  }

  private wind(w: WeatherParams): string {
    return w.windSpeed < 2 ? L(tx('wind calm', 'Wind still')) : `${L(tx('wind', 'Wind'))} ${hdg3(w.windDir * D2R)} ${L(tx('at', 'mit'))} ${Math.round(w.windSpeed)}${w.gusts > 3 ? ` ${L(tx('gusting', 'Böen'))} ${Math.round(w.windSpeed + w.gusts)}` : ''}`;
  }

  private station(ap: Airport): string { return ap.carrier ? `${ap.name.split(' (')[0]}` : `${ap.name} ${towered(ap) ? L(tx('Tower', 'Turm')) : L(tx('Traffic', 'Verkehr'))}`; }

  private say(c: AtcCtx, from: 'atc' | 'you', text: string, station: string): void {
    const m: AtcMsg = { t: c.time, from, text, station };
    this.log.push(m);
    if (this.log.length > 60) this.log.shift();
    this.onMessage(m);
    if (from === 'atc' && this.voice && typeof speechSynthesis !== 'undefined') {
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = lang() === 'de' ? 'de-DE' : 'en-US';
        u.rate = 1.1;
        speechSynthesis.cancel();
        speechSynthesis.speak(u);
      } catch { /* no voices */ }
    }
  }

  requests(c: AtcCtx): AtcRequest[] {
    const tel = c.sim.tel, n = this.nearest(c);
    const out: AtcRequest[] = [];
    const ground = tel.onGround || tel.agl < 5;
    if (ground && n.dist < 4000) {
      out.push({ id: 'taxi', label: L(tx('Request taxi', 'Rollfreigabe anfordern')) });
      out.push({ id: 'takeoff', label: L(tx('Ready for departure', 'Abflugbereit')) });
    }
    if (!ground && n.dist < 25000) {
      out.push({ id: 'landing', label: `${L(tx('Request landing', 'Landung anfordern'))} ${n.ap.id}` });
      if (NAVAIDS.some((x) => x.airport === n.ap.id && x.kind === 'ILS')) out.push({ id: 'ils', label: `${L(tx('Request ILS', 'ILS anfordern'))} ${n.ap.id}` });
      out.push({ id: 'final', label: L(tx('Report final', 'Endanflug melden')) });
    }
    out.push({ id: 'weather', label: L(tx('Weather (ATIS)', 'Wetter (ATIS)')) });
    if (!ground) out.push({ id: 'following', label: L(tx('Flight following', 'Radarbegleitung')) });
    if (!ground) out.push({ id: 'emergency', label: L(tx('Declare emergency', 'Notfall erklären')) });
    return out;
  }

  request(id: string, c: AtcCtx): void {
    const n = this.nearest(c), ap = n.ap, w = c.weather, cs = c.callsign;
    const st = this.station(ap);
    const rw = this.activeRunway(ap, w);
    const qnh = `QNH ${Math.round(w.qnh)}`;
    const you = (t: Txt) => this.say(c, 'you', `${st}, ${cs}, ${L(t)}`, st);
    const atc = (t: string) => setTimeout(() => this.say(c, 'atc', `${cs}, ${t}`, st), 900);
    const tel = c.sim.tel;
    switch (id) {
      case 'taxi':
        you(tx('request taxi', 'erbitte Rollfreigabe'));
        atc(L(tx(`taxi to holding point runway ${rw.name}, ${qnh}`, `rollen Sie zum Rollhalt Piste ${rw.name}, ${qnh}`)));
        break;
      case 'takeoff': {
        you(tx(`ready for departure runway ${rw.name}`, `abflugbereit Piste ${rw.name}`));
        const onFinal = c.traffic?.inPattern(ap.id).some((t) => {
          const d = Math.hypot(t.x - ap.x, t.z - ap.z);
          return d < 3500 && t.y - n.elev < 200 && t.y - n.elev > 3 && t.vy < 0;
        });
        if (onFinal) atc(L(tx(`hold short runway ${rw.name}, traffic on short final`, `halten Sie vor Piste ${rw.name}, Verkehr im kurzen Endanflug`)));
        else { atc(L(tx(`runway ${rw.name}, ${this.wind(w)}, cleared for takeoff`, `Piste ${rw.name}, ${this.wind(w)}, Start frei`))); this.cleared.takeoff = ap.id; }
        break;
      }
      case 'landing': {
        you(tx(`${Math.round(n.dist / 1000)} km out, request landing`, `${Math.round(n.dist / 1000)} km entfernt, erbitte Landung`));
        const num = (c.traffic?.inPattern(ap.id).length ?? 0) + 1;
        const side = L(tx('left', 'linken'));
        atc(L(tx(`join ${side} downwind runway ${rw.name}, ${qnh}, number ${num}, report final`, `fliegen Sie in den ${side} Gegenanflug Piste ${rw.name}, ${qnh}, Nummer ${num}, melden Sie Endanflug`)));
        break;
      }
      case 'final': {
        you(tx(`final runway ${rw.name}`, `Endanflug Piste ${rw.name}`));
        atc(L(tx(`runway ${rw.name}, ${this.wind(w)}, cleared to land`, `Piste ${rw.name}, ${this.wind(w)}, Landung frei`)));
        this.cleared.landing = ap.id;
        break;
      }
      case 'ils': {
        const ils = NAVAIDS.find((x) => x.airport === ap.id && x.kind === 'ILS' && Math.abs(Math.atan2(Math.sin(x.course! - rw.hdg), Math.cos(x.course! - rw.hdg))) < 0.1)
          ?? NAVAIDS.find((x) => x.airport === ap.id && x.kind === 'ILS')!;
        // vector to a point 12 km out on the extended centreline, then a 30° intercept
        const ix = ils.x - Math.sin(ils.course!) * 12000 - (ils.x - ap.x) * 0, iz = ils.z + Math.cos(ils.course!) * 12000;
        const brg = Math.atan2(ix - c.sim.pos.x, -(iz - c.sim.pos.z));
        const alt = Math.round((n.elev / FT + 2500) / 100) * 100;
        you(tx(`request ILS runway ${rw.name}`, `erbitte ILS Piste ${rw.name}`));
        atc(L(tx(`fly heading ${hdg3(brg)}, descend ${alt} ft, ${qnh}, cleared ILS approach, localizer ${ils.freq.toFixed(2)}`, `fliegen Sie Steuerkurs ${hdg3(brg)}, sinken Sie auf ${alt} ft, ${qnh}, ILS-Anflug frei, Landekurs ${ils.freq.toFixed(2)}`)));
        setTimeout(() => { c.nav.tune(ils); }, 900);
        break;
      }
      case 'weather': {
        const vis = w.fog > 0.5 ? '0.8 km' : w.rain > 0.3 || w.snow > 0.3 ? '5 km' : '10 km+';
        const cloud = w.clouds < 0.15 ? L(tx('sky clear', 'wolkenlos')) : `${w.clouds > 0.8 ? 'OVC' : w.clouds > 0.5 ? 'BKN' : w.clouds > 0.3 ? 'SCT' : 'FEW'} ${Math.round(w.cloudBase / FT / 100) * 100} ft`;
        you(tx('request weather', 'erbitte Wetter'));
        setTimeout(() => this.say(c, 'atc', `${ap.name} ${L(tx('information', 'Information'))}: ${L(tx('runway', 'Piste'))} ${rw.name}, ${this.wind(w)}, ${L(tx('visibility', 'Sicht'))} ${vis}, ${cloud}, ${Math.round(w.tempC)} °C, ${qnh}${w.storm > 0.3 ? ', ' + L(tx('thunderstorms in the area', 'Gewitter in der Umgebung')) : ''}`, st), 900);
        break;
      }
      case 'following': {
        this.squawk = this.squawk || String(1000 + Math.floor(Math.random() * 6000)).replace(/[89]/g, '7');
        const brg = Math.atan2(c.sim.pos.x - ap.x, -(c.sim.pos.z - ap.z));
        const dir = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((brg / D2R + 360) % 360) / 45) % 8];
        you(tx('request flight following', 'erbitte Radarbegleitung'));
        setTimeout(() => this.say(c, 'atc', `${cs}, ${L(tx('radar contact', 'Radarkontakt'))}, ${Math.round(n.dist / 1000)} km ${dir} ${ap.name}, ${Math.round(tel.alt / FT / 100) * 100} ft, squawk ${this.squawk}`, L(tx('Skylite Radar', 'Skylite Radar'))), 900);
        break;
      }
      case 'emergency': {
        // nearest field with a usable runway
        const brg = Math.atan2(ap.x - c.sim.pos.x, -(ap.z - c.sim.pos.z));
        this.say(c, 'you', `MAYDAY MAYDAY MAYDAY, ${cs}`, L(tx('Skylite Radar', 'Skylite Radar')));
        setTimeout(() => this.say(c, 'atc', `${cs}, ${L(tx('roger MAYDAY', 'MAYDAY verstanden'))}. ${L(tx('Nearest field', 'Nächster Platz'))} ${ap.name}, ${L(tx('heading', 'Steuerkurs'))} ${hdg3(brg)}, ${(n.dist / 1000).toFixed(0)} km, ${L(tx('runway', 'Piste'))} ${rw.name}, ${this.wind(w)}. ${L(tx('Emergency services are standing by', 'Rettungskräfte stehen bereit'))}.`, L(tx('Skylite Radar', 'Skylite Radar'))), 900);
        break;
      }
    }
  }

  /** automatic calls: takeoff/landing without clearance, frequency changes */
  update(c: AtcCtx): void {
    const tel = c.sim.tel, n = this.nearest(c);
    const ground = tel.onGround;
    if (this.wasOnGround && !ground && tel.agl > 20) {
      if (n.dist < 4000 && towered(n.ap) && this.cleared.takeoff !== n.ap.id) this.say(c, 'atc', `${c.callsign}, ${L(tx('you departed without a takeoff clearance — contact tower next time', 'Sie sind ohne Startfreigabe gestartet — bitte künftig den Turm rufen'))}`, this.station(n.ap));
      else if (n.dist < 4000 && towered(n.ap)) this.say(c, 'atc', `${c.callsign}, ${L(tx('contact Skylite Radar, good day', 'rufen Sie Skylite Radar, guten Tag'))}`, this.station(n.ap));
      this.cleared.takeoff = null;
      this.wasOnGround = false;
    } else if (!this.wasOnGround && ground && tel.gs < 30) {
      this.wasOnGround = true;
      if (n.dist < 4000) {
        if (towered(n.ap) && this.cleared.landing !== n.ap.id) this.say(c, 'atc', `${c.callsign}, ${L(tx('landed without clearance — please call tower on final', 'ohne Freigabe gelandet — bitte im Endanflug den Turm rufen'))}`, this.station(n.ap));
        else this.say(c, 'atc', `${c.callsign}, ${L(tx(`welcome to ${n.ap.name}, vacate the runway when able`, `willkommen in ${n.ap.name}, verlassen Sie die Piste, sobald möglich`))}`, this.station(n.ap));
      }
      this.cleared.landing = null;
    }
    if (!ground && n.dist < 12000 && n.ap.id !== this.lastNearest) this.lastNearest = n.ap.id;
  }
}
