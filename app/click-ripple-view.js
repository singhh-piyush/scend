const ring = document.querySelector("svg");
scend.on("mark", () => {
  ring.classList.remove("on");
  void ring.getBoundingClientRect(); // starts the animation again
  ring.classList.add("on");
});
