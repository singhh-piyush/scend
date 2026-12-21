const assert = require("node:assert/strict");
const { ipcMain, screen } = require("electron");
const { Guard } = require("../app/controls/guard");

// Exercise the real command handler, including the post-action read. Supply
// synthetic frames and intercept input before submitting any scroll command.
module.exports = async function testReplay({ bar, driver, send, check }) {
  const original = {
    scroll: driver.scroll,
    move: driver.move,
    physicalCursor: driver.physicalCursor,
    focus: driver.focus,
    active: driver.active,
    ownFocus: driver.ownFocus,
    isFocused: bar.isFocused,
    map: Guard.prototype.map,
    send: bar.webContents.send,
    cursor: screen.getCursorScreenPoint,
  };
  const scrolls = [];
  let frame = 0;
  try {
    driver.scroll = (dy) => scrolls.push(dy);
    driver.move = () => assert.fail("unexpected pointer movement");
    Guard.prototype.map = async () => [];
    // Move during the first scroll's result check. Starting a new action
    // batch for the next scroll would accept the new position as its origin.
    screen.getCursorScreenPoint = () => ({ x: frame >= 2 ? 180 : 100, y: 100 });
    if (process.platform === "win32")
      driver.physicalCursor = () =>
        screen.dipToScreenPoint(screen.getCursorScreenPoint());
    bar.webContents.send = function (channel, event, data) {
      if (channel !== "ui" || event !== "media")
        return original.send.apply(this, arguments);
      assert.equal(data.kind, "frame");
      ipcMain.emit(
        "result",
        { sender: bar.webContents, senderFrame: bar.webContents.mainFrame },
        data.id,
        "synthetic frame " + ++frame,
      );
    };
    // With no other foreground window, Windows can leave the bar focused.
    // Labels still display, but a mixed workflow must stop before any input.
    driver.focus = () => {};
    bar.isFocused = () => true;
    await send('save workflow visual ["label Ready"]');
    await check('message==="Saved visual"');
    await send("run workflow visual");
    await check('message==="Workflow complete"');
    await send('save workflow mixed ["label Ready","scroll down"]');
    await check('message==="Saved mixed"');
    await send("run workflow mixed");
    await check(
      'message==="Paused · Switch to the right window and try again."',
    );
    assert.equal(frame, 0);
    assert.deepEqual(scrolls, []);
    bar.isFocused = original.isFocused;
    console.log("Retained focus allows labels and blocks mixed workflows");
    // The pointer replay uses a stable synthetic foreground just like its
    // screen frames.
    if (driver.active) driver.active = () => "workflow-target";
    if (driver.ownFocus) driver.ownFocus = () => false;
    await send('save workflow twice ["scroll down","scroll down"]');
    await check('message==="Saved twice"');
    await send("run workflow twice");
    await check('message==="Paused · Pointer moved"');
    assert.deepEqual(scrolls, [600]);
    assert.equal(frame, 2);
    console.log("Pointer takeover stopped workflow replay after one scroll");
  } finally {
    driver.scroll = original.scroll;
    driver.move = original.move;
    if (process.platform === "win32")
      driver.physicalCursor = original.physicalCursor;
    driver.focus = original.focus;
    driver.active = original.active;
    driver.ownFocus = original.ownFocus;
    bar.isFocused = original.isFocused;
    Guard.prototype.map = original.map;
    screen.getCursorScreenPoint = original.cursor;
    bar.webContents.send = original.send;
  }
};
