// Scend's pill and cursor for the website. The signs, sizes and words follow
// app/bar.html, app/bar.css, app/pill-step.js and app/cursor-theme.js. The
// pill takes the size of the face it shows, so it morphs like the app's.
(() => {
  const line = (d) => `<svg viewBox="0 0 22 22"><path d="${d}"/></svg>`;
  const signs = {
    web: '<svg viewBox="0 0 22 22"><circle cx="11" cy="11" r="8.6"/><path d="M2.4 11h17.2M11 2.4c5 5 5 12.2 0 17.2M11 2.4c-5 5-5 12.2 0 17.2"/></svg>',
    app: '<svg viewBox="0 0 22 22"><rect x="2.5" y="3.5" width="17" height="15" rx="2.6"/><path d="M2.5 8h17"/></svg>',
    point: line("M5 3.5l12.5 7.2-5.7 1.5-2.9 5.3Z"),
    keys: '<svg viewBox="0 0 22 22"><rect x="1.8" y="5" width="18.4" height="12" rx="2.6"/><path d="M5.5 9h.01M9.2 9h.01M12.9 9h.01M16.6 9h.01M7.5 13.2h7"/></svg>',
    wait: '<svg viewBox="0 0 22 22"><circle cx="11" cy="11" r="7"/><path d="M11 7v4l2.6 1.8"/></svg>',
    mic: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
    pen: '<svg class="pen" viewBox="0 0 22 22"><path pathLength="1" d="M1.5 17.6C3 12.6 5 12 4.9 15.2 4.8 18.6 7 17.6 8 15.2 8.8 13.4 10.2 13.8 9.9 15.8 9.7 17.6 11.4 17.8 13.4 16.6"/><path class="nib" d="M13.4 16.6 14.5 12.9 20.4 7a1.75 1.75 0 0 1 2.5 2.5L17.1 15.5Z"/></svg>',
    tick: '<svg class="tick" viewBox="0 0 22 22"><circle cx="11" cy="11" r="9" pathLength="1"/><path d="M7.4 11.3l2.5 2.5 4.8-5" pathLength="1"/></svg>',
  };
  let count = 0;
  const tideSvg = () => {
    const id = "tide-" + ++count;
    return `<svg class="tide" viewBox="96 0 128 128"><clipPath id="${id}"><circle cx="160" cy="64" r="59"/></clipPath><g clip-path="url(#${id})"><path class="back"/><path class="mid"/><path class="front"/></g><circle class="ring" cx="160" cy="64" r="60.5"/></svg>`;
  };
  const stop = '<span class="stop"><i></i></span>';

  class Pill {
    constructor(host) {
      host.className = "pill";
      host.innerHTML = `
        <div class="face input"><span class="typed"></span><i class="caret"></i><span class="ghost">Control computer</span><span class="go">${signs.mic}<svg class="up" viewBox="0 0 24 24"><path d="M12 20V4m-7 7 7-7 7 7"/></svg></span></div>
        <div class="face run"><span class="sign"></span><span class="word"></span>${stop}</div>
        <div class="face talk"><span class="sign">${signs.mic}</span><span class="said"></span><span class="voice">${"<i></i>".repeat(18)}</span>${stop}</div>
        <div class="face card"><small>Scend wants to</small><b></b><span class="no">Deny</span><span class="yes">Allow once</span></div>`;
      this.el = host;
      this.sign = host.querySelector(".run .sign");
      this.word = host.querySelector(".word");
      this.typed = host.querySelector(".typed");
      this.said = host.querySelector(".said");
      this.wants = host.querySelector(".card b");
      host.querySelectorAll(".voice i").forEach((el, i) => {
        const middle = 1 - Math.abs(i - 8.5) / 9;
        el.style.cssText = `--h:${(0.3 + 0.7 * middle).toFixed(2)};--t:${420 + ((i * 137) % 380)}ms;--d:-${(i * 211) % 700}ms`;
      });
      this.show("input");
    }
    show(face) {
      this.face = face;
      this.el.dataset.face = face;
      this.fit();
    }
    // The pill follows its face. em keeps it right when the scene scales.
    fit() {
      const el = this.el.querySelector("." + this.face);
      const em = parseFloat(getComputedStyle(this.el).fontSize) || 13;
      this.el.style.width = (el.offsetWidth / em + 0.02).toFixed(2) + "em";
      this.el.style.height = (el.offsetHeight / em).toFixed(2) + "em";
    }
    type(text) {
      this.typed.textContent = text;
      this.el.classList.toggle("has-text", !!text);
      if (this.face !== "input") this.show("input");
    }
    // sign: thinking, one of `signs`. Same word again keeps still.
    step(sign, text) {
      if (this.now !== sign) {
        this.now = sign;
        this.sign.innerHTML = sign === "thinking" ? tideSvg() : signs[sign];
        this.tide =
          sign === "thinking"
            ? window.ScendTide.mountTide(this.sign.firstChild)
            : null;
      }
      this.el.classList.toggle("still", sign === "tick");
      if (this.word.textContent !== text) {
        this.word.textContent = text;
        this.word.classList.remove("swap");
        void this.word.offsetWidth;
        this.word.classList.add("swap");
      }
      this.show("run");
    }
    // Words fade in, faint until the next one confirms them.
    say(words) {
      while (this.said.children.length > words.length)
        this.said.lastChild.remove();
      words.forEach((w, i) => {
        const el =
          this.said.children[i] ||
          this.said.appendChild(document.createElement("i"));
        if (el.textContent !== w + " ") el.textContent = w + " ";
        el.classList.toggle("guess", i > words.length - 3);
      });
      this.show("talk");
    }
    heard() {
      for (const el of this.said.children) el.classList.remove("guess");
    }
    ask(text) {
      this.wants.textContent = text;
      this.el.classList.remove("allowed");
      this.show("card");
    }
    tick(ms, now) {
      this.tide?.step(ms, now);
    }
  }

  const arrow =
    "M22.4,27.9C20.4,21.6 26.7,15.9 32.8,18.4L75.2,36.6C81.9,39.4 81.3,49 74.3,51.1L61.3,54.9C59.4,55.4 57.7,56.8 56.9,58.7L50.5,72.7C47.6,79.2 38.2,78.6 36.1,71.8Z";
  const cursor = (host) => {
    host.innerHTML = `<i class="ripple"></i><svg viewBox="0 0 128 128">${[
      [0.16, 13],
      [0.13, 19],
      [0.1, 25],
      [0.07, 31],
      [0.05, 37],
    ]
      .map(
        ([o, w]) =>
          `<path class="glow" d="${arrow}" stroke-width="${w}" stroke-opacity="${o}"/>`,
      )
      .join("")}<path class="tip" d="${arrow}"/></svg>`;
  };
  window.ScendPill = { Pill, cursor };
})();
