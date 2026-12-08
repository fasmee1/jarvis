'use strict';
// PLACEHOLDER: the phone remote (QR pairing + Cloudflare tunnel) was lost when uncommitted work was
// discarded; its real code (server, auth, tunnel, command) could not be recovered. main.js guards every
// use of `remote` with `remote &&`, so returning null keeps the app running with the phone remote off.
// Replace this file with the real lib/remote when it is rewritten.

/** @returns {null} no phone remote */
function createRemote() {
  return null;
}

module.exports = { createRemote };
