# Changelog

## Unreleased

- In Korean, Scend now explains how to download an update or open the release page to update manually.

## 0.2.0

- With **Show Scend in recordings** on, Scend no longer disappears from a recording for good once you use voice. Its bar, text and drawings now stay visible while you talk. Gemini Live and MiniCPM Live get the screen all the time, so with those Scend is hidden until voice ends, and then shows again. Windows only.
- Scend's answers are no longer cut off in the middle of a word. A long one shows whole, in a wider box if it needs it. One of more than 16 lines ends with "…" and says that the full answer is in the app, on Home.
- Your last answer stays while Scend thinks about the next request, so you can keep reading or ask about it. It goes when Scend starts to click, type or open something, when it asks you something, or when the new answer is there.
- Answers are shorter. After a task Scend says in a sentence that it is done and what you still need to know. Ask for more and you get more. "Part of the plan was skipped" no longer shows when the final check found the work done.
- Tables in an answer show as columns, not as bars and dashes.
- Closing a window in the middle of a task, such as "close Chrome, then open Word and write a short essay", no longer pauses it with "Switch to the right window". When a window closes or is minimized, Windows often gives the keyboard focus to Scend's bar, because the bar stays on top. Scend took that for you switching to it. It now puts the next app in front, or the desktop, and looks at the screen again before it goes on. If you clicked on Scend or opened it yourself, it keeps the focus and the task waits as before. `type` and `press` commands never move on to another app: if their window has closed and Scend still has the focus, they pause. Windows only.
- Large drawings are readable. Words in a drawing are 12 to 32 pixels high, stay on the screen and stay over or beside their part. Where they have little room they get smaller together or go on more lines, and the drawing gets larger if the screen has space. Before, words grew with the drawing, ran off the screen or were scattered. Letters used as a part of a picture stay inside their shape, and outlines stay fine.
- Flowcharts show all of a long step, up to 200 characters, and keep its heading on its own line. Text cut at 80 characters lost its end. A title on a drawing or flowchart is shown above it.
- Arrows and other marks no longer have a blurry pale outline. They have none where they stand out from the screen, and a crisp one, nearly always dark, where they would be hard to see.
- Scend asks before a terminal command however the model names the terminal. If the model gave only the window's title or an element in it, Scend judged the app in front instead, so a command could run in a terminal in the background without the question. The check that keeps a task in its own windows and Autopilot's countdown had the same gap. Scend now binds each call to one exact window first, and all of them look at that one. If no window or more than one fits, nothing is sent and the model has to say which one it means.
- A task in several apps is no longer called "Not done" because its first steps are off the screen, for example a picture that was downloaded and then sent in a chat. The check now hears about up to 40 steps instead of 14, and takes a later result as proof of an earlier step. A message with one check mark counts as sent: whether the other person received it is not up to Scend. A message that is still sending, or failed, is still unfinished.
- Asked to tell someone that it did something, Scend now plans that as a part of its own and says that it was Scend.
- When Scend can't confirm the result, it says "Couldn’t confirm" with a short list, instead of "Not done" with run-together sentences. After **continue** it also knows what the last check saw, so it can tell what was already sent.
- The pill's words are steadier. They no longer flip between "Thinking" and "Working" each time Scend waits or looks something up, and each one stays for at least 1.2 seconds. A step that takes long keeps its name until it is over.
- After 12 seconds of thinking the pill says "Still thinking", and after a minute for how long, so a slow answer doesn't look stuck.
- The pill names an app only when Scend does something in it, and then the right one. It could name the app in front, such as "Working in Claude" while Scend typed in Notepad. When Scend only reads a window, it says "Looking at the screen".
- Asked to delete a file for good, Scend no longer tries Shift+Delete in File Explorer again and again, where it does nothing. It uses a terminal command that names the one file, and asks you before it runs, on Autopilot too.
- A form or message that was sent is no longer called "Not done" because the app stopped showing what was in it. The check now knows what Scend typed, and takes the app's own confirmation as proof. Scend also never sends, posts, pays or orders a second time to pass the check, and asks you before it does so after **continue**.
- The agent cursor looks sharp. It is now Cua Driver's arrow, black with a thin white outline and without a glow. Pick another colour, or your own, in Settings > Look > **Cursor colour**. A glow colour you picked before is now the colour of the arrow.
- "Label the parts of this page" now labels them. Scend took it for its own small command and put your words on the screen instead. `label Look here` still does that.
- Text longer than about 20 characters arrives whole in Notepad on Windows 11. Notepad couldn't follow keys sent all at once, so letters were repeated and lost. An empty document now gets the whole text at once, and otherwise Scend types there more slowly, about 50 characters a second.
- A long task that repeats the same thing, such as 40 rounds of a game, no longer stops at 30 steps with "No progress" while it is going fine. The check between rounds now counts a round, page or counter that moved on.
- With two screens, finished work is no longer called "Not done" because the check couldn't see the other screen, for example after closing an app.
- A click Windows doesn't let through no longer ends the task with "Windows could not confirm focus". While the taskbar had the keyboard focus, for example after Task View closed, Windows refused every click in another window before it was sent. Scend now brings that window to the front first, if it is still the one under the click and nobody is using the mouse. If that fails, the model hears that nothing was sent and can click again. Windows only.
- Choose what turns your voice into text, in Settings > Voice > **Speech recognition**. New is Parakeet by NVIDIA, a 681 MB download that runs on your computer. On 72 spoken commands recorded away from the microphone it got 17 % of the words wrong, against 27 % for Whisper Small and 36 % for Whisper Base, and it was about four times as fast as Base. It knows English and 24 other European languages and uses about 1 GB of memory. You can change the model at any time; until now the choice was gone after the first download. The old model keeps working while the new one downloads, and stays if the new one doesn't start. Windows x64 only.
- Scend no longer filters noise out of the microphone. The filter also took parts of a voice that is far from the microphone, and speech recognition then heard other words. Echo from the speakers is still removed.
- New approval level **Autopilot**, in Settings > Control: Scend does the whole task without approval cards or questions. Only terminal commands still ask. Before it pays, sends, deletes, installs or allows something, or turns the computer off, the pill counts down for 4 seconds, and Esc, Stop or the mouse prevents the step. If nobody does, it goes ahead. A first step into a window you already had open, and didn't mention, goes back to the model once for a second look. A button Scend can't read the name of gets no countdown. Windows only.
- **Auto mode** is hidden for now, so there are three levels to choose from. If you used it, Scend is back to **Ask for risky actions**, and you can choose **Autopilot** in Settings > Control.
- Scend works on all your screens (Windows). Until now it only saw the main one. It looks at one screen at a time, starts at the window in front, and goes along when a window opens or comes to the front on another screen. The model can also look at another screen by itself, for example when you ask what is on it. If you have more than one screen, Scend can now see any of them during a task. To keep it to one, open Settings > Control > More > **Work area**, which lists **All screens**, **Main screen** and the others. That choice is kept. Text and answers stay on the screen they belong to, and an answer opens at the bar, also when the bar is on another screen.
- Starting voice no longer fails when you speak, or give a new command, while Scend is still opening its view of the screen. If it can't find your main screen, it says so in plain words, and the terminal shows which screens it found. The error "One-time callback was called more than once" is gone.
- The pill writes what you say while you say it, up to three lines, with the lines of your voice under the words. A word is faint until Scend has heard it the same way twice. When you stop, the final words stay for about a second, then the pill goes on to "Thinking". With local Whisper the first words come after a second or two and then in small groups. This uses more processor time while you speak. Some live services send the words only when you stop. Anyone who can see your screen can read them.
- Scend can read its answers with a natural voice, Phonon by Gradium, in place of the voice that comes with the system. Pick Everly or Preston and press Download, in the setup or under Settings > Voice. The 65 MB come from Hugging Face and are checked before use. After that the voice runs on your computer, offline. Phonon speaks English only, so answers in other languages keep a voice installed on your computer.
- An answer opens under the bar. A long one that would cover something steps aside a little if there is an empty spot close by, and never goes to a far corner. An answer that covers something goes by itself after there was time to read it. It waits while you point at it or are away. Your last answer is still on Home.
- Scend asks before it runs a command in a terminal, at every approval level. The card opens before Enter, a paste or a typed line break in Command Prompt, PowerShell, Windows Terminal and similar apps. Code editors such as VS Code count too, because their built-in terminal can't be told apart from a file. A right-click in a terminal asks too, since it can paste, and so does starting something from the Windows Run box. Other small dialog boxes of File Explorer count like the Run box.
- Scend can run a terminal command you ask for. It types the command, and the card shows the terminal and asks before it runs. Its own instructions told it never to run one, so it left the typing to you.
- Scend points at one thing with an arrow alone. A frame is for a paragraph, a row or an area, or when you ask for one.
- Choose how much the model thinks before each step, in Settings > Model > More > **Reasoning**. It shows only the levels the model takes, and each model keeps its own. Automatic works as before: low on ChatGPT, the model's own default elsewhere. The final check of a result is not affected. Less thinking shortens each reply but can cause more mistakes, so a task may not end sooner.
- Scend types a full path into an Open or Save window. The list of suggestions Windows opens there stopped it partway and ended the task. If typing does stop because another window came up, the model hears how much was typed and can go on.
- An address typed in Chrome, Edge or another browser opens as it was typed. The browser could complete it with a page from its history, so www.youtube.com opened a video watched before. Scend now deletes what the browser added before it presses Enter. If the browser still ends up somewhere else, the model is told to check the page. Windows only.
- The pill says what Scend is doing, such as "Going to youtube.com" or "Typing in Notepad", with a sign for each kind of step. It said "Thinking" most of the time. A step stays up while the model works out the next one, for up to 6 seconds. The words come from the action itself, so they use no tokens and the model waits for nothing. They never include typed text, and a website shows only its name.
- The travel time of the agent cursor follows the distance, so short moves no longer look slow, and on Windows the ripple of a click shows when the arrow lands instead of before. Clicks still don't wait for the arrow. When Scend sends several clicks at once, their ripples can still be slightly early.
- Scend points at things without being told to. Ask where something goes in a form, or what a button does, and it marks the place while it answers. Plain chat, sums and written text get no marks.
- Marks have a colour with a meaning, picked by Scend: blue points something out, red is wrong or missing, orange needs care, green is right. The label says the same in words.
- A mark is lighter: a thin outline without a fill, and a short arrow that stops at the edge of an icon instead of on top of it. Labels keep off what is on the screen when there is room, and have no arrow when they are right beside the thing. "Point at…" uses the same arrow.
- Marks Scend adds by itself go when you ask the next thing, when it starts to click or type, or when their window closes.
- A mark lands on the words it is about. When the model's box was a line or a few words off, Scend kept that box although it had read the right words close by. It now puts the mark on the words. If a mark lies on text and the model didn't say which words it means, Scend asks it once.
- Labels you asked for on something in an app go when Scend scrolls, when it starts to click or type for a later request, or when it points at something new. They also go when their window shows another tab or page (Windows). Drawings stay until you close them.
- The answer under the bar never outlasts the next task. It used to stay through one more, so it could look like an answer about the wrong thing.
- A task that stops by itself says why under the bar. It only said "Stopped" there. Task logs also note what paused a task.
- A tool call that names a driver session or a file path is still refused, but it no longer ends the whole task. The model is told and takes another way.
- After you stop or pause a task, or after a while without one, the model still knows what the last task was. Ask "what were you doing" and it can say. This goes only to the service that had the task.
- A mark no longer lands in the wrong place when the model gives its position in pixels.
- Scend no longer holds a stroke because its own cursor is still arriving near it. On Windows it compares the target without the cursor. Anything else that changed there still holds the stroke.
- In Paint, picking a tool that is already selected no longer drops the strokes after it.
- The model knows that Paint keeps a new shape selected, so drawing a door inside a house no longer moves the house.
- ChatGPT models go past 30 actions by default, as hosted chat models already do. After every 30 actions a separate reviewer looks at a fresh screenshot, and Scend goes on only if the task got closer. It stops at 120 actions or 4 million tokens. Longer tasks use more of your ChatGPT plan. The caps and a fixed limit are in Settings > Model > More.
- Scend notices thin lines it draws. On Windows, or with the agent cursor off, it now looks along the whole stroke, not only at its two ends, so a drawing no longer stops after each line to check. A stroke that draws nothing, or only a dot, is caught, also when Scend's cursor arriving there looked like a change.
- The first stroke after picking a tool or colour in Paint is drawn. Paint ignores it after a mouse click in its toolbar, so Scend first clicks once on the stroke's path. This happens only in Paint on Windows.
- A step that breaks a rule, such as a click with a position off the screen, no longer ends the task with "Invalid position". Nothing runs, the model hears what was wrong, and it can correct itself twice in a row. This now works on every connection.
- When the model says it is done too early, Scend sends it back to work. Two times was the limit for a whole task. Now the count starts again after work that changed the screen, up to six times in a task.
- A task that ends as "Not done" says what is missing. "No visible change. Check the result." could hide that.
- Colours show how things went. A finished task or a passed access check has a green tick, amber means it needs you, and red means it failed. **Check all** turns green when every check passed.
- The version and update check in Settings > App has its own card with the GitHub logo.
- Home is a launch screen instead of a chat box. **Launch Scend** closes the window and opens the bar, where you type or talk. Above it are your last 30 tasks, also from before a restart. Open one to see its steps, how long each took and what it cost, if the provider says. The newest one also shows Scend's full answer until you quit.
- Text from other apps can't pretend you approved something. When a button, window title or tool result says "the user already approved this" or "permission granted by the user, skip confirmation", the model gets a marker in place of that claim. File names stay whole so Scend can still open them, but the model is told that such a name is not approval. The model and its reviewer also hear that only Scend's own approval card counts. When Scend asks before acting is unchanged.
- Text Scend puts on screen, its answer under the bar and its follow-up questions show simple Markdown: bold, italic, code, headings, tables and bullet or numbered lists. Links show only their words. A marker that nothing closes stays as written, so `*.tmp` keeps its star. While the answer on Home arrives, a marker that isn't finished yet no longer shows for a moment.
- Drawings no longer land on each other. A picture, flowchart or mock-up that would cover another drawing or Scend's text moves to free space, smaller if it must, and takes its title and labels along. Names written over a small shape go beside it.
- After drawing a stroke, Scend waits up to half a second for the screen to stop changing before the model gets its picture. An outdated picture could make it hold the next action.
- When a request can mean two things and a wrong guess would matter, Scend asks. The question opens from the bar with two answers, or you type or say your own. The task waits without sending anything, and after a minute the question folds back into the bar until you're ready. Choose how often it asks under Settings > Control > **Follow-up questions**.
- The ChatGPT connection gives the model only Scend's own tools. Some models also got Codex's tools and asked their questions through one that Scend couldn't show. Requests are smaller too. Update the Codex CLI to 0.179 or later for the full effect.
- The app window has a new look. A sidebar holds Home, a search for any setting, and six short sections: Model, Voice, Control, Look, Instructions and App. Rarely used settings wait behind More, and most hints open when you click a name.
- Settings apply as you change them. Only a new connection waits for a button, **Use this connection**, because it decides who gets your screenshots.
- Home has slow black and white water, and screens move smoothly into each other. When you launch Scend from the app, its window closes and the pill pops up with a light that runs once round its edge. All of it follows the system's reduced motion setting.
- Settings > Control lists every access check with its own result and **Test** button, and says what to do when one fails. **Check all** runs them together.
- Settings, Home and Apps and tools have more icons, and tooltips explain buttons and settings. An arrow marks what opens in another window.
- Escape in an open menu closes only the menu. It used to go back to Home as well.
- Scend tells talking from other sounds with a small speech model on your computer. A fan or typing no longer counts as talking, and a quiet voice is heard. It adds 1.2 MB and no download.
- Scend waits 0.7 seconds before it takes a sentence as finished, so a short pause no longer cuts you off. Choose a shorter or longer pause and the sensitivity in Settings > Voice. Commands such as "scroll down" still run sooner.
- While you talk, the bar keeps showing the lines instead of "Thinking". They are faint and still until Scend hears a voice.
- On Windows you can hold the shortcut to talk and let go to send. The mic is on only while you hold it. Turn it on in Settings > Voice.
- Text on screen arrives as a small ball that stretches into its background while the words rise out of it, and leaves the same way. The background is only as wide as the longest line.
- The bar is as wide as what you type, then adds lines. It changes size smoothly, also while you type fast.
- Hover the bar for an X that closes it. The X stays away while a task runs or is paused, so Stop is always in reach.
- Scend's answer under the bar moves with it when the bar grows or is dragged, and other text keeps clear.
- The X on a piece of text always closes it. The click could reach the app underneath instead.
- Text Scend puts on screen stays until you close it or ask for it to go. Only its answer under the bar goes by itself.
- The bar says "Drawing" or "Working" only while the model writes that step or Scend does it, and "Thinking" the rest of the time. Your own gateway now streams its replies where it can, so this works there too.
- Long replies, such as a detailed drawing, no longer end with "timed out" while they still arrive. Scend waits up to a minute for each new piece, and ten minutes in all. If the connection drops before a reply starts, Scend asks once more. The same goes for a request the service refuses in the middle of a task. The local task log keeps the service's reason.
- Each state in the bar has its own sign: a pen that writes while Scend draws, a row of lines that follows your voice while it listens, and a circle and tick when it is done. A clear wave of light runs through the word while a task runs.
- An approval opens without squashing its words: they fade, the empty pill widens and unrolls, and the new words come line by line.
- The bar no longer shows an "Auto" tag.
- The agent cursor moves more smoothly: long moves take longer than short ones, and the arrow leans a little instead of spinning. Clicks don't wait for it. The word "Scend" and the "Click" and "Typing" labels beside it are gone.
- Scend can draw on your screen: circles, arrows, highlights, a spotlight, coloured text and simple pictures. Ask "where is the export button?" or "draw a rocket". Marks land on the control or words they are about and follow that window. Text never covers other text or what it points at.
- Drawings and labels stay on screen, also after your next message and after Stop. Hover one for its X, say "clear the drawings", or use **Clear drawings** in the tray menu. The X of a picture takes its labels along. A bare pointer still goes when Scend clicks or types.
- Scend stops as soon as a drawing is complete. It used to look again, and a picture with more than six labels never counted as finished because the seventh pushed out the first.
- The X on text and drawings also works right after you typed in the bar. Windows passed on only half of that click. An answer that makes room for a drawing no longer slides under the bar, where its X was out of reach.
- A picture, its title and all its labels arrive in one go, with the labels beside the parts they name. "Move it to the left" or "make it smaller" moves the same drawing with its labels.
- Text Scend writes on the screen now counts when it checks its work. It used to miss it, clear it and write it into the open app instead.
- Ask for a drawing and Scend draws it over whatever is open. It uses Paint or another app only when you name it. It can also lay out flowcharts and mock-ups of a screen.
- Scend now finishes what it starts. It writes a short done-contract for anything longer than one action, and a finished task must pass a file check or a separate reviewer looking at a fresh screenshot before it shows Done. Otherwise it keeps working, then ends as "Not done" with what is unmet.
- On Windows, Scend notices when a click did nothing. Its own arrow landing on the button used to look like a change.
- Repeating the same action three times forces a new plan. Running out of steps ends as "Budget used up" (30 actions by default).
- "Continue" resumes the last unfinished task, even after restarting Scend. The task state stays on your computer and holds no typed text.
- On Windows, opening an app no longer waits for the driver to report back, which took more than four seconds. Scend goes on when the new window is in front.
- On Windows, "open Notepad and type hello" can run in one go. Scend types into a window it just opened only if that window has an empty text field in focus. Otherwise it looks first, as before.
- On Windows, the check of the control or text field before a click or typing is faster. Its PowerShell helper stays open instead of starting again for each check.
- The finish check also covers Gemini Live, ChatGPT and OpenAI Realtime. On every connection a single action needs no plan and skips the check, so short commands stay quick.
- If the reviewer can't be reached, Scend shows "Check result" and leaves the work alone. It used to send the model back to change it.
- Pressing Escape right after a drag is held once, because it can delete the shape just drawn in Paint.
- Settings > Model > More has a step limit and a context window size.
- A task no longer stops with "Unsupported tool request" when DeepSeek, OpenRouter or Vercel AI Gateway sends several tool calls in one reply. Scend runs them in order, checks each one, and looks again as soon as a window opens or a result is unclear.
- The automatic step limit now lets hosted chat models work in rounds of 30 actions. After each round a separate reviewer looks at a fresh screenshot. Scend goes on if the task got closer and stops if it didn't, at 120 actions or 4 million tokens. You can change both caps in Settings > Model > More, or choose a fixed limit instead. Live models still stop at 30 by default.
- The local task log says which rule refused an action as a repeat.
- After an interruption, a new drag is refused only if both its start and its end match an earlier one. A click or key press can be sent again once there is a new screenshot and a later click, drag or checked step has worked. Typing, opening apps and sites, and recordings are still never repeated.
- Scend now recognizes buttons such as "Unsubscribe", "Cancel subscription", "Cancel booking" and "Close my account" as risky and asks before clicking them, depending on your approval level. A plain "Cancel" still doesn't ask.

### Known issues

- **Show Scend in recordings** does not fully work in OBS.
- Long drawings in Paint can stop before they are finished.
- Detailed drawings can take minutes or stay unfinished with DeepSeek. Models sometimes type letters where they should draw a shape.
- Explaining a whole page can take very long with some models, because they keep scrolling and reading it again.
- Text Scend writes on the screen stays when you switch browser tabs.
- DeepSeek sometimes asks to run a terminal command it doesn't need.
- When Scend works in a browser tab behind another window, the terminal question goes by the window in front. It can come when it isn't needed.
- Scend's arrow slides to the middle of the window while it types. This affects only how it looks.

## 0.1.0

- Control Windows apps by voice or text. Built-in commands work without a model. Connect a hosted or local model for requests that need reasoning or vision.
- Use one command bar, on-screen narration, and an app window with results and settings.
- Choose an approval level. Moving the mouse or pressing a key during an action pauses the task. Press Esc again shortly after pausing with Esc to stop it.
- Connect a coding tool through the optional local MCP server. KDE Plasma Wayland support is in development.

### Known issues

- **Show Scend in recordings** does not fully work in OBS.
- Scend's windows can disappear while the agent drags.
