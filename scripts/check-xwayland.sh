#!/usr/bin/env bash
# Run only on an isolated Linux runner. Weston supplies real Wayland and
# XWayland sockets. The Hyprland session signature selects our startup path.
set -euo pipefail
image=$(realpath "$1")
export XDG_RUNTIME_DIR
XDG_RUNTIME_DIR=$(mktemp -d)
export XDG_CONFIG_HOME="$XDG_RUNTIME_DIR/config" XDG_CACHE_HOME="$XDG_RUNTIME_DIR/cache"
export WAYLAND_DISPLAY=scend-test XDG_SESSION_TYPE=wayland
export XDG_CURRENT_DESKTOP=Hyprland HYPRLAND_INSTANCE_SIGNATURE=fixture
log="$XDG_RUNTIME_DIR/weston.log"
weston --backend=headless-backend.so --socket="$WAYLAND_DISPLAY" --idle-time=0 \
  --width=3840 --height=1080 --xwayland --log="$log" &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
for i in {1..100}; do
  if grep -q 'xserver listening on display' "$log" 2>/dev/null; then break; fi
  sleep 0.1
done
cat "$log"
export DISPLAY
DISPLAY=$(sed -n 's/.*xserver listening on display \(:[0-9]*\).*/\1/p' "$log" | head -1)
test -n "$DISPLAY"
# Avoid FUSE on hosted runners, including on the relaunch via $APPIMAGE.
export APPIMAGE_EXTRACT_AND_RUN=1
launch() {
  "$image" --disable-gpu "$@" &
}
# A fresh profile opens the Scend window first; the bar is the other
# visible window with the same title.
visible() {
  xdotool search --onlyvisible --name '^Scend$' 2>/dev/null || true
}
fail() {
  echo "$1"
  cat "$log"
  exit 1
}
desktop=
expect_desktop() {
  for i in {1..120}; do
    ids=$(visible)
    if [[ "$ids" =~ ^[0-9]+$ ]]; then
      desktop=$ids
      xdotool getwindowgeometry "$desktop"
      return
    fi
    sleep 0.25
  done
  fail "Expected the Scend window"
}
expect_bar() {
  for i in {1..120}; do
    ids=$(visible | grep -vx "$desktop" || true)
    if [[ "$1" == visible && "$ids" =~ ^[0-9]+$ ]]; then
      xdotool getwindowgeometry "$ids"
      return
    fi
    if [[ "$1" == hidden && -z "$ids" ]]; then return; fi
    sleep 0.25
  done
  fail "Expected bar $1"
}
# Ctrl+Space is the global shortcut Scend registers under XWayland.
open_bar() {
  xdotool key --clearmodifiers ctrl+space
}
launch
expect_desktop
open_bar
expect_bar visible
launch --stop
expect_bar hidden
open_bar
expect_bar visible
