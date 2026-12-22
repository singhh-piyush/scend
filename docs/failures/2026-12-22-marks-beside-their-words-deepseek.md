# Marks beside their words, and an old answer on screen

- **Task:** "open the only bookmark and explain everything there", then "open the simpsons wikipedia and scroll slowly so i can read it, label some cool things"
- **Date:** 22 December 2026, 17:18 to 17:27 UTC
- **System:** Windows 11 (10.0.26300)
- **Provider:** DeepSeek v4.1 Flash on Fireworks (custom gateway), reasoning on high
- **Build:** main at 87d01e7

## What happened

1. Boxes lay a line above or below their text in Partner Center. On Wikipedia "821 episodes" was boxed about 60 px too far right, and "D'oh!" circled other words two lines up. An arrow about Danny Elfman pointed at an unrelated paragraph.
2. Labels stayed during later tasks.
3. The answer to the request before was still under the bar.
4. After a stopped task, "what are you doing" got "Nothing yet".

## Causes

1. The model's boxes are imprecise, and Scend did not correct them. When it had read the right words within 40 thousandths of the screen of the model's box, it kept the model's box. In a page drawn for the test, with boxes 20 to 63 px off, 0 of 44 were put right.
2. Labels the person asked for stayed until they were closed.
3. The answer was kept through one more request on purpose, so it could still be changed.
4. Stop closes the connection, and the conversation went with it. A stopped or paused task was never part of it.

## Not known

- Whether the model gave the words with its marks in these two tasks. Task logs don't hold that.
- Three drawing requests at 17:09, 17:10 and 17:14 ended with "Custom gateway reached its reply limit" after about 42,000 tokens. Not looked into here.
