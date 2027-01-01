/* "Später" in der großen Meldung "Neue Version verfügbar": Der Farbverlauf zieht sich als weicher Farbklecks samt Text
   nach unten in den kleinen Hinweis zurück. Die Meldung wird dafür einmal nachgezeichnet und mit WebGL verformt.
   VD.updateSuck(big, bar) gibt true zurück, wenn der Effekt läuft (big kann dann sofort weg), sonst false. */
(function () {
  const VD = (window.VD = window.VD || {});
  const MS = 750;   // so lange zieht sich die Farbe zurück; der kleine Hinweis schwingt danach noch kurz aus

  const VERT = `#version 300 es
void main() { vec2 v = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(v * 2. - 1., 0., 1.); }`;
  /* T = Bild der Meldung, R = Größe, P = Mitte des kleinen Hinweises, B = halbe Breite des Trichters unten, q = Fortschritt 0 bis 1 */
  const FRAG = `#version 300 es
precision highp float;
uniform sampler2D T; uniform vec2 R, P; uniform float q, B; out vec4 o;
float inOut(float t) { return t < .5 ? 4. * t * t * t : 1. - pow(-2. * t + 2., 3.) / 2.; }
void main() {
  vec2 px = vec2(gl_FragCoord.x, R.y - gl_FragCoord.y);
  float narrow = inOut(clamp(q / .58, 0., 1.)), down = pow(clamp((q - .2) / .76, 0., 1.), 2.), soft = smoothstep(0., .3, q);
  float y = clamp(px.y / P.y, 0., 1.), f = y * y * (3. - 2. * y) * narrow;
  float wide = R.x < R.y ? 1.75 : 1.45, over = (wide - 1.) * .5 * R.x;   // Klecks breiter als der Schirm, damit er rund bleibt und Text und Patch Notes umschließt
  float l = mix(-over, P.x - B, f), r = mix(R.x + over, P.x + B, f);
  vec2 u = vec2((px.x - l) / (r - l), (px.y - down * P.y) / mix(R.y, P.y * 1.04, narrow));
  vec4 c = texture(T, clamp(vec2((u.x - .5) * wide + .5, u.y), 0., 1.));
  vec2 k = (u - .5) * 2.;
  k.y *= mix(1., .78, soft);
  float a = mix(c.a, min(1., c.a * 1.25) * (1. - smoothstep(.66, 1., length(k))), soft);
  a *= mix(1., 1. - smoothstep(P.y, P.y + 6., px.y), smoothstep(.15, .45, q));   // nichts unter dem kleinen Hinweis
  o = c.a > .001 ? vec4(c.rgb / c.a * a, a) : vec4(0.);
}`;

  /* Die Meldung so nachzeichnen, wie sie gerade zu sehen ist (auch mitten im Einblenden) */
  function picture(big, W, H, D) {
    const pic = VD.h('canvas', { width: Math.round(W * D), height: Math.round(H * D) });
    const c = pic.getContext('2d');
    const cs = getComputedStyle(big), val = (n) => cs.getPropertyValue(n).trim(), shown = Number(cs.opacity);
    c.scale(D, D);
    c.globalAlpha = shown;
    c.save();
    c.translate(W / 2, H / 2);
    c.scale(parseFloat(val('--upd-rx')) / 100 * W, parseFloat(val('--upd-ry')) / 100 * H);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    [['a', 0.98, 0], ['b', 0.95, 0.45], ['c', 0.66, 0.74], ['d', 0.12, 1]].forEach(([k, a, at]) => g.addColorStop(at, `rgba(${val('--upd-' + k)}, ${a})`));
    c.fillStyle = g;
    c.fillRect(-100, -100, 200, 200);
    c.restore();

    /* Patch Notes: Kasten, dann Trennlinie, Punkte und Text, soweit sie im Kasten gerade zu sehen sind */
    const box = big.querySelector('.pn-box'), list = box && box.querySelector('.pn-list'), view = list && list.getBoundingClientRect(), fade = box ? shown * Number(getComputedStyle(box).opacity) : 0;
    const round = (el, s, inset = 0) => { const b = el.getBoundingClientRect(); c.beginPath(); c.roundRect(b.left + inset, b.top + inset, b.width - 2 * inset, b.height - 2 * inset, Math.min(parseFloat(s.borderTopLeftRadius) || 0, b.height / 2)); };
    const seen = (y) => fade * (box.classList.contains('more') ? VD.clamp((view.bottom - y) / 42, 0, 1) : 1);   // unten blendet die Liste aus, solange sie weitergeht
    if (box) {
      const s = getComputedStyle(box), w = parseFloat(s.borderTopWidth);
      c.globalAlpha = fade;
      round(box, s); c.fillStyle = s.backgroundColor; c.fill();
      round(box, s, w / 2); c.lineWidth = w; c.strokeStyle = s.borderTopColor; c.stroke();
    }
    big.querySelectorAll('h2, p, button, .pn-box :is(h3, hr, i, b, span)').forEach((el) => {
      if (el.closest('details:not([open]) > :not(summary)')) return;   // zugeklappt
      const s = getComputedStyle(el), node = el.firstChild, listed = !!list && list.contains(el);
      c.save();
      if (listed) { c.beginPath(); c.rect(view.left, view.top, view.width, view.height); c.clip(); }
      c.globalAlpha = box && box.contains(el) ? fade : shown * Number(s.opacity);
      if (!node) { c.globalAlpha = seen(el.getBoundingClientRect().top); round(el, s); c.fillStyle = s.backgroundColor; c.fill(); c.restore(); return; }
      if (el.classList.contains('primary')) {
        const b = el.getBoundingClientRect();
        const pill = (x, y, w, h, color) => { c.beginPath(); c.roundRect(x, y, w, h, h / 2); c.fillStyle = color; c.fill(); };
        pill(b.left, b.top, b.width, b.height + 4, s.borderTopColor);
        pill(b.left + 2, b.top + 2, b.width - 4, b.height - 4, s.backgroundColor);
      }
      c.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      c.fillStyle = s.color;
      const lines = [], range = document.createRange();   // Wörter nach Zeilen sammeln, damit der Umbruch derselbe ist
      for (const m of node.data.matchAll(/\S+/g)) {
        range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
        const b = range.getBoundingClientRect(), last = lines[lines.length - 1];
        if (last && Math.abs(last.y - b.top) < 4) last.text += ' ' + m[0];
        else lines.push({ text: m[0], x: b.left, y: b.top, h: b.height });
      }
      lines.forEach((n) => {
        const t = c.measureText(n.text);
        if (listed) c.globalAlpha = seen(n.y + n.h / 2);
        c.fillText(n.text, n.x, n.y + (n.h + t.fontBoundingBoxAscent - t.fontBoundingBoxDescent) / 2);
      });
      c.restore();
    });
    return pic;
  }

  function renderer(cv, pic) {
    const gl = cv.getContext('webgl2');
    if (!gl) return null;
    const prog = gl.createProgram();
    [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]].forEach(([type, src]) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
    });
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pic);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { gl, at: (n) => gl.getUniformLocation(prog, n) };
  }

  /* Der kleine Hinweis erscheint, wird beim Schlucken etwas größer und leuchtet am Ende einmal auf */
  function swallow(bar) {
    const at = (offset, scale, more) => Object.assign({ offset, transform: `translateX(-50%) scale(${scale})`, easing: 'ease-in-out' }, more);
    bar.animate([at(0, 0.8, { opacity: 0, easing: 'ease-out' }), at(0.19, 1, { opacity: 1 }), at(0.3, 1), at(0.52, 1.07), at(0.75, 1), at(0.82, 1.035), at(0.91, 0.99), at(1, 1, { opacity: 1 })], { duration: MS * 1.18 });
    const ring = VD.theme.get() === 'light' ? '97, 64, 220' : '200, 186, 255';
    bar.animate([{ outline: `3px solid rgba(${ring}, .8)`, outlineOffset: '0px' }, { outline: `3px solid rgba(${ring}, 0)`, outlineOffset: '14px' }], { delay: MS * 0.86, duration: MS * 0.69 });
  }

  VD.updateSuck = (big, bar) => {
    if (VD.motion.reduced()) return false;
    try {
      const W = big.offsetWidth, H = big.offsetHeight;
      const D = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(4e6 / (W * H)));   // höchstens etwa 4 Millionen Bildpunkte
      const pic = picture(big, W, H, D);
      const cv = VD.h('canvas', { class: 'upd-suck', width: pic.width, height: pic.height, 'aria-hidden': 'true' });
      const R = renderer(cv, pic);
      if (!R) return false;
      const { gl } = R;
      bar.hidden = false;
      gl.uniform2f(R.at('R'), cv.width, cv.height);
      gl.uniform2f(R.at('P'), cv.width / 2, (bar.offsetTop + bar.offsetHeight / 2) * D);
      gl.uniform1f(R.at('B'), Math.min(bar.offsetWidth * 0.36, W * 0.24) * D);
      const q = R.at('q');
      const draw = (v) => { gl.uniform1f(q, v); gl.drawArrays(gl.TRIANGLES, 0, 3); };
      const blur = VD.h('div', { class: 'upd-blur' + (big.classList.contains('with-notes') ? ' with-notes' : ''), 'aria-hidden': 'true' });
      document.body.append(blur, cv);
      draw(0);
      blur.animate([{ backdropFilter: 'blur(16px)' }, { backdropFilter: 'blur(0px)' }], { duration: MS * 0.45, fill: 'forwards' }).onfinish = () => blur.remove();
      swallow(bar);
      let start = 0;
      const step = (now) => {
        start = start || now;
        const v = (now - start) / MS;
        if (v >= 1) { cv.remove(); gl.getExtension('WEBGL_lose_context')?.loseContext(); return; }
        if (v > 0.4) cv.style.pointerEvents = 'none';   // bis dahin fängt die Fläche einen Doppelklick auf "Später" ab
        draw(v);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      return true;
    } catch (e) { console.warn('Update-Effekt', e); return false; }
  };
})();
