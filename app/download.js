// Downloads with a pinned size and SHA-256, shared by Whisper
// (whisper-install.js) and Phonon (phonon.js).
const fs = require("node:fs");
const fsp = fs.promises;
const path = require("node:path");
const crypto = require("node:crypto");

class ChecksumError extends Error {
  constructor() {
    super("The download didn’t match its checksum. Nothing was installed.");
    this.code = "DOWNLOAD_CHECKSUM";
  }
}

// Streams to a .part file, hashing as it goes. Only a file with the
// pinned size and hash is moved into place.
async function download(
  url,
  dest,
  { size, sha256 },
  { fetch = globalThis.fetch, signal, progress } = {},
) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const part = dest + ".part";
  const res = await fetch(url, { redirect: "follow", signal });
  if (!res.ok || !res.body)
    throw Error("Download failed. Check your connection and try again.");
  const hash = crypto.createHash("sha256");
  const out = fs.createWriteStream(part);
  let received = 0;
  try {
    for await (const chunk of res.body) {
      signal?.throwIfAborted();
      hash.update(chunk);
      received += chunk.length;
      if (received > size) throw new ChecksumError();
      if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
      progress?.(received, size);
    }
    await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
    if (received !== size || hash.digest("hex") !== sha256)
      throw new ChecksumError();
    await fsp.rename(part, dest);
  } catch (e) {
    out.destroy();
    await fsp.rm(part, { force: true });
    throw e;
  }
}
module.exports = { download, ChecksumError };
