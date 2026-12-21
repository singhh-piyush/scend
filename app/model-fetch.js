// Cloud model requests through Chromium's network stack instead of Node's.
// Chromium keeps connections warm between steps and races IPv4 and IPv6,
// which saves about a second per step on networks with slow IPv6. It also
// follows the system proxy, like the rest of the app's web traffic.
//
// The session is in memory only and never stores or sends cookies, so the
// requests carry the same headers and body as before and leave nothing on
// disk. Errors are mapped back to the Node codes the retry and messages use.
const codes = {
  ERR_NAME_NOT_RESOLVED: "ENOTFOUND",
  ERR_NAME_RESOLUTION_FAILED: "EAI_AGAIN",
  ERR_CONNECTION_REFUSED: "ECONNREFUSED",
  ERR_PROXY_CONNECTION_FAILED: "ECONNREFUSED",
  ERR_CONNECTION_TIMED_OUT: "UND_ERR_CONNECT_TIMEOUT",
  ERR_TIMED_OUT: "ETIMEDOUT",
  ERR_INTERNET_DISCONNECTED: "ENETDOWN",
  ERR_NETWORK_CHANGED: "ENETDOWN",
  ERR_ADDRESS_UNREACHABLE: "EHOSTUNREACH",
  ERR_CERT_DATE_INVALID: "CERT_HAS_EXPIRED",
  ERR_CERT_AUTHORITY_INVALID: "CERT_UNTRUSTED",
  ERR_CERT_COMMON_NAME_INVALID: "ERR_TLS_CERT_ALTNAME_INVALID",
  ERR_CERT_REVOKED: "CERT_REVOKED",
  ERR_CERT_INVALID: "CERT_REJECTED",
};

function networkError(error) {
  const name = /^net::(ERR_[A-Z0-9_]+)/.exec(error?.message || "")?.[1];
  if (!name) return error;
  return new TypeError("fetch failed", {
    cause: { code: codes[name] || name },
  });
}

// session: an Electron Session (or anything with the same fetch).
function modelFetch(session) {
  return async (url, options = {}) => {
    try {
      return await session.fetch(url, { ...options, credentials: "omit" });
    } catch (error) {
      throw networkError(error);
    }
  };
}

module.exports = { modelFetch, networkError };
