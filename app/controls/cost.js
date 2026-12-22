// Decides whether a mistake would cost something. Local facts come first: the
// control's own name, the app in front and the key. A model can say that a step
// pays, sends or deletes, and that only ever adds a question. It can't remove one.
const declared = ["pay", "delete", "run", "send", "move", "agree"];
// The first match wins, so the most expensive reading is the one we ask about.
// "secret": a password, code or key is typed. "submit": a form is sent.
const order = [
  "pay",
  "delete",
  "run",
  "secret",
  "send",
  "submit",
  "record",
  "move",
  "agree",
];
const effects = ["none", ...declared];

// Words on buttons. Latin words need a boundary, so “Bookmarks” isn’t “Book”.
// Scripts without spaces match anywhere in the name.
const latin = {
  pay: [
    "pay(?:ment)?",
    "buy",
    "purchase",
    "check ?out",
    "subscribe",
    "donate",
    "transfer",
    "withdraw",
    "bid",
    "book(?: (?:now|it|this|room|flight|ticket|table).*)?",
    "reserve",
    "order(?: now)?$",
    "pre-?order",
    "upgrade",
    "renew",
    "rent",
    "top ?up",
    "add (?:funds|money|credit)",
    "start (?:my |your |a )?(?:free )?trial",
    "(?:place|complete|submit|confirm) (?:your |my |the )?(?:order|booking|payment|purchase)",
    "pagar",
    "comprar",
    "payer",
    "acheter",
    "commander",
    "bezahlen",
    "kaufen",
    "kostenpflichtig",
    "paga",
    "acquista",
    "betalen",
    "kopen",
    "оплатить",
    "купить",
    "zapłać",
    "kup",
  ],
  delete: [
    "delete",
    "remove",
    "erase",
    "trash",
    "discard",
    "uninstall",
    "wipe",
    "destroy",
    "don[’']?t save",
    "clear (?:all|history|data)",
    "empty (?:trash|bin|recycle bin)",
    "(?:close|deactivate) (?:my |your |this |the )?account",
    // Ending something you have. A plain “Cancel” only closes a dialog.
    "unsubscribe",
    "(?:cancel|end|stop) (?:my |your |this |the )?(?:(?:free |paid )?trial|subscription|membership)",
    "cancel (?:my |your |this |the )?(?:account|plan|order|booking|reservation|appointment|meeting|event)",
    "reset (?:all|everything|settings|device|this pc)",
    "format (?:disk|drive|card)",
    "eliminar",
    "borrar",
    "supprimer",
    "effacer",
    "löschen",
    "entfernen",
    "excluir",
    "apagar",
    "elimina",
    "verwijderen",
    "удалить",
    "usuń",
  ],
  send: [
    "send",
    "post",
    "publish",
    "share",
    "tweet",
    "invite",
    "enviar",
    "publicar",
    "compartir",
    "compartilhar",
    "envoyer",
    "publier",
    "partager",
    "senden",
    "veröffentlichen",
    "teilen",
    "invia",
    "pubblica",
    "condividi",
    "verzenden",
    "delen",
    "отправить",
    "опубликовать",
    "wyślij",
  ],
  submit: [
    "submit",
    "sign ?(?:in|up)",
    "log ?in",
    "register",
    "create (?:an |my |your |new )?account",
    "confirm",
    "se connecter",
    "s[’']inscrire",
    "iniciar sesi[oó]n",
    "registrarse",
    "anmelden",
    "registrieren",
    "bestätigen",
  ],
  move: ["move", "rename", "new folder with selection", "replace"],
  agree: [
    "allow",
    "authori[sz]e",
    "approve",
    "grant",
    "install",
    "sign(?: (?:now|here|document))?$",
    "deploy",
    "merge",
    "i agree",
  ],
};
const unspaced = {
  pay: /支付|付款|购买|購買|下单|下單|订购|訂購|結帳|结账|結賬|購入|注文|支払|予約する|결제|구매|주문|지불|ادفع|شراء|دفع|भुगतान|खरीद/u,
  delete:
    /删除|刪除|移除|清空|卸载|解除安裝|削除|消去|ゴミ箱|삭제|제거|비우기|حذف|हटाएं|मिटाएं/u,
  send: /发送|發送|傳送|发布|發佈|發布|分享|提交|送信|投稿|共有|公開|보내기|전송|게시|공유|제출|إرسال|نشر|مشاركة|भेजें|साझा/u,
  submit:
    /提交|登录|登錄|登入|注册|註冊|ログイン|サインイン|登録|로그인|회원가입/u,
  move: /移动|移動|重命名|重新命名|名前を変更|이동|이름 변경/u,
  agree:
    /授权|授權|允许|允許|批准|安装|安裝|許可|承認|インストール|허용|승인|설치/u,
};
const patterns = Object.entries(latin).map(([kind, words]) => [
  kind,
  RegExp(
    "(?<![\\p{L}\\p{N}])(?:" + words.join("|") + ")(?![\\p{L}\\p{N}])",
    "iu",
  ),
]);
// These look expensive but only open a page or sort a list.
const harmless =
  /^(?:orders|order (?:by|history)|posts$|bookings$|payments?$|shared|move (?:up|down))/i;
function named(name) {
  if (!name || harmless.test(name)) return null;
  for (const [kind, pattern] of patterns)
    if (pattern.test(name) || unspaced[kind]?.test(name)) return kind;
  return null;
}

// Match the program identifier.
const terminals =
  /terminal|iterm|warp|ghostty|kitty|alacritty|wezterm|hyper|tabby|rio\b|^(?:cmd|powershell|pwsh|conhost|wsl|bash|putty|mintty|openconsole)(?:\.exe)?$|vscode|^code(?: - insiders)?(?:\.exe)?$|cursor|todesktop|windsurf|vscodium|zed|jetbrains|idea64|pycharm|webstorm/i;
const messengers =
  /mobilesms|whatsapp|telegram|signal|slack|discord|teams|messenger|wechat|xinwechat|line\b|kakao|viber|skype|zoom|lark|feishu|dingtalk/i;
const mail = /apple\.mail|outlook|thunderbird|spark|airmail|olk(?:\.exe)?$/i;
const files = /apple\.finder|^explorer(?:\.exe)?$/i;
// Return or Space in a browser can send whatever form has focus.
const browsers =
  /chrome|msedge|firefox|brave|opera|vivaldi|arc\b|safari|chromium|librewolf|waterfox/i;
// Typed text that is a one-time code or an access key. Ordinary passwords
// are recognised by their field (the platform marks it), not by the text.
const secretText =
  /^\s*(?:\d{6,8}|(?:sk|pk|rk)[-_][\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|fw_\w{16,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|xox[abprs]-[\w-]{10,}|glpat-[\w-]{16,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}|[A-Za-z0-9+/_-]{32,}={0,2})\s*$/;
const looksSecret = (text) => secretText.test(String(text ?? ""));

const editing =
  /^(?:shift\+)?(?:tab|escape|left|right|up|down|home|end|pageup|pagedown|backspace|[a-z0-9,./=[\]-])$/i;
const commands =
  /^(?:primary|ctrl|alt|shift)(?:\+(?:primary|ctrl|alt|shift))?\+(?:tab|left|right|up|down|home|end|pageup|pagedown|[a-z0-9,./=[\]-])$/i;

// Return and Space press whatever is focused, so they need to know where.
function submits(step, app) {
  if (!app) return "unknown";
  if (terminals.test(app.id)) return "run";
  if (messengers.test(app.id)) return "send";
  // A model saying "no effect" can't take this question away in a browser.
  if (browsers.test(app.id)) return "submit";
  return step.effect === "none" ? null : "unknown";
}
function key(step, app, platform) {
  const chord = step.text.toLowerCase();
  if (chord === "enter" || chord === "space") return submits(step, app);
  if (chord === "shift+enter") return null;
  if (/\+enter$/.test(chord)) return "send";
  if (/(?:^|\+)(?:delete|backspace)$/.test(chord)) {
    if (chord === "backspace") return null;
    if (chord === "delete" && app && !files.test(app.id)) return null;
    return "delete";
  }
  if (mail.test(app?.id) && chord === "primary+shift+d") return "send";
  if (chord === "primary+alt+v") return "move";
  // A pasted line break runs the command in front of it.
  if (
    (!app || terminals.test(app.id)) &&
    /^(?:primary|ctrl)\+(?:shift\+)?v$/.test(chord)
  )
    return app ? "run" : "unknown";
  return editing.test(chord) || commands.test(chord) ? null : "unknown";
}

// Whether this step can run a command in a terminal. Every approval level asks
// for these, Auto included. What the model calls the step doesn't matter.
// Editors count too: their built-in terminal can't be told apart from a file.
const shellHosts =
  /^(?:explorer|searchhost|searchapp|searchui|startmenuexperiencehost)(?:\.exe)?$/i;
// "cmd /c …" in File Explorer's address bar or in Start runs at once.
const shellLine =
  /^\s*"?(?:[^"\s]*\\)?(?:cmd|powershell|pwsh|wsl|bash|wt)(?:\.exe)?"?\s+\S/i;
// A right-click in a console pastes, and a pasted line break runs the line.
// In an editor it opens a menu.
const editors =
  /vscode|^code(?: - insiders)?(?:\.exe)?$|cursor|todesktop|windsurf|vscodium|zed|jetbrains|idea64|pycharm|webstorm/i;
function runsCommand(step, app) {
  if (!app?.id) return false;
  // The Run box starts whatever is typed there, with Enter, with Space on its
  // button or with a click on it.
  if (app.box) {
    if (step.action.includes("click")) return step.action !== "right_click";
    if (step.action === "press")
      return /(?:^|\+)(?:enter|return|space)$/i.test(String(step.text).trim());
    if (step.action === "type" && /[\r\n]/.test(step.text)) return true;
  }
  if (step.action === "right_click")
    return terminals.test(app.id) && !editors.test(app.id);
  const text = String(step.text ?? "");
  if (step.action === "type")
    return terminals.test(app.id)
      ? /[\r\n]/.test(text)
      : shellHosts.test(app.id) && shellLine.test(text);
  if (step.action !== "press" || !terminals.test(app.id)) return false;
  // Enter in any combination, its Ctrl+M and Ctrl+J forms, and a paste, which
  // can hold a line break.
  return /(?:^|\+)(?:enter|return)$|^(?:primary|ctrl)\+[jm]$|^(?:primary|ctrl)\+(?:shift\+)?v$|^shift\+insert$/i.test(
    text.trim(),
  );
}

// Returns why this step could cost something, or null if it couldn't.
function cost(step, { item, app, field, platform = process.platform } = {}) {
  const found = [];
  const { action } = step;
  if (action === "record") found.push("record");
  if (declared.includes(step.effect)) found.push(step.effect);
  if (action === "click" || action === "double_click") {
    const kind = named(item?.name);
    if (kind) found.push(kind);
    // Nothing on this computer or in the request says what this click does.
    else if (!item && step.effect !== "none") found.push("unknown");
  }
  if (action === "press") found.push(key(step, app, platform));
  if (action === "type" && /[\r\n]/.test(step.text))
    found.push(submits(step, app));
  // `field` is the focused control; `secret` marks a password field.
  if (action === "type" && (field?.secret || looksSecret(step.text)))
    found.push("secret");
  return (
    order.find((kind) => found.includes(kind)) ||
    (found.includes("unknown") ? "unknown" : null)
  );
}

// A video playing on this computer could say “Allow”. Money, deletion and
// terminal commands need a hand, and so does a click nobody can name.
function needsHand(step, kind, item) {
  return (
    ["pay", "delete", "run", "secret", "unknown"].includes(kind) ||
    (step.action.includes("click") && !item)
  );
}
module.exports = { cost, runsCommand, effects, named, needsHand, looksSecret };
