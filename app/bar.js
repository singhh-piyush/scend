const $ = (id) => document.getElementById(id);
const input = $("prompt");
const defaultPrompt = input.placeholder;
let wording,
  workScope = "",
  progress = null;
let spoken = "";
let hint = defaultPrompt;
function preview(text) {
  spoken = text?.trim() || "";
  input.placeholder = spoken || hint;
}
function clearPreview() {
  if (!input.value.trim()) input.value = "";
  preview("");
}
function applyLanguage(settings) {
  const entry = settings.languages.find((l) => l.id === settings.language);
  wording = entry?.status;
  input.lang = entry?.id || "";
  hint = settings.wayland ? "label Hello" : tr(defaultPrompt);
  preview(spoken);
  refresh();
}
let voice = false,
  audioReady = false,
  audioTimer,
  muted = false,
  busy = false,
  stream,
  context,
  recorder,
  display,
  opening,
  displayVersion = 0,
  version = 0,
  // Main heard speech (speech.js), and the key to talk was just let go.
  hearing = false,
  released = false,
  micRate = 24000;
const video = document.createElement("video");
video.muted = true;

const bar = $("bar");
const motion = barMotion(bar, scend.send);
let modelTitle = "";
let reviewing = false,
  paused = false,
  // A follow-up question folded back into the bar.
  asking = false,
  invoked = false,
  outcome = "",
  message = "",
  progressText = "",
  notice = "",
  generation = 0,
  restTimer,
  doneTimer;
const stepLine = new StepLine(() => refresh());
const steady = new SteadyView(() => refresh());
const longWait = new LongWait(() => refresh());
// The model has been asked in this task. Before that, and in a built-in
// command, a step without words of its own is "Working".
let asked = false;
const spokenWords = new SpokenWords(() => refresh());
function cancelResult() {
  clearTimeout(doneTimer);
  outcome = "";
}
function finished(data) {
  if (!data || ["Paused", "Interrupted", "Revised"].includes(data.state))
    return;
  cancelResult();
  if (data.quiet) {
    outcome = "";
    return stay();
  }
  outcome = data.state;
  invoked = true;
  const turn = generation;
  doneTimer = setTimeout(
    () => {
      if (generation !== turn || outcome !== data.state) return;
      outcome = "";
      if (!busy && !voice && !paused && !playback.active) stay();
      else refresh();
    },
    outcome === "Finished" ? 1300 : 3000,
  );
  refresh();
}
function leave() {
  invoked = false;
  clearTimeout(restTimer);
  motion.update(bar.dataset.state, false, reviewing);
  const token = generation;
  restTimer = setTimeout(() => {
    if (
      token !== generation ||
      invoked ||
      busy ||
      voice ||
      paused ||
      playback.active
    )
      return;
    scend.send("rest", token);
    // Reset the inactive layers after the exit, before the next invocation.
    cancelResult();
    notice = "";
    refresh();
  }, 180);
}
// The bar stays at the top once invoked: after a task it returns to its
// input without taking focus. Only Esc (or quitting) puts it away.
let dismissed = false;
function stay() {
  clearTimeout(restTimer);
  $("command").classList.remove("submitted");
  invoked = true;
  refresh();
}
function focusInput() {
  clearTimeout(restTimer);
  $("command").classList.remove("submitted");
  cancelResult();
  status("");
  invoked = true;
  refresh();
  if (bar.dataset.state === "input") input.focus();
}
const playback = new ReplyAudio();
playback.change = (active) => {
  if (
    !active &&
    !voice &&
    !outcome &&
    !busy &&
    !paused &&
    bar.dataset.state === "listening"
  )
    leave();
  else refresh();
};
playback.unavailable = () =>
  status(tr("Voice unavailable. Check the reply voice in Settings."));
function silenceReply() {
  scend.send("silenceReader");
  playback.stop();
}
// Ctrl+D mutes. The bar says "Mic off"; it carries no mic button.
function muteMic(value) {
  if (!voice) return;
  muted = value;
  for (const track of stream?.getAudioTracks() || []) track.enabled = !muted;
  refresh();
}

function refresh() {
  const text = !!input.value.trim();
  if (text || !invoked || voice) $("command").classList.remove("submitted");
  let state = barState({
    busy: busy || released,
    progress: draws(progress?.action)
      ? progress
      : stepLine.now
        ? { action: "step" }
        : asked
          ? null
          : progress,
    voice,
    hearing: hearing && !released,
    heard: spokenWords.held,
    speaking: playback.active,
    paused,
    outcome,
    notice,
    asking,
  });
  if (state === "thinking" && !reviewing) longWait.start();
  else longWait.stop();
  let view = null;
  if (["thinking", "working", "drawing"].includes(state)) {
    const step = state === "working" ? stepLine.now : null;
    view = steady.show({
      state,
      sign: step?.sign || "",
      text:
        step?.text ??
        (state === "thinking"
          ? longWait.text(tr)
          : tr(state === "working" ? "Working" : "Drawing")),
    });
    state = view.state;
  } else steady.clear();
  $("go").hidden = !text && !!prefs?.wayland;
  $("go").classList.toggle(
    "text",
    text || $("command").classList.contains("submitted"),
  );
  $("go").title = text
    ? tr("Run command")
    : voice
      ? tr("End voice")
      : tr("Start voice");
  $("go").setAttribute("aria-label", $("go").title);
  const label =
    view?.text ??
    {
      input: "",
      listening: playback.active
        ? tr(playback.pending ? "Preparing voice…" : "Speaking")
        : muted
          ? tr("Mic off")
          : !audioReady
            ? tr("Starting mic…")
            : wording?.listening || tr("Listening"),
      paused: tr("Paused"),
      asking: tr("Waiting for you"),
      done: wording?.done || tr("Done"),
      result: outcome && tr(outcomeLabel(outcome)),
      notice,
    }[state];
  // Hearing you is shown by the lines. Everything else is said in words.
  const hears =
    state === "listening" &&
    !playback.active &&
    (spokenWords.held || (audioReady && !muted));
  bar.dataset.sign = playback.active ? "speaks" : "hears";
  // A new step rolls in from below, and so does the word after the last one.
  const before = bar.dataset.step || motion.wrote();
  bar.dataset.step = view?.sign || "";
  $("lines").hidden = !hears;
  $("lines").classList.toggle("waiting", !hearing || released);
  motion.words(hears ? spokenWords.words : []);
  $("state").classList.toggle("unseen", hears);
  const ended = state === "done" || state === "result";
  $("stop").hidden = ended || state === "notice" || state === "input";
  $("result").hidden = !ended;
  $("dismiss").hidden = state !== "notice";
  // The answer as words, without its Markdown (app/markdown.js).
  $("state").title =
    spoken ||
    progressText ||
    progress?.label ||
    (ended ? markdown.plain(message) : "");
  motion.label($("state"), label, !!(before || bar.dataset.step));
  motion.update(
    state,
    invoked || busy || voice || paused || playback.active,
    reviewing,
    // Never while a task runs or waits: Stop is the only way out then, so
    // Scend can't be put away while it still uses the computer.
    !busy && !paused && state !== "notice",
  );
}
function showApprovalReset(requested, saved) {
  if (["auto", "autopilot"].includes(requested) && saved === "risky")
    status(tr("Model changed. Approvals are back to risky actions."));
}

let whisperAttempt = 0,
  startErrorTimer;
function status(text, whisperHelp = false) {
  if (text) clearTimeout(startErrorTimer);
  whisperAttempt++;
  $("whisperHelp").hidden = !whisperHelp;
  $("whisperCheck").disabled = false;
  progressText = isProgress(text, tr) ? tr(text) : "";
  message = progressText
    ? ""
    : text === "Done" && wording
      ? wording.done
      : String(text ?? "");
  notice =
    whisperHelp || (!busy && !outcome && !voice && !paused && !playback.active)
      ? message
      : "";
  if (
    whisperHelp ||
    (notice &&
      !invoked &&
      !prefs?.startedAtLogin &&
      !prefs?.wayland &&
      !document.hidden)
  ) {
    invoked = true;
    clearTimeout(restTimer);
  }
  refresh();
}
function fail(e) {
  status(
    tr(e.message.replace(/^Error invoking remote method '[^']+': Error: /, "")),
  );
}
input.oninput = () => {
  refresh();
  if (!prefs?.wayland && input.value.length === 1) scend.send("warm");
};
input.onkeydown = (event) => {
  if (
    event.key !== "Enter" ||
    event.shiftKey ||
    event.isComposing ||
    event.keyCode === 229
  )
    return;
  event.preventDefault();
  if (!event.repeat) $("command").requestSubmit();
};

$("dismiss").onclick = focusInput;
// Puts the bar away, and ends listening or a spoken reply with it.
function close() {
  if (busy || paused) return;
  cancelResult();
  dismissed = true;
  scend.send("hide");
  leave();
}
$("close").onclick = close;
$("result").onclick = () => {
  leave();
  scend.send("openDesktop", "home");
};
$("whisperGuide").onclick = async () => {
  const attempt = whisperAttempt;
  try {
    await scend.invoke("localGuide", "whisper");
  } catch (error) {
    if (attempt === whisperAttempt) fail(error);
  }
};
$("whisperCheck").onclick = async () => {
  status(tr("Checking local Whisper…"), true);
  $("whisperCheck").disabled = true;
  const attempt = whisperAttempt;
  try {
    const problem = await scend.invoke("checkWhisper");
    if (attempt !== whisperAttempt) return;
    if (problem) status(problem, true);
    else status(tr("Whisper ready. Press the mic to talk."));
  } catch (error) {
    if (attempt === whisperAttempt) fail(error);
  }
};
function release() {
  version++;
  releaseDisplay();
}
function releaseDisplay() {
  displayVersion++;
  if (recorder?.state === "recording") recorder.stop();
  display?.getTracks().forEach((t) => t.stop());
  display = null;
  video.srcObject = null;
  frameCanvas.width = 0;
  opening = null;
}
let micVersion = 0;
function closeMic() {
  micVersion++;
  clearTimeout(audioTimer);
  audioReady = false;
  context?.close();
  context = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  motion.volume(0);
}
function reset() {
  playback.stop();
  release();
  closeMic();
  questionMic = asking = false;
  voice = busy = hearing = released = false;
  muted = false;
  clearPreview();
  spokenWords.clear();
  refresh();
}
async function startVoice(automatic) {
  const v = version;
  const session = await scend.invoke("voice", automatic);
  if (v !== version || !session) return;
  clearTimeout(restTimer);
  invoked = true;
  voice = true;
  micRate = session.rate || 24000;
  refresh();
  await openMic();
  if (v === version && session.capture) await capture();
}
async function openMic() {
  const v = ++micVersion;
  // Noise suppression also takes sounds out of a voice that is far from the
  // mic, and speech models then hear other words.
  const mic = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: false,
      autoGainControl: true,
    },
  });
  if (v !== micVersion) {
    mic.getTracks().forEach((t) => t.stop());
    return;
  }
  stream = mic;
  for (const track of mic.getAudioTracks()) track.enabled = !muted;
  function audioFailed() {
    if (v !== micVersion) return;
    if (questionMic) {
      closeQuestionMic();
      return scend.send("question", "deaf");
    }
    scend.send("stop", "microphone");
    reset();
  }
  const track = mic.getAudioTracks()[0];
  if (!track || track.readyState === "ended") return audioFailed();
  track.onended = audioFailed;
  // The worklet produces frames even when the track is muted. One deadline
  // detects device stalls without starting a timer for every audio block.
  let lastBlock = performance.now();
  function checkAudio() {
    if (v !== micVersion) return;
    const remaining = 5000 - (performance.now() - lastBlock);
    if (remaining <= 0) return audioFailed();
    audioTimer = setTimeout(checkAudio, remaining);
  }
  checkAudio();
  const rate = micRate;
  context = new AudioContext({ sampleRate: rate });
  await context.audioWorklet.addModule("audio.js");
  if (v !== micVersion) return;
  const processor = new AudioWorkletNode(context, "pcm");
  processor.onprocessorerror = audioFailed;
  const source = context.createMediaStreamSource(stream);
  source.connect(processor).connect(context.destination);
  // Sample the same microphone locally. No second stream, timer or playback.
  const meter = context.createAnalyser?.();
  if (meter) {
    meter.fftSize = 512;
    meter.minDecibels = -72;
    meter.maxDecibels = -22;
    meter.smoothingTimeConstant = 0.65;
    source.connect(meter);
  }
  const bins = meter && new Uint8Array(meter.frequencyBinCount);
  let paint = false;
  processor.port.onmessage = (e) => {
    if (!voice || v !== micVersion) return;
    if (e.data?.byteLength !== rate / 25) return audioFailed();
    lastBlock = performance.now();
    if (!audioReady) {
      audioReady = true;
      refresh();
    }
    // Keep synthesized replies out of a non-Live microphone turn.
    if (!playback.reading) scend.send("audio", e.data);
    paint = !paint;
    if (!paint || !meter || document.hidden) return;
    meter.getByteFrequencyData(bins);
    const levels = micBands(bins, meter.fftSize, meter.context.sampleRate);
    // Lines that jump at every sound would say that Scend hears you when it
    // doesn't. Other sounds only stir them.
    const heard = hearing ? levels : levels.map((v) => 0.14 + (v - 0.14) / 5);
    motion.volume(muted ? 0 : Math.max(...heard) - 0.14, heard);
  };
  await context.resume();
}
// The shortcut is held to talk, or was let go. Letting go closes the mic a
// moment later, so the last sound isn't cut off, and main takes the sentence.
let talking = false;
async function talk(on) {
  if (on === talking) return;
  talking = on;
  if (on) {
    released = false;
    if (!voice) return beginVoice();
    try {
      await openMic();
    } catch (e) {
      scend.send("stop");
      fail(e);
    }
    return;
  }
  // Let go before the mic was on.
  if (!voice) return scend.send("stop");
  released = true;
  spokenWords.ended();
  refresh();
  setTimeout(() => {
    if (talking || !voice) return;
    closeMic();
    scend.send("talked");
  }, 120);
}
function micBands(bins, size, rate) {
  let start = Math.max(1, Math.round((75 * size) / rate));
  return [180, 380, 850, 1900, 5200].map((hz) => {
    const end = Math.min(bins.length, Math.round((hz * size) / rate));
    let peak = 0;
    for (; start < end; start++) peak = Math.max(peak, bins[start]);
    return 0.14 + (0.86 * peak) / 255;
  });
}
$("command").onsubmit = async (e) => {
  e.preventDefault();
  if (!input.value.trim()) input.value = "";
  if (input.value.trim()) {
    clearTimeout(startErrorTimer);
    preview("");
    $("command").classList.add("submitted");
    scend.send("command", input.value);
    input.value = "";
    refresh();
  } else if (prefs?.wayland) return;
  else if (voice) scend.send("stop");
  else await beginVoice();
};
// A second press while voice is still connecting would open another
// microphone that Stop never releases.
let starting;
async function beginVoice(automatic = false) {
  if (starting === version) return;
  clearTimeout(startErrorTimer);
  const requested = (starting = version);
  try {
    if (!prefs?.onboarded || prefs.configured === false) {
      leave();
      openSettings("Model");
      return;
    }
    await startVoice(automatic);
  } catch (e) {
    // Stop can close the AudioContext while addModule is still loading.
    // A cancelled start must never shut down the next recording.
    if (requested !== version) return;
    scend.send("stop");
    startErrorTimer = setTimeout(() => {
      invoked = true;
      clearTimeout(restTimer);
      fail(e);
    }, 60);
  } finally {
    if (starting === requested) starting = undefined;
  }
}

// The microphone, for the answer to a follow-up question only. It never
// starts a voice session, and a failure never ends the task.
let questionMic = false,
  voiceBefore = false;
async function openQuestionMic() {
  // After the shortcut was held to talk, voice is on but the mic is closed.
  if (questionMic || stream) return;
  questionMic = true;
  voiceBefore = voice;
  const requested = version;
  try {
    await startVoice();
  } catch {
    if (requested !== version || !questionMic) return;
    closeQuestionMic();
    scend.send("question", "deaf");
  }
}
function closeQuestionMic() {
  if (!questionMic) return;
  questionMic = false;
  version++;
  closeMic();
  voice = voiceBefore;
  muted = false;
  refresh();
}
$("stop").onclick = () => scend.send("stop");
// A folded question opens again from anywhere on the bar.
bar.addEventListener("click", (event) => {
  if (asking && event.isTrusted && !event.target.closest("#stop"))
    scend.send("question", "open");
});
// Right-click the bar for Stop, Settings and Quit.
bar.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  if (event.isTrusted) scend.send("pillMenu");
});
document.onkeydown = (e) => {
  if (e.isComposing) return;
  if (
    e.key?.toLowerCase() === "d" &&
    (e.metaKey || e.ctrlKey) &&
    !e.altKey &&
    !e.shiftKey &&
    !prefs?.wayland
  ) {
    e.preventDefault();
    if (e.repeat || reviewing) return;
    if (voice) {
      muteMic(!muted);
      if (muted) input.focus();
    } else beginVoice();
    return;
  }
  // Ctrl+, opens Settings, from the command field.
  if (
    e.key === "," &&
    (e.metaKey || e.ctrlKey) &&
    !e.altKey &&
    !e.shiftKey &&
    !prefs?.wayland
  ) {
    e.preventDefault();
    openSettings();
    return;
  }
  // Ctrl+Q quits while the bar has focus.
  if (
    e.key?.toLowerCase() === "q" &&
    (e.metaKey || e.ctrlKey) &&
    !e.altKey &&
    !e.shiftKey
  ) {
    e.preventDefault();
    if (!e.repeat) scend.send("quit");
    return;
  }
  if (e.key === "Escape") {
    if (voice || busy || changing || paused || playback.active)
      scend.send("stop");
    else close();
  }
};
function capture() {
  if (opening) return opening;
  const v = displayVersion;
  const attempt = (async () => {
    const s = await navigator.mediaDevices
      .getDisplayMedia({ video: { frameRate: 24 }, audio: false })
      .catch((e) => {
        // Main found no screen to share (screen-share.js). Chromium only says
        // "Invalid capture constraints".
        throw e.name === "AbortError"
          ? Error("Scend couldn’t see your screen. Try again.")
          : e;
      });
    if (v !== displayVersion) {
      s.getTracks().forEach((t) => t.stop());
      throw Error("Cancelled");
    }
    display = s;
    s.getVideoTracks()[0].onended = () => {
      if (s === display) scend.send("stop");
    };
    video.srcObject = s;
    await video.play();
  })();
  opening = attempt;
  // A failed open must not be reused by later requests.
  attempt.catch(() => {
    if (opening === attempt) releaseDisplay();
  });
  return attempt;
}
const frameCanvas = document.createElement("canvas");
async function media(kind, arg, fresh = false) {
  if (fresh) {
    // Bind every GNOME recording to a new verified source. Leave the voice
    // session and any newer recording alone on failure or cancellation.
    releaseDisplay();
    const current = displayVersion;
    try {
      return await media(kind, arg);
    } finally {
      if (current === displayVersion) releaseDisplay();
    }
  }
  await capture();
  // Wait for the compositor instead of sleeping after every input. An idle
  // screen may never deliver another video frame, so always bound the wait.
  // "shielded": Scend's windows were just kept out of capture, so wait
  // longer for a frame without them.
  if (
    kind === "frame" &&
    (arg === "next" || arg === "shielded") &&
    video.requestVideoFrameCallback
  ) {
    await new Promise((resolve) => {
      const id = video.requestVideoFrameCallback(() => {
        clearTimeout(timer);
        resolve();
      });
      const timer = setTimeout(
        () => {
          video.cancelVideoFrameCallback(id);
          resolve();
        },
        arg === "shielded" ? 250 : 65,
      );
    });
  }
  if (kind === "record") {
    const parts = [];
    const blob = await new Promise((resolve, reject) => {
      recorder = new MediaRecorder(display, { mimeType: "video/webm" });
      const current = recorder;
      current.ondataavailable = (e) => parts.push(e.data);
      current.onerror = () => reject(Error("Recording failed"));
      current.onstop = () => resolve(new Blob(parts));
      current.start();
      setTimeout(() => {
        if (current.state === "recording") current.stop();
      }, arg * 1000);
    });
    return blob.arrayBuffer();
  }
  const { videoWidth: w, videoHeight: h } = video;
  if (!w || !h) throw Error("No screen image from the desktop.");
  const c = kind === "crop" ? document.createElement("canvas") : frameCanvas;
  const r = kind === "crop" ? arg : { x: 0, y: 0, w: 1000, h: 1000 };
  const scale = kind === "crop" ? 1 : Math.min(1, 1440 / Math.max(w, h));
  const width = Math.max(1, Math.round(((w * r.w) / 1000) * scale));
  const height = Math.max(1, Math.round(((h * r.h) / 1000) * scale));
  if (c.width !== width) c.width = width;
  if (c.height !== height) c.height = height;
  c.getContext("2d").drawImage(
    video,
    (w * r.x) / 1000,
    (h * r.y) / 1000,
    (w * r.w) / 1000,
    (h * r.h) / 1000,
    0,
    0,
    c.width,
    c.height,
  );
  return kind === "crop" ? c.toDataURL() : c.toDataURL("image/jpeg", 0.78);
}

scend.on("ui", async (name, data, token) => {
  if (token !== undefined && token !== generation) {
    generation = token;
    clearTimeout(restTimer);
  }
  switch (name) {
    case "anchor":
      motion.anchor(data);
      break;
    case "arrive":
      motion.arrive(data);
      break;
    case "setup":
      input.value = data;
      leave();
      openSettings("Model");
      break;
    case "reconnect":
      openSettings("Model");
      break;
    case "openPermissions":
      openSettings("Access");
      break;
    case "openSettings":
      openSettings();
      break;
    case "approvalReset":
      showApprovalReset("auto", data);
      break;
    case "preferences":
      applyPreferences(data);
      break;
    case "hearing":
      if (data) {
        clearPreview();
        spokenWords.clear();
      } else if (hearing) spokenWords.ended();
      hearing = data;
      refresh();
      break;
    case "talk":
      await talk(data);
      break;
    // The sentence said with the key held is over. Its answer stays.
    case "voiceEnd":
      closeMic();
      voice = hearing = released = talking = false;
      if (!busy) stay();
      else refresh();
      break;
    case "startMic":
      await beginVoice();
      break;
    case "simulation":
      simulating = data;
      taskStrip();
      break;
    case "approvals":
      if (prefs) prefs.reviewMode = data;
      refresh();
      break;
    case "model":
      displayModel(prefs.provider, data);
      break;

    case "focus":
      focusInput();
      break;
    case "pointerLeft":
      motion.hover(false);
      break;
    case "dismiss":
      cancelResult();
      leave();
      break;
    case "narrate":
      await playback.narrate(data);
      break;
    case "speaker":
      if (!data) playback.stop();
      else
        try {
          playback.play(data);
        } catch {
          playback.stop();
          status(tr("Audio unavailable. Check your output device."));
        }
      break;
    case "progress":
      if (!data && busy && outcome) break;
      progress = data;
      if (data?.pill) stepLine.set(data.pill);
      else if (draws(data?.action)) stepLine.clear();
      else stepLine.rest();
      refresh();
      break;
    case "stepDone":
      stepLine.rest();
      break;
    case "scope":
      updateScope(data);
      break;

    case "editing":
      changing = data;
      taskStrip();
      if (data) {
        focusInput();
        input.placeholder = tr("What should change?");
      } else preview("");
      break;
    case "review":
      reviewing = !!data;
      bar.classList.toggle("handoff", reviewing);
      bar.classList.toggle("away", data === true);
      if (data === true) playback.stop();
      refresh();
      break;
    case "writing":
      if (!busy) break;
      asked = true;
      progress = writingStep(data);
      refresh();
      break;
    case "status":
      if (busy && isWaiting(data, tr)) {
        asked = true;
        progress = null;
        stepLine.rest();
      }
      status(data);
      break;
    case "whisperUnavailable":
      status(data, true);
      break;
    case "partial":
      preview(data);
      // After you stop talking, the words are the final ones.
      if (busy || voice) spokenWords.read(spoken, !hearing || released);
      refresh();
      break;

    case "busy":
      stepLine.clear();
      asked = false;
      if (data) {
        if (playback.reading) silenceReply();
        cancelResult();
        invoked = true;
        status("");
      } else {
        clearPreview();
        // A quick command is over before you could read your last words. With
        // the mic still on, nothing else needs their place.
        if (!voice) spokenWords.clear();
        progress = null;
        progressText = "";
      }
      busy = data;
      refresh();
      break;
    case "asking":
      asking = !!data;
      stepLine.clear();
      refresh();
      break;
    case "questionMic":
      if (data) await openQuestionMic();
      else closeQuestionMic();
      break;
    case "paused":
      paused = !!data;
      if (paused) {
        busy = false;
        stepLine.clear();
      }
      refresh();
      break;
    case "reset":
      progressText = notice = "";
      progress = null;
      stepLine.clear();
      reset();
      if (!outcome && !dismissed) stay();
      else if (!outcome) leave();
      dismissed = false;
      break;
    case "finished":
      finished(data);
      break;
    case "release":
      release();
      break;
    // Scend went to another screen. The next picture opens that one.
    case "screen":
      releaseDisplay();
      break;
    case "cancel":
      if (recorder?.state === "recording") recorder.stop();
      break;
    case "media":
      try {
        scend.send(
          "result",
          data.id,
          await media(data.kind, data.arg, data.fresh),
        );
      } catch (e) {
        scend.send("result", data.id, null, e.message);
      }
  }
});
