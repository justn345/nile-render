// Nile Motion player runtime (same code the app's preview uses). Generated from src/lib/runtime.ts.
(function () {
  var post = function (m) { m.__nile = 1; try { parent.postMessage(m, "*"); } catch (e) {} };
  var tl = null, root = null, clips = [], dur = 0, t = 0, playing = false, rate = 1, lastTs = 0, sentAt = 0;
  window.addEventListener("error", function (e) { post({ type: "error", message: String(e.message || "Script error") }); });

  function num(v, d) { var n = parseFloat(v); return isFinite(n) ? n : d; }

  function show(time) {
    for (var i = 0; i < clips.length; i++) {
      var c = clips[i];
      var on = time >= c.s && time < c.s + c.d;
      if (c.on !== on) { c.el.style.visibility = on ? "" : "hidden"; c.on = on; }
    }
  }

  var media = [];
  function syncMedia(force) {
    for (var i = 0; i < media.length; i++) {
      var m = media[i], local = t - m.s, inside = local >= 0 && local < m.d;
      if (!inside) { if (!m.el.paused) m.el.pause(); continue; }
      if (force || Math.abs(m.el.currentTime - local) > 0.25) { try { m.el.currentTime = local; } catch (e) {} }
      if (playing && m.el.paused) { var p = m.el.play(); if (p && p.catch) p.catch(function () {}); }
      if (!playing && !m.el.paused) m.el.pause();
    }
  }

  function seek(time) {
    t = Math.max(0, Math.min(time, Math.max(0, dur - 1 / 120)));
    show(t);
    if (tl) tl.seek(t, false);
  }
  window.__nileSeek = function (time) { seek(time); return t; };

  function frame(ts) {
    if (!playing) return;
    if (!lastTs) lastTs = ts;
    var dt = (ts - lastTs) / 1000; lastTs = ts;
    var next = t + dt * rate;
    if (next >= dur - 1 / 120) { seek(dur); playing = false; syncMedia(true); post({ type: "time", time: t }); post({ type: "ended" }); return; }
    seek(next);
    syncMedia(false);
    if (ts - sentAt > 50) { sentAt = ts; post({ type: "time", time: t }); }
    requestAnimationFrame(frame);
  }

  function setup() {
    root = document.querySelector('[data-composition-id="main"]');
    tl = (window.__timelines || {})["main"] || null;
    if (!root) { post({ type: "error", message: "No root element with data-composition-id=main." }); return; }
    if (!tl) { post({ type: "error", message: "The animation timeline never registered." }); }
    dur = num(root.getAttribute("data-duration"), tl ? tl.duration() : 0);
    var list = document.querySelectorAll(".clip");
    clips = [];
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el === root) continue;
      var s = num(el.getAttribute("data-start"), 0);
      var d = num(el.getAttribute("data-duration"), dur - s);
      clips.push({ el: el, s: s, d: d, on: null });
    }
    var ms = document.querySelectorAll("audio, video");
    media = [];
    for (var j = 0; j < ms.length; j++) {
      var me = ms[j];
      me.preload = "auto";
      var vol = num(me.getAttribute("data-volume"), 1);
      me.volume = Math.max(0, Math.min(1, vol));
      var ms0 = num(me.getAttribute("data-start"), 0);
      media.push({ el: me, s: ms0, d: num(me.getAttribute("data-duration"), dur - ms0) });
    }
    seek(0);
    post({ type: "ready", duration: dur, width: num(root.getAttribute("data-width"), 1920), height: num(root.getAttribute("data-height"), 1080) });
  }

  window.addEventListener("message", function (e) {
    var m = e.data || {};
    if (!m.__nile) return;
    if (m.type === "play") { if (t >= dur - 0.05) seek(0); playing = true; lastTs = 0; syncMedia(true); requestAnimationFrame(frame); }
    else if (m.type === "pause") { playing = false; syncMedia(true); post({ type: "time", time: t }); }
    else if (m.type === "seek") { seek(num(m.time, 0)); syncMedia(true); post({ type: "time", time: t }); }
    else if (m.type === "rate") { rate = num(m.rate, 1); for (var k = 0; k < media.length; k++) media[k].el.playbackRate = rate; }
  });

  var tries = 0;
  function wait() {
    var ready = (window.__timelines || {})["main"] && document.fonts && document.fonts.status === "loaded" && !(window.__nile3dPending > 0);
    if (ready || tries++ > (window.__nile3dPending > 0 ? 400 : 40)) { setup(); } else { setTimeout(wait, 75); }
  }
  if (document.readyState === "complete") wait(); else window.addEventListener("load", wait);
})();
