// Pointing track on local Ollama vision models. Needs no screen, mouse or
// network beyond localhost, and costs nothing:
//
//   node scripts/bench-pointing-local.js [--models a,b] [--out file]
//
// Each fixture target is shown to the model as a PNG with the request "point
// at X". The answer is read on Scend's 0-1000 grid and scored by
// scripts/bench-lib/sets.js (point inside the box).
const fs = require("node:fs");
const path = require("node:path");
const { pointingManifest, scorePointing } = require("./bench-lib/sets");
const { fixture } = require("./pointing");

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf("--" + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const host = "http://127.0.0.1:11434";
const models = option(
  "models",
  "qwen3-vl:2b-instruct,qwen3-vl:4b-instruct,qwen3-vl:8b-instruct",
).split(",");
const manifest = pointingManifest();

async function ask(model, entry) {
  const image = fs.readFileSync(fixture(entry.image)).toString("base64");
  const body = {
    model,
    stream: false,
    format: "json",
    options: { temperature: 0 },
    messages: [
      {
        role: "user",
        content: `This is a screenshot. Find: ${entry.target}. Reply with JSON {"point":[x,y]}, the centre of that control on a grid where the top-left corner is [0,0] and the bottom-right is [1000,1000].`,
        images: [image],
      },
    ],
  };
  const started = performance.now();
  const res = await fetch(host + "/api/chat", {
    method: "POST",
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw Error("Ollama returned " + res.status);
  const data = await res.json();
  const ms = Math.round(performance.now() - started);
  let point = null;
  try {
    const p = JSON.parse(data.message.content).point;
    if (Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
      point = p;
  } catch {}
  return { point, ms };
}

async function main() {
  const out =
    option("out") ||
    path.join(__dirname, "../captures/bench/pointing-local.json");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const results = {};
  for (const model of models) {
    const answers = {},
      times = [];
    for (const entry of manifest) {
      try {
        const { point, ms } = await ask(model, entry);
        answers[entry.id] = point;
        times.push(ms);
      } catch (error) {
        answers[entry.id] = null;
        console.error(model, entry.id, error.message);
      }
    }
    const s = scorePointing(manifest, answers);
    times.sort((a, b) => a - b);
    results[model] = {
      rate: s.rate,
      n: s.n,
      byClass: s.byClass,
      medianCentreDistance: s.medianCentreDistance,
      medianMs: times[times.length >> 1] ?? null,
      answered: Object.values(answers).filter(Boolean).length,
      answers,
    };
    console.log(
      `${model}: ${s.rate}% of ${s.n} · median ${results[model].medianMs} ms · centre ${Math.round(s.medianCentreDistance)} px`,
    );
  }
  fs.writeFileSync(out, JSON.stringify(results, null, 1));
  console.log("Saved " + path.relative(process.cwd(), out));
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
