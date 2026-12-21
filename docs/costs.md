# Model costs

Scend and its built-in commands are free. Hosted connections bill through your provider. An active Live session can use audio and screen tokens between commands. Local models and Whisper run on your hardware.

The examples below use provider rates checked on December 21, 2026. All amounts are estimates in USD. For actual charges, see your provider's usage dashboard.

## Example workloads

| Activity | Commands per hour | Speech per command | Responses per command | Commands per session |
| --- | ---: | ---: | ---: | ---: |
| Light | 10 | 4 seconds | 1 | 1 |
| Regular | 30 | 6 seconds | 2 | 3 |
| Heavy | 60 | 8 seconds | 3 | 5 |

| Activity | Connection | 1 hour | 5 hours | 8 hours |
| --- | --- | ---: | ---: | ---: |
| Light | OpenAI Realtime | $0.19 | $0.95 | $1.52 |
| Light | OpenAI Realtime mini | $0.03 | $0.15 | $0.25 |
| Light | OpenRouter · Gemini 4 Neon | $0.08 | $0.42 | $0.67 |
| Light | Vercel AI Gateway · Gemini 4 Neon Fast | $0.16 | $0.79 | $1.26 |
| Light | DeepSeek · V4.1 Flash off-peak | $0.00 | $0.02 | $0.03 |
| Light | Gemini Live · 20 s per request | $0.06 | $0.29 | $0.47 |
| Regular | OpenAI Realtime | $1.33 | $6.63 | $10.61 |
| Regular | OpenAI Realtime mini | $0.22 | $1.10 | $1.76 |
| Regular | OpenRouter · Gemini 4 Neon | $0.55 | $2.76 | $4.41 |
| Regular | Vercel AI Gateway · Gemini 4 Neon Fast | $1.02 | $5.09 | $8.15 |
| Regular | DeepSeek · V4.1 Flash off-peak | $0.02 | $0.12 | $0.20 |
| Regular | Gemini Live · 20 s per request | $0.63 | $3.15 | $5.04 |
| Heavy | OpenAI Realtime | $5.94 | $29.68 | $47.50 |
| Heavy | OpenAI Realtime mini | $1.00 | $5.01 | $8.01 |
| Heavy | OpenRouter · Gemini 4 Neon | $1.80 | $9.01 | $14.41 |
| Heavy | Vercel AI Gateway · Gemini 4 Neon Fast | $3.28 | $16.42 | $26.27 |
| Heavy | DeepSeek · V4.1 Flash off-peak | $0.08 | $0.40 | $0.64 |
| Heavy | Gemini Live · 20 s per request | $2.90 | $14.49 | $23.18 |
| Regular | Gemini Live · 60 min per hour | $3.08 | $15.39 | $24.63 |

At 30 commands per hour, the Gemini example costs about $0.63 for 10 minutes of sharing and $3.08 if sharing stays active for the full hour. The five- and eight-hour totals repeat the same workload. A longer conversation can cost more as history grows.

## Published rates

USD per million tokens. The Realtime estimates use text output. Providers also charge for audio output when it is used.

| Model | Text input | Image input | Audio input | Text output |
| --- | ---: | ---: | ---: | ---: |
| [OpenAI GPT-Realtime-2.1](https://developers.openai.com/api/docs/models/gpt-realtime-2.1) | $4.00 | $5.00 | $32.00 | $24.00 |
| [OpenAI GPT-Realtime-2.1 mini](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini) | $0.60 | $0.80 | $10.00 | $2.40 |
| [Gemini 4 Live](https://aistudio.google.com/docs/models/gemini-4-live#pricing) and [Gemini 3.8 Live via OpenRouter](https://openrouter.ai/google/gemini-3.8-live) | $0.75 | $1.00 | $3.00 | $4.50 |
| [Google Gemini 4 Neon via OpenRouter](https://openrouter.ai/google/gemini-4-neon) | $3.00 | $3.00 | Local or $3.00 | $15.00 |
| [Vercel AI Gateway · Gemini 4 Neon Fast](https://vercel.com/ai-gateway/models/google/gemini-4-neon-fast) | $6.00 | $6.00 | Local | $30.00 |
| [DeepSeek V4.1 Flash, off-peak cache miss](https://api-docs.deepseek.com/quick_start/pricing/) | $0.15 | $0.15 | Local | $0.60 |

Gemini Live audio output costs $12 per million audio tokens. DeepSeek's off-peak rates depend on the provider's UTC schedule. ChatGPT via Codex uses [your plan allowance](https://learn.chatgpt.com/docs/pricing).

## Reproduce the estimates

Run `npm run costs`. The calculator includes a short system prompt, tool results, one or more screenshots per command, and conversation history. The OpenAI examples assume 75% cache hits for history. The Gemini example uses 25 audio tokens per second of sharing, one changed image every two seconds at 258 tokens per image, additional images after tool actions, and two seconds of audio output per command.

The standard gateway examples assume local Whisper. The OpenRouter estimate uses the provider's audio rate for voice clips. Model reasoning, retries, image size, cache behavior, taxes, and optional speech services can change the total. End Live sharing with **Stop** when you step away.
