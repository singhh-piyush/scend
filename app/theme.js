// The app theme is a setting: dark (the default) or light. Electron passes it
// to every window as prefers-color-scheme, so the light-dark() tokens in
// tokens.css follow it.
const themes = ["dark", "light"];

function themeName(value) {
  return themes.includes(value) ? value : "dark";
}

// Apply the saved theme. Call before windows open and after each change.
function applyTheme(nativeTheme, value) {
  nativeTheme.themeSource = themeName(value);
}

// The scheme to pass to token() for main-process colours.
function scheme(nativeTheme) {
  return nativeTheme.shouldUseDarkColors ? "dark" : "light";
}

module.exports = { themes, themeName, applyTheme, scheme };
