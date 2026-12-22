// Set the main display's scale, as Windows' own Settings page does. For the
// checks on GitHub's Windows machines: it changes the whole desktop.
//   node scripts/set-display-scale.js 150
const koffi = require("koffi");
const steps = [100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500];
const user = koffi.load("user32.dll");
const sizes = user.func(
  "long GetDisplayConfigBufferSizes(uint32, _Out_ uint32 *, _Out_ uint32 *)",
);
const query = user.func(
  "long QueryDisplayConfig(uint32, _Inout_ uint32 *, void *, _Inout_ uint32 *, void *, void *)",
);
const get = user.func("long DisplayConfigGetDeviceInfo(void *)");
const set = user.func("long DisplayConfigSetDeviceInfo(void *)");
const ok = (name, code) => {
  if (code) throw Error(`${name} failed with ${code}`);
};

const paths = [0],
  modes = [0];
ok("GetDisplayConfigBufferSizes", sizes(2, paths, modes)); // active paths
const path = Buffer.alloc(72 * paths[0]);
const mode = Buffer.alloc(64 * modes[0]);
ok("QueryDisplayConfig", query(2, paths, path, modes, mode, null));
// A request starts with its type, its size, and the display's adapter and id.
const request = (type, size) => {
  const buffer = Buffer.alloc(size);
  buffer.writeInt32LE(type, 0);
  buffer.writeUInt32LE(size, 4);
  path.copy(buffer, 8, 0, 12);
  return buffer;
};
const now = request(-3, 32);
ok("DisplayConfigGetDeviceInfo", get(now));
const [min, current, max] = [20, 24, 28].map((at) => now.readInt32LE(at));
console.log(
  `Scale ${steps[current - min]} %, up to ${steps[max - min]} % possible`,
);
const wanted = steps.indexOf(Number(process.argv[2]));
if (wanted < 0 || wanted + min > max) throw Error("That scale is not offered.");
const change = request(-4, 24);
change.writeInt32LE(wanted + min, 20);
ok("DisplayConfigSetDeviceInfo", set(change));
console.log(`Set to ${steps[wanted]} %`);
