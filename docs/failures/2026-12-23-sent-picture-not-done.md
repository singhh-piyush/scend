# Picture downloaded and sent in a chat, but reported as "Not done"

- **Task:** Find a funny meme in Firefox, download it, and send it in a WhatsApp chat "with a funny caption and a message saying that you sent it".
- **Date:** 23 December 2026, one run
- **System:** Windows 11 (10.0.26300), two screens
- **Build:** main at 2b1315c
- **Provider:** GPT-6.1 Terra through Codex

## What happened

The picture was downloaded and sent with a caption. The review turned it down three times, and the task ended as "Not done". No text said that Scend had sent it.

## Why it matters

The notice ends with "Say continue". Someone who does that could send the same picture twice.

## Cause

- **Download:** the review wanted to see it on the last screen, which showed the chat. It also heard about the last 14 steps only, waits included, so the step that typed the file name was gone.
- **Sent:** the plan said "delivered", and the message had one check mark. The review took that as not delivered.
- **Missing text:** the plan put the caption and the message into one condition and dropped who sent it.

## After the fix

The real reviewer (GPT-6.1 Terra) judged pictures of a made-up chat:

- The same order of steps as in the log: accepted 3 of 3. The old text turned it down 3 of 3 times, because of the download.
- Message missing, still sending, failed, typed but not sent, and no picture: judged right 15 of 15.

Asked for a plan for this request, the model named Scend as the sender 4 of 4 times, and 0 of 2 times with the old text.

On the desktop, with a test page in place of the chat (one run each):

- The whole task finished, with one message sent that names Scend.
- "Continue" on a chat where everything was already sent finished without sending anything again.

## Still open

- The caption and the message can still share one message.
