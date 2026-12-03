// ===== V2-R1 shared glue helpers. Node code = WF-17 render core + this file + one glue (render-cards / render-upcoming-story) =====
// Crests: allow-listed api-sports PNGs only, V1's transparent 1x1 PNG on any failure. JPEG: V1's quality loop. sha256 via crypto.
const crypto = require('crypto');
const TRANSPARENT = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const CREST_URL = /^https:\/\/media\.api-sports\.io\/football\/(teams|leagues)\/\d+\.png$/;
const safe = f => { try { return f(); } catch (e) { return null; } };
const all = n => safe(() => $(n).all().map(i => i.json).filter(r => r && Object.keys(r).length)) || [];
const errText = e => String(e && e.message || e).slice(0, 300);
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');

// Any failure -> transparent 1x1 PNG, which safeDecode turns into null (= no crest drawn). Each URL fetched once per run.
const crestCache = {};
const pngSize = buf => { try { if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }; } catch (e) {} return null; };
const crest = async url => {
  url = String(url || '');
  if (!(url in crestCache)) crestCache[url] = (async () => {
    let buf = null;
    if (CREST_URL.test(url)) { try { buf = Buffer.from(await this.helpers.httpRequest({ method: 'GET', url, encoding: 'arraybuffer', json: false, timeout: 10000 })); } catch (e) { buf = null; } }
    const size = buf ? pngSize(buf) : null;
    if (!buf || !size || size.w > 400 || size.h > 400) buf = Buffer.from(TRANSPARENT, 'base64');
    return safeDecode(buf);
  })();
  return crestCache[url];
};

// V1's quality loop: 92, -8 per step down to 70 while > 450 KB; > 500 KB is an error.
const encodeJpeg = cv => {
  let q = 92, jpg = encodeJPEG(cv.px, cv.W, cv.H, q);
  while (jpg.length > 450000 && q > 70) { q -= 8; jpg = encodeJPEG(cv.px, cv.W, cv.H, q); }
  if (jpg.length > 500000) throw new Error('JPEG too large ' + jpg.length);
  return Buffer.from(jpg);
};
