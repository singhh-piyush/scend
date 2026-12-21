-- Copy the lines you want into ~/.config/hypr/bindings.lua.
-- Change the chords if your keymap already uses them.
o.bind("SUPER + ALT + O", "Open Scend", "scend")
o.bind("SUPER + ALT + ESCAPE", "Stop Scend", "scend --stop")

hl.window_rule({
    name = "scend-bar",
    match = { title = "^Scend$" },
    float = true,
    pin = true,
    move = { "monitor_w * 0.5 - window_w * 0.5", 40 },
})
hl.window_rule({
    name = "scend-annotations",
    match = { title = "^Scend Overlay$" },
    float = true,
    no_focus = true,
    no_initial_focus = true,
    move = { 0, 0 },
    size = { "monitor_w", "monitor_h" },
})
