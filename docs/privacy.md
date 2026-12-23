# Scend privacy

Use **Stop** in the bar or tray to end a task and its sharing session. Muting the mic can leave live screen sharing on. Automatic listening can start a session when Scend opens if you enabled it. With **Hold to talk** on, holding the shortcut opens the mic and letting go closes it.

Scend finds speech in the microphone's sound with a small model on your computer. That model sends and stores nothing. A live connection still receives the sound between sentences.

## Data sent to a connection

A model request can contain what you typed or said, screenshots, earlier messages, and desktop tool results. A live model can receive audio and screen updates between requests. With local Whisper, speech recognition happens on your computer. Requests that need a hosted model can still send the transcript and a screenshot. Optional cloud speech can receive up to 3,000 characters of each reply. See [Security](../SECURITY.md#what-is-sent) for the connection details.

With more than one screen on Windows, Scend can look at any of them, one at a time. It goes to the screen with the window in front, and the model can ask for another. With each screenshot the model also gets the names of up to five apps that show on each other screen. Settings > **Work area** limits Scend to one screen. Then it doesn't mention the others.

When the last task was stopped or paused, or the conversation started over, your next request also carries that task: what you asked, how it ended, the kinds of its last actions and its answer. It goes only to the connection that had the task, and is forgotten when Scend quits.

Your answer to a follow-up question goes to the same connection as the request. A spoken answer is turned into text on your computer by local Whisper. The question and answer are also kept with the unfinished task on your computer, so that "continue" remembers them.

On Windows, Scend looks at the field it just typed in to see whether the app completed the text, and after Enter in a browser it compares the address bar with the address it typed. This happens on your computer. What it reads there is not stored or sent; the model only hears that the address is different.

**Share control names with the model** is off by default. With it on, a model can receive accessibility labels and window titles. Windows tasks can also send hints for up to three folders mentioned by path. The first observation includes entries you named. Later hints report additions, removals, renames, or size changes at the top level. Hints omit unchanged neighbours, full paths, exact sizes, and file contents. Screenshots, your request, and approved tool results can still contain private information.

When a task looks finished, Scend sends one more screenshot, your request and a short list of its steps, with the text it typed, to the same connection and model, to check the result. This counts toward your usage. On long tasks with the automatic step limit, it sends the same kind of request after every 30 actions, to check for progress. If Scend has drawn or written on the screen, that screenshot includes it, with a line saying what it is. A request that was only a drawing or text on the screen skips the final check.

When an answer is long, Scend looks at a small picture of the screen for an empty spot close to the bar. It also checks whether an answer covers something, so it can go by itself. These pictures stay in memory on your computer and aren't sent anywhere.

To put a mark on the right button or word, Scend may take extra screenshots. On your computer it reads their text, finds the edges of icons and looks for empty space for the label. Those screenshots stay in memory and aren't sent anywhere. The model is told where the mark landed, or where the words were found if they appear more than once.

With the natural voice (Phonon), answers are turned into speech on your computer and sent nowhere. Its files are downloaded once from Hugging Face, when you press Download.

Speech recognition on your computer (Whisper or Parakeet) sends your voice nowhere. Its files are downloaded when you press Download: Whisper from GitHub and Hugging Face, Parakeet from the npm registry and Hugging Face.

## Data stored on your computer

The state of the last 20 tasks is kept so "continue" works after a restart. It holds your request, the conditions for being done, what the last check saw for each, the remaining steps and the names of the actions, including keys such as Escape or Delete that can undo work. It never holds screenshots, or the text Scend typed, except where the check quotes a few words of it.

Settings, workflow templates, preference notes, and task summaries can be stored as plain text. Home shows the requests in the local task log, with their actions and times. Clear them in **Settings > App > More > Task logs**. The log also keeps the reason a service gives for refusing a request, without your API key, pictures or anything it quotes. Saved API keys use system encryption where available. Remove saved keys and clear history before sharing an app profile. A hosted service has its own retention policy for data Scend sends.

Report model output with a redacted example and the Scend version. See [Security](../SECURITY.md) to report a vulnerability privately.
