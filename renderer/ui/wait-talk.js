// What JARVIS says while the user waits for an answer. Pure (timers are injected), for tests.
//   no answer after 5 s  → "สักครู่นะครับ"
//   no answer after 15 s → "ขออีกแปปนะครับ ผมขอเวลาคิดเพิ่มอีกหน่อย"
//   the answer finally comes after either of those → it starts with "ขอโทษที่ทำให้รอนานนะครับ"

export const WAIT_LINES = [
  { at: 5000, text: 'สักครู่นะครับ' },
  { at: 15000, text: 'ขออีกแปปนะครับ ผมขอเวลาคิดเพิ่มอีกหน่อย' },
];
export const SORRY = 'ขอโทษที่ทำให้รอนานนะครับ';

export class WaitTalk {
  /** say(text): speak now. timers: { set(fn, ms) → id, clear(id) } (setTimeout by default). */
  constructor({ say, timers } = {}) {
    this.say = say || (() => {});
    this.t = timers || { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) };
    this.ids = [];
    this.waited = false; // a wait line was spoken this turn
    this.answered = true;
  }

  /** A turn starts: wait lines are armed until the first spoken answer. */
  start() {
    this.stop();
    this.answered = false;
    this.waited = false;
    for (const line of WAIT_LINES) {
      this.ids.push(this.t.set(() => {
        if (this.answered) return;
        this.waited = true;
        this.say(line.text);
      }, line.at));
    }
  }

  /** The first words of the answer are about to be spoken: returns the apology to say first ('' if none). */
  answer() {
    if (this.answered) return '';
    this.answered = true;
    this._clear();
    return this.waited ? SORRY : '';
  }

  /** The turn ended or was stopped: nothing more is said. */
  stop() {
    this.answered = true;
    this._clear();
  }

  _clear() {
    for (const id of this.ids) this.t.clear(id);
    this.ids = [];
  }
}
