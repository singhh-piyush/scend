# Local models and speech

Scend uses Cua Driver for desktop input. A local model can interpret requests or images. Whisper turns speech into text on your computer. The services run separately from Scend and can work offline after their required files are installed.

## Ollama

Install [Ollama](https://ollama.com/download), disable its cloud features, and start the local server. For a small vision model, run `ollama pull qwen3-vl:2b-instruct`. In **Settings → Model**, choose **Ollama**, select the installed model, and press **Use this connection**. Scend checks that the served model is local and accepts images.

## MonstarX Studio

Open [MonstarX Studio](https://github.com/saadkamal/monstarx-studio) on Windows and load a vision model. In Scend, choose **MonstarX Studio** and refresh the model list. If you switch models in Studio, refresh again and confirm the name before sending a request.

## Add voice with Whisper

On supported Windows builds, choose a model under **Settings → Voice → Speech recognition** and press **Download**. You can change it there later. Scend verifies the downloaded service and model.

| Model         | Download | Words wrong | Time per command | Languages   |
| ------------- | -------- | ----------- | ---------------- | ----------- |
| Parakeet      | 681 MB   | 17 %        | 0.2 s            | 25 European |
| Whisper Small | 488 MB   | 27 %        | 2.9 s            | about 100   |
| Whisper Base  | 148 MB   | 36 %        | 0.8 s            | about 100   |

Measured on 22 December 2026 with 72 English commands from the [SLURP](https://github.com/pswietojanski/slurp) test set, recorded away from the microphone, on a 4-core cloud computer without a graphics card, with 4 threads each. Your times will differ. Parakeet uses about 1 GB of memory while Scend runs. It answers at the Whisper address below, so everything here about Whisper is true for it too. `npm run test:speech -- <folder>` downloads it and reads a recorded sentence.
You can also start a supported Whisper server yourself at the local address below.

Choose a connection that supports local Whisper and click **Refresh**. Look for **Whisper ready**. The refresh checks service health without opening the mic. Pick a supported speech language or use **Automatic**, grant microphone access, and try “scroll down” in a test window. OpenRouter models marked **Voice input** receive clips directly. Use a different model if you want Whisper to handle transcription.

Review [what each connection receives](../SECURITY.md#what-is-sent). A hosted model may still receive what you said as text and an image of your screen. Use **Stop** to end listening. During an active task, Esc pauses and another press shortly after stops it.

### Using Whisper with a ChatGPT subscription

Sign in through Codex, select a vision model, and enable **Use local Whisper for voice**. Try “new tab” or “scroll down” for a local command. If you ask about an error on screen, ChatGPT can receive the transcript and a screenshot. When Whisper goes offline, Scend stops voice. Start the service again and refresh, or continue by typing.

## Hear replies in a natural voice

Under **Settings → Voice**, choose Everly or Preston beside **Natural voice** and press **Download**. The setup offers the same. Scend downloads 65 MB from Hugging Face: [Phonon](https://huggingface.co/gradium/phonon-31m-en) by Gradium and the two voices, checked against pinned hashes each time they load. The model runs inside Scend, without a server or a port.

Phonon speaks English. Replies in other languages, and all replies if Phonon can't start, use a voice installed on your computer. Live models speak with their own voice. To go back, set **Reply voice** to **This computer**.

## MiniCPM Live

Start the compatible MiniCPM service in MonstarX Studio and choose **MiniCPM Live** in Scend. It receives approximately one second of audio and a screen image at a time, including between requests. It returns text. You can still issue a separate [built-in command](commands.md) from the bar. Use **Stop** when finished. A crash can leave temporary media files in the local server's storage.

## Addresses

| Service         | Default address   | Port override        |
| --------------- | ----------------- | -------------------- |
| Ollama          | `127.0.0.1:11434` | `SCEND_OLLAMA_PORT`  |
| MonstarX Studio | `127.0.0.1:8080`  | `SCEND_STUDIO_PORT`  |
| Whisper         | `127.0.0.1:8178`  | `SCEND_WHISPER_PORT` |
| MiniCPM         | `127.0.0.1:9060`  | `SCEND_MINICPM_PORT` |

The override changes the port Scend connects to. Keep these services on loopback and use installations you trust. If the model list is empty, confirm that the service is running, then refresh. A failed local connection stays local.
