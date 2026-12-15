/*
 * Runs on Greenhouse, Lever and Ashby job pages. Adds one button; on click it fills
 * the empty fields it recognises from the profile saved in the popup, attaches the
 * student's CV from InternCalling to the CV field when one was synced, outlines them
 * and tells the student to check the form. It never submits and sends nothing
 * anywhere: it only reads the details saved in this browser (chrome.storage.local),
 * typed in the popup or read from InternCalling.
 */
(function () {
  "use strict";
  const { plan, resumeIndex, schoolSearchIndex, exactOption, valueFor } = globalThis.InternCallingFields;
  const BUTTON_ID = "interncalling-fill";

  function labelOf(el) {
    if (el.id) {
      const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (label) return label.innerText;
    }
    const aria = el.getAttribute("aria-label");
    if (aria) return aria;
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      const text = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.innerText || "")
        .join(" ");
      if (text.trim()) return text;
    }
    // Lever: the label text sits next to the input inside one question block.
    const block = el.closest(".application-question, li, label");
    const title = block?.querySelector(".application-label, .text, label");
    return (title || block)?.innerText || "";
  }

  function describe(el) {
    return {
      tag: el.tagName,
      type: el.getAttribute("type") || (el.tagName === "SELECT" ? "" : "text"),
      id: el.id,
      name: el.getAttribute("name") || "",
      autocomplete: el.getAttribute("autocomplete") || "",
      role: el.getAttribute("role") || "",
      label: labelOf(el).slice(0, 200),
      value: el.type === "file" ? "" : el.value,
      files: el.type === "file" ? el.files.length : undefined,
      // A searchable list shows its choice next to the input, not in it.
      selected:
        el.getAttribute("role") === "combobox"
          ? el.closest(".select__control")?.querySelector(".select__single-value")?.textContent || ""
          : undefined,
      options:
        el.tagName === "SELECT"
          ? [...el.options].map((o) => ({ text: o.text, value: o.value }))
          : undefined,
    };
  }

  // React (Ashby, new Greenhouse) ignores a plain `el.value = ...`: set it through the
  // native setter and fire the events a person typing would fire.
  function setValue(el, value) {
    const proto = Object.getPrototypeOf(el);
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
    el.style.outline = "2px solid #2862CF";
    el.style.outlineOffset = "1px";
  }

  /** Put the saved CV into the CV field, as choosing the file by hand would. */
  function attachCv(cv) {
    if (!cv || cv.type !== "application/pdf" || !cv.data) return false;
    // CV inputs are often visually hidden behind an "Attach" button: no visibility filter.
    const inputs = [...document.querySelectorAll('input[type="file"]')];
    const index = resumeIndex(inputs.map(describe));
    if (index < 0) return false;
    const bytes = Uint8Array.from(atob(cv.data), (c) => c.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], cv.name || "CV.pdf", { type: "application/pdf" }));
    const input = inputs[index];
    input.files = transfer.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /**
   * Greenhouse's School search: type the university as a person would (the list only
   * opens on key presses), then pick the option named exactly like it. No exact
   * option: clear the search and leave the choice to the student.
   */
  async function pickSchool(elements, profile) {
    const wanted = valueFor("university", profile);
    const index = wanted ? schoolSearchIndex(elements.map(describe)) : -1;
    if (index < 0) return false;
    const el = elements[index];
    const setText = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    el.focus();
    let typed = "";
    for (const ch of wanted) {
      typed += ch;
      el.dispatchEvent(new KeyboardEvent("keydown", { key: ch, bubbles: true }));
      setText.call(el, typed);
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: ch }));
      el.dispatchEvent(new KeyboardEvent("keyup", { key: ch, bubbles: true }));
      await wait(15);
    }
    const listId = el.getAttribute("aria-controls") || `react-select-${el.id}-listbox`;
    for (let tries = 0; tries < 12; tries++) {
      await wait(250); // the options load while the student would be typing
      const options = [...(document.getElementById(listId)?.querySelectorAll('[role="option"]') || [])];
      const match = exactOption(options.map((option) => option.textContent), wanted);
      if (match >= 0) {
        options[match].click();
        const control = el.closest(".select__control");
        if (control) control.style.outline = "2px solid #2862CF";
        return true;
      }
    }
    setText.call(el, "");
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    el.blur();
    return false;
  }

  function visible(el) {
    return el.offsetParent !== null || el.getClientRects().length > 0;
  }

  function toast(text) {
    const note = document.createElement("div");
    note.setAttribute("role", "status");
    note.textContent = text;
    Object.assign(note.style, {
      position: "fixed",
      left: "16px",
      bottom: "64px",
      maxWidth: "320px",
      padding: "10px 14px",
      background: "#FFFBF0",
      color: "#29263B",
      border: "1px solid #B2BCDC",
      borderRadius: "8px",
      font: "14px/1.4 system-ui, sans-serif",
      zIndex: 2147483647,
    });
    document.body.appendChild(note);
    setTimeout(() => note.remove(), 6000);
  }

  async function fill() {
    // After the extension is reloaded or updated, a button left on an open page
    // belongs to the old version and can no longer read the saved details.
    let profile, cv;
    try {
      ({ profile, cv } = await chrome.storage.local.get(["profile", "cv"]));
    } catch {
      toast("InternCalling Autofill was updated. Reload this page, then press the button again.");
      return;
    }
    if (!profile || !profile.email) {
      toast("Connect the extension in InternCalling, or save your details in its popup first.");
      return;
    }
    const elements = [...document.querySelectorAll("input, select, textarea")].filter(visible);
    const steps = plan(elements.map(describe), profile);
    for (const { index, value } of steps) setValue(elements[index], value);
    const attached = attachCv(cv);
    const filled = steps.length + ((await pickSchool(elements, profile)) ? 1 : 0);
    const parts = [];
    if (filled) parts.push(`Filled ${filled} field${filled === 1 ? "" : "s"} (outlined in blue).`);
    if (attached) parts.push(`Attached your CV (${cv.name}).`);
    toast(
      parts.length
        ? `${parts.join(" ")} Check every answer${attached ? " and the CV" : ", add your CV"}, then submit it yourself.`
        : "No empty fields this extension can fill on this page."
    );
  }

  function addButton() {
    if (document.getElementById(BUTTON_ID)) return;
    const button = document.createElement("button");
    button.id = BUTTON_ID;
    button.type = "button";
    button.textContent = "Fill with InternCalling";
    // Bottom left: Greenhouse and others put the reCAPTCHA badge bottom right.
    Object.assign(button.style, {
      position: "fixed",
      left: "16px",
      bottom: "16px",
      padding: "10px 16px",
      background: "#2862CF",
      color: "#FFFBF0",
      border: "none",
      borderRadius: "8px",
      font: "600 14px system-ui, sans-serif",
      cursor: "pointer",
      zIndex: 2147483647,
    });
    button.addEventListener("click", fill);
    document.body.appendChild(button);
  }

  addButton();
  // Newer Greenhouse boards render the whole document with React. When React redraws
  // it (a hydration mismatch, for one) the button is dropped: put it back.
  new MutationObserver(() => {
    if (document.body && !document.getElementById(BUTTON_ID)) addButton();
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
