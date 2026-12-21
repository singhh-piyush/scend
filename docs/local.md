# Run Scend locally

In standard mode, the bundled [Cua Driver](cua-driver.md) handles desktop input and app launches. Local models interpret speech or screen content. They do not replace the driver.

Start with **Ollama and Whisper** for local vision and speech. See [privacy](privacy.md) before enabling model requests.

Once the models are downloaded, all of these routes can run with the internet disconnected. There’s no API key or per-minute charge. The local servers run separately from Scend. Choose one route and follow its setup below.

## Ollama

1. Install [Ollama](https://ollama.com/download), disable its cloud features and start it. Keep the server on this computer.
2. Run `ollama pull qwen3-vl:2b-instruct`.
3. Open **Settings → Connection** in Scend. Select **Ollama**, choose the installed model, and save. Try `point to the mute button` while the call controls are visible. This phrasing draws a label. It won’t click a guessed coordinate.

Scend checks the model’s local metadata and vision support before sending an image. A text-only model, a cloud tag or an alias that points to a remote model won’t work. For speech, add Whisper below.

## MonstarX Studio

1. Open [MonstarX Studio](https://github.com/saadkamal/monstarx-studio) on Windows. Load a vision model.
2. Keep the local API on port `8080`. In Scend choose **MonstarX Studio** and refresh the list. Check that you see the model you loaded. If you change models in Studio, refresh here too.
3. Save and try `highlight the Save button`. For a first test, use a window with sample data.

## Follow-up questions about the conversation

After an answer, try “What did I just ask?” or “No, I meant the second suggestion. Why is it faster?” In English, Scend can answer explicit questions about the conversation and corrections using the recent dialogue without adding a new screenshot or control labels. It keeps up to four exchanges while the same client is open. A question like “Which button is selected?” still uses a fresh screen.

This applies to text in Ollama, MonstarX Studio, Vercel AI Gateway, OpenRouter API, TrustedRouter API and compatible gateways, including speech transcribed locally by Whisper. It does not change live video or native audio connections. The selected provider still receives the question and conversation history.

## Add voice with Whisper

On supported Windows builds, choose a Whisper model in Settings and use the download option. Scend verifies the server and model before launching Whisper on this computer. You can also run a compatible local Whisper service at the address below.

Leave the server running. In Scend, choose **Settings → Connection** and select Ollama, MonstarX Studio, Vercel AI Gateway, DeepSeek API, TrustedRouter API or OpenAI-compatible API. For OpenRouter API, select a model without the **Voice input** label, such as a compatible Claude model. Models marked **Voice input** receive your audio directly. For ChatGPT, turn on **Use local Whisper for voice** in [Scend](../README.md#build-from-source). Click **Refresh** and look for **Whisper ready**. Set **Language** for short requests, or use **Automatic** for language detection. If Whisper has no language code for your choice, use text or a voice provider that understands it.

Allow microphone access and try “scroll down” in a test window. With Ollama and Studio, requests that need vision go to the local model. With Vercel AI Gateway, the transcript and screenshot go to Vercel and the selected provider. With DeepSeek, they go to DeepSeek. With TrustedRouter, they go to TrustedRouter and the model provider. With an [OpenAI-compatible API](../SECURITY.md#custom-gateways), they go to your configured URL.

**If a spoken command feels slow**, try typing the same [built-in command](commands.md) first. A match like “scroll down” runs locally. If Whisper hears different words, Scend may ask the vision model instead. With a cloud model, an action and a follow-up check of the updated screen can take two network round trips after transcription.

Whisper can mishear you. A spoken command can click or type as soon as it’s recognized. Stay at the keyboard and use **Stop** to end listening.

If starting voice fails, the bar distinguishes an unreachable Whisper server, a timeout and a service that did not report ready. The `127.0.0.1` address is on your computer, not a download link. Choose **Local setup guide** for installation instructions or **Refresh** to check only Whisper’s `/health` endpoint. Refresh does not start listening or capture your screen. When Whisper is ready, press the microphone to start, or keep typing.

On Windows, if the bar keeps focus when voice starts, Scend briefly hides it and shows it again without activating it. If Scend cannot confirm that focus returned to the intended window, it pauses before opening the microphone. Select the target window and try again. Returning to the bar during a command still pauses it.

### Using Whisper with a ChatGPT subscription

Sign in through Codex and choose a vision model. With local Whisper enabled, it doesn’t need native audio support. You don’t need Ollama or a local vision model. Save your changes, start listening and try “scroll down”, “a little more” or “new tab”. These commands run locally without sending a screenshot. Try “what does this error mean?” and ChatGPT receives the transcript and screen image. Your usual plan limits apply.

Whisper can start transcribing a short command during the pause at the end. If you continue speaking before the pause ends, Scend discards that attempt. Press Escape to stop. If Whisper goes offline, you can still type. Restart the server and click **Refresh** to use voice again. Changing the speech setting clears **Listen automatically on launch** until you choose it again.

## MiniCPM Live

MiniCPM-o 4.5 takes both microphone audio and images. It works on its own, without Whisper, Ollama or a second language model. MiniCPM Live answers in text. Its replies can’t click or type. You can still type [built-in commands](../README.md#local-commands) yourself.

Start the compatible MiniCPM server from [MonstarX Studio](https://github.com/saadkamal/monstarx-studio) on the port below.

Choose **MiniCPM Live** in Scend and start listening. Ask “What color is the button now?” as you switch windows. Scend sends one second of audio and one JPEG at a time, including during silence. **Stop** closes the session. In Memory Saver this releases the model. Stop the terminal server with Ctrl+C when you’re finished.

## Local services and privacy

| Service | Default address | Port override in Scend |
| --- | --- | --- |
| Ollama | `127.0.0.1:11434` | `SCEND_OLLAMA_PORT` |
| MonstarX Studio | `127.0.0.1:8080` | `SCEND_STUDIO_PORT` |
| Whisper | `127.0.0.1:8178` | `SCEND_WHISPER_PORT` |
| MiniCPM | `127.0.0.1:9060` | `SCEND_MINICPM_PORT` |

Overrides change the client port only. Use trusted local services. Loopback keeps traffic on this computer, but other programs on it could impersonate a service. Scend rejects redirects and requires Studio’s restricted MiniCPM build. That server uses temporary media files. An interrupted process can leave files behind. [Read the privacy notes](../SECURITY.md) before sharing a sensitive window.

If the model list is empty, start the server and refresh the connection. If you see **Text only**, check Whisper. For MiniCPM, unload other large models and give the first connection time to load the weights. No local route automatically falls back to a cloud provider.
