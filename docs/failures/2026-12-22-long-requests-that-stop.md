# Long requests that keep thinking, then stop

- **Date:** 22 December 2026
- **System:** Windows 11 (10.0.26300)

## Bookmark task, DeepSeek v4.1 Flash on Fireworks, reasoning high

One request: open a bookmark, ask which account at the sign-in, then explain and label the page.

- 17:18 UTC: 44 steps, 166 s, 1.26 million tokens, ended "Paused". The longest single wait was 21 s. The log did not say what paused it.
- 17:21 UTC, continued: 37 steps, 137 s, 1.07 million tokens, ended "Cancelled", which is what pressing the shortcut during a task does.
- No step limit was reached and no request hung. The model scrolled and read the whole page again and again, with a slow reply each time. Nothing told it that the page was explained well enough.
- The bar said only "Stopped" or "Paused".

**Changed:** a task that stops by itself says why under the bar, and logs note what paused a task. The repeated reading itself is not fixed.

## The same shape, gpt-6.1-terra

One request on Wikipedia: read a page, ask which owl, open it, explain and label the page.

- Ended "Stopped" after 4 steps with "Use Apps & tools for files or other sessions." The model had put a session name or file path in a `browser_prepare` call, and the refusal ended the task. **Changed:** it is still refused, but the model is told and takes another way. The next run finished in 65 s and 9 steps, and did not make that call again.

## Other failures the same evening, gpt-6.1-terra

- **34 rounds of a word game:** "Stopped · No progress" at 30 steps, with 26 rounds done. The check at 30 steps wants one more condition met or named progress, and the request had only one condition. Not fixed.
- **Marks on the wrong page:** marks stayed when the person changed to another Chrome tab. **Changed:** they go. Text Scend wrote on the screen still stays.
- **Run a PowerShell command:** the model said it can't run commands. Its instructions forbid terminal commands, although Scend now has an approval card for them. **Changed:** it runs them once the card is allowed.
- **The card for a command came twice:** the first yes was dropped with "The target changed on screen", because the picture was taken before the command was typed. **Changed:** the picture is taken after, so the card shows the line that will run.
- **"Open www.youtube.com in this Chrome window":** opened the default browser first. Not fixed.
