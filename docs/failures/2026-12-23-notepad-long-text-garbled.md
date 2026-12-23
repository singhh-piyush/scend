# Notepad: text longer than about 20 characters comes out garbled

- **Task:** "Open Notepad, write this sentence and save it as sentence.txt", and a scripted typing check with no model
- **Date:** 23 December 2026
- **System:** Windows 11 (10.0.26300), two screens (1920 by 1080, and 1920 by 1200 at 150%)
- **Build:** main at 39aec27
- **App:** Notepad 11.2609.11.0
- **Provider:** GPT-6.1 Terra through Codex for the task, none for the check

## What happened

- Scend typed every character, but Notepad showed text such as "The quick brown fox tttttttttttthe .........". This happened in 6 of 6 scripted runs with sentences of more than about 20 characters. Texts of 16 characters or fewer were right.
- The result of the typing step only said that the screen had changed.
- Terra noticed the wrong text in the picture and wrote it again. The saved file was right, but the task became slow and met the 50 second limit of the test.
- Chrome, Edge and the file dialogs got the same texts right.

## Cause

Scend sends the text in small pieces with no time between the keys. This Notepad reads keys too slowly for that. The desktop benchmark did not show it, because its texts for Notepad are short.

## Tried

- 5 ms between keys: 1 of 3 runs was wrong with accents, Chinese and an emoji.
- 15 ms between keys: 3 of 3 right.
- An empty document can take the whole text at once: right each time.
