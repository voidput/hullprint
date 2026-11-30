// Site footer: the More panel (About / Privacy / Terms) and the referral-code copy button.
// Markup and the Fankit rules it must keep are in index.html.
const footer = document.getElementById("site-footer");
const more = document.getElementById("footer-more");
const toggle = document.getElementById("footer-toggle");
const privacy = document.getElementById("footer-privacy");
const copy = document.getElementById("referral-copy");
const icon = (el, name) => el.querySelector("use").setAttribute("href", `#i-${name}`);

let view; // undefined (folded) | "about" | "privacy" | "terms"
function setView(next) {
  view = next;
  const open = view !== undefined;
  more.hidden = !open;
  for (const p of more.querySelectorAll("[data-panel]")) p.hidden = p.dataset.panel !== view;
  for (const b of more.querySelectorAll("[data-view]")) {
    if (b.dataset.view === view) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  }
  toggle.setAttribute("aria-expanded", String(open));
  toggle.setAttribute("aria-label", open ? "Less about Hullprint" : "More about Hullprint");
  toggle.querySelector("span").textContent = open ? "Less" : "More";
  icon(toggle, open ? "chevron-down" : "chevron-up");
  privacy.setAttribute("aria-expanded", String(view === "privacy"));
}

toggle.addEventListener("click", () => setView(view === undefined ? "about" : undefined));
privacy.addEventListener("click", () => setView(view === "privacy" ? undefined : "privacy"));
for (const b of more.querySelectorAll("[data-view]")) b.addEventListener("click", () => setView(b.dataset.view));

// A click outside, or Escape, folds the panel again.
document.addEventListener("mousedown", (e) => { if (view !== undefined && !footer.contains(e.target)) setView(undefined); });
footer.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && view !== undefined) { setView(undefined); toggle.focus(); }
});

let copiedTimer = 0;
function setCopied(on) {
  icon(copy, on ? "check" : "copy");
  copy.title = on ? "Copied" : "Copy the code";
  copy.setAttribute("aria-label", on ? "Referral code copied" : "Copy referral code");
}
copy.addEventListener("click", () => {
  // When the clipboard is blocked the code is still on screen to select.
  navigator.clipboard?.writeText(document.getElementById("referral-code").textContent).then(() => {
    setCopied(true);
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => setCopied(false), 2000);
  }, () => {});
});
