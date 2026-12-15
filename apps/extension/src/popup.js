/*
 * Shows the student's details and where they come from. Connected: they were read
 * from InternCalling (see sync.js) and "Sync from InternCalling" reads them again
 * while the site's token lasts. Not connected: the student types them here. Either
 * way they stay in chrome.storage.local, and the student can edit or delete them.
 */
(function () {
  "use strict";
  const { PROFILE_KEYS } = globalThis.InternCallingFields;
  const form = document.getElementById("profile");
  const status = document.getElementById("status");

  const accountStatus = document.getElementById("account-status");
  const accountActions = document.getElementById("account-actions");
  const cvStatus = document.getElementById("cv-status");
  const ERRORS = {
    expired: "Your InternCalling sign-in here has expired. Open InternCalling to sync again.",
    unauthorized: "InternCalling did not accept the sign-in. Open InternCalling and connect again.",
    unavailable: "InternCalling could not be reached. Try again in a moment.",
  };

  function say(text) {
    status.textContent = text;
  }

  async function load() {
    const { profile, profileSource, syncedAt, cv } = await chrome.storage.local.get([
      "profile",
      "profileSource",
      "syncedAt",
      "cv",
    ]);
    for (const key of PROFILE_KEYS) form.elements[key].value = profile?.[key] || "";
    const connected = profileSource === "interncalling";
    accountActions.hidden = !connected;
    accountStatus.textContent = connected
      ? `Connected to InternCalling. Last synced ${new Date(syncedAt).toLocaleString()}.`
      : "Not connected to InternCalling: type your details below.";
    cvStatus.hidden = !connected;
    cvStatus.textContent = cv
      ? `CV: ${cv.name} (${Math.max(1, Math.round(cv.size / 1024))} KB), attached when you fill a form.`
      : "No CV yet: upload a PDF on your InternCalling profile, then sync.";
  }

  document.getElementById("sync").addEventListener("click", async () => {
    const reply = await chrome.runtime.sendMessage({ type: "interncalling:sync" });
    if (reply?.ok) {
      await load();
      say(`Your details${reply.cv ? " and CV" : ""} were read again from InternCalling.`);
    } else {
      say(ERRORS[reply?.error] || ERRORS.unavailable);
    }
  });

  document.getElementById("disconnect").addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ type: "interncalling:disconnect" });
    await load();
    say("Disconnected. The details read from InternCalling were deleted from this browser.");
  });

  load();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const profile = {};
    for (const key of PROFILE_KEYS) profile[key] = form.elements[key].value.trim();
    if (!profile.email || !form.elements.email.checkValidity()) {
      say("Add a valid email first.");
      form.elements.email.focus();
      return;
    }
    // An edit here stays until the next sync from InternCalling. It goes through the
    // service worker so that a sync already in flight cannot overwrite it.
    const reply = await chrome.runtime.sendMessage({ type: "interncalling:save", profile });
    say(reply?.ok ? "Saved." : "Could not save. Try again.");
  });

  // Deleting goes through the service worker, which also cancels a sync in flight:
  // removing the storage here would let that sync write the details back.
  document.getElementById("clear").addEventListener("click", async () => {
    const reply = await chrome.runtime.sendMessage({ type: "interncalling:erase" });
    await load();
    say(reply?.ok ? "Your details were deleted from this browser." : "Could not delete. Try again.");
  });
})();
