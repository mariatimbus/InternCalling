/* Saves the student's details in chrome.storage.local; nothing leaves the browser. */
(function () {
  "use strict";
  const { PROFILE_KEYS } = globalThis.InternCallingFields;
  const form = document.getElementById("profile");
  const status = document.getElementById("status");

  function say(text) {
    status.textContent = text;
  }

  chrome.storage.local.get("profile").then(({ profile }) => {
    for (const key of PROFILE_KEYS) form.elements[key].value = profile?.[key] || "";
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const profile = {};
    for (const key of PROFILE_KEYS) profile[key] = form.elements[key].value.trim();
    if (!profile.email || !form.elements.email.checkValidity()) {
      say("Add a valid email first.");
      form.elements.email.focus();
      return;
    }
    await chrome.storage.local.set({ profile });
    say("Saved.");
  });

  document.getElementById("clear").addEventListener("click", async () => {
    await chrome.storage.local.remove("profile");
    form.reset();
    say("Your details were deleted from this browser.");
  });
})();
