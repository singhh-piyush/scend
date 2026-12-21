function website(value) {
  if (typeof value !== "string" || value.length > 270) return;
  const text = value.trim().toLowerCase();
  const host = text.replace(/^https:\/\//, "").replace(/\/$/, "");
  // Only a public-looking HTTPS origin. No path, ports, credentials,
  // query, local address, non-web protocols or command line arguments.
  if (!host.includes(".") || host.length > 253 || !/^[a-z0-9.-]+$/.test(host))
    return;
  const labels = host.split(".");
  if (
    !/^[a-z]{2,63}$/.test(labels.at(-1)) ||
    /^(?:exe|cmd|bat|msi|ps1|lnk|app|local|internal|localhost|test|invalid|lan|home|arpa|onion)$/.test(
      labels.at(-1),
    ) ||
    labels.some(
      (l) =>
        !l ||
        l.length > 63 ||
        l.startsWith("-") ||
        l.endsWith("-") ||
        l.startsWith("xn--"),
    )
  )
    return;
  return { action: "visit", text: "https://" + host + "/" };
}
// An explicit navigation command carries its own destination. Product
// names and natural language requests are for the connected model.
function webCommand(text) {
  const match = /^(?:visit|va sur|go to) (https:\/\/[a-z0-9.-]+\/?)$/u.exec(
    text,
  );
  if (match) return website(match[1]);
}
async function openWebsite(
  cua,
  url,
  signal,
  external,
  platform = process.platform,
) {
  if (website(url)?.text !== url || !url)
    throw Error("Invalid website address.");
  signal.throwIfAborted();
  // Windows supports URL-only launches. Other platforms require a target
  // application identifier. Delegate the HTTPS association to the OS there.
  if (platform === "win32") {
    await cua.call("launch_app", { urls: [url] }, signal);
  } else await external(url);
  signal.throwIfAborted();
}
module.exports = { website, webCommand, openWebsite };
