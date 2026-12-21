// Scroll reveals and the command bar demo. Content stays visible without JS.
(() => {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const items = document.querySelectorAll(".reveal");
  if (reduce || !("IntersectionObserver" in window)) {
    items.forEach((el) => el.classList.add("in"));
  } else {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    items.forEach((el) => io.observe(el));
  }

  if (reduce) {
    document.querySelectorAll("video[autoplay]").forEach((v) => {
      v.removeAttribute("autoplay");
      v.pause();
      v.controls = true;
    });
  }

  const bar = document.querySelector(".bar");
  const typed = bar && bar.querySelector(".bar-typed");
  if (!typed) return;
  if (reduce) {
    bar.classList.add("done");
    return;
  }

  const commands = [
    "open downloads",
    "scroll down",
    "show numbers",
    "click 2",
    "where is the export button?",
  ];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  typed.textContent = "";

  (async () => {
    await wait(1200);
    for (let i = 0; ; i = (i + 1) % commands.length) {
      const text = commands[i];
      for (let n = 1; n <= text.length; n++) {
        typed.textContent = text.slice(0, n);
        await wait(55 + Math.random() * 45);
      }
      await wait(350);
      bar.classList.add("done");
      await wait(1800);
      bar.classList.remove("done");
      for (let n = text.length; n >= 0; n--) {
        typed.textContent = text.slice(0, n);
        await wait(22);
      }
      await wait(300);
    }
  })();
})();
