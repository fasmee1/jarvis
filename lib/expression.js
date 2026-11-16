'use strict';
// Face and shape tags: Claude may write [[face:happy]] to show a feeling on the particle mask, and
// [[shape:pencil]] or [[shape:🚗]] to turn the particles into a picture while it explains.
// The tags are cut out of the stream before the text is shown or spoken; each one is handed on.
// Tags can arrive split across stream deltas ("[[fa" + "ce:happy]]"), so a possible tag start is held back.

const EXPRESSIONS = ['happy', 'thinking', 'surprised', 'nod', 'sad', 'curious', 'wink'];
const TAG = /\[\[\s*(face|shape)\s*:\s*([^\]\n]{1,24}?)\s*\]\]/gi;
// the unfinished start of a tag at the very end of the text
const PARTIAL = /^\[(\[\s*((f|fa|fac|s|sh|sha|shap)|((face|shape)\s*(:[^\]\n]{0,24}\]?)?))?)?$/i;
const MAX_TAG = 40;

/**
 * A shape name Claude may ask for: a library word (pencil, light-bulb) or a short emoji / text (✏️, 🚗, AI).
 * Returns the cleaned name, or null. Pure, for tests.
 */
function shapeName(v) {
  const s = String(v || '').trim();
  if (/^[a-z][a-z-]{0,23}$/i.test(s)) return s.toLowerCase();
  const chars = Array.from(s);
  if (!chars.length || chars.length > 8) return null;
  if (/[\s<>{}\[\]\\`"']/.test(s) || /[\u0000-\u001f]/.test(s)) return null;
  return s;
}

/** Remove every face / shape tag from finished text (e.g. the final result). */
function stripFaceTags(text) {
  return String(text || '').replace(TAG, '').replace(/[ \t]{2,}/g, ' ');
}

class FaceTagFilter {
  /** onFace(name): each known expression, in order; onShape(name): each valid shape. */
  constructor(onFace, onShape) {
    this.onFace = onFace || (() => {});
    this.onShape = onShape || (() => {});
    this.held = '';
  }

  /** Text in, clean text out (maybe shorter: a possible tag start waits for the next delta). */
  push(text) {
    let s = this.held + String(text || '');
    this.held = '';
    s = s.replace(TAG, (_m, kind, value) => {
      if (kind.toLowerCase() === 'face') {
        const n = value.trim().toLowerCase();
        if (EXPRESSIONS.includes(n)) this.onFace(n);
      } else {
        const n = shapeName(value);
        if (n) this.onShape(n);
      }
      return '';
    });
    const from = Math.max(0, s.length - MAX_TAG);
    for (let j = s.indexOf('[', from); j >= 0; j = s.indexOf('[', j + 1)) {
      if (PARTIAL.test(s.slice(j))) {
        this.held = s.slice(j);
        return s.slice(0, j);
      }
    }
    return s;
  }

  /** End of the message: whatever was held back is ordinary text. */
  end() {
    const s = this.held;
    this.held = '';
    return s;
  }
}

module.exports = { EXPRESSIONS, FaceTagFilter, stripFaceTags, shapeName };
