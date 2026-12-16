(() => {
  "use strict";

  const THEME_KEY = "piano_theme_v1";
  const html = document.documentElement;
  const themeBtn = document.getElementById("themeToggleBtn");
  const sunIcon = document.getElementById("themeSunIcon");
  const moonIcon = document.getElementById("themeMoonIcon");
  const langSelect = document.getElementById("langSelect");
  const navToggleBtn = document.getElementById("navToggleBtn");
  const mobileDrawer = document.getElementById("mobileDrawer");
  const yearSpan = document.getElementById("yearSpan");
  const contactForm = document.getElementById("contactFeedbackForm");
  const formResult = document.getElementById("formResult");

  if (yearSpan) yearSpan.textContent = String(new Date().getFullYear());

  function applyTheme(theme) {
    html.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
    if (sunIcon && moonIcon) {
      sunIcon.toggleAttribute("hidden", theme === "day");
      moonIcon.toggleAttribute("hidden", theme !== "day");
    }
    if (themeBtn) themeBtn.setAttribute("aria-pressed", String(theme === "day"));
  }

  // User preference locked in PLAYBOOK.md: Light/Day first by default, Dark second
  applyTheme(localStorage.getItem(THEME_KEY) || "day");

  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      applyTheme(html.dataset.theme === "day" ? "night" : "day");
    });
  }

  if (langSelect) {
    langSelect.addEventListener("change", () => {
      const code = langSelect.value;
      window.location.href = code === "en" ? "/" : `/${code}/`;
    });
  }

  if (navToggleBtn && mobileDrawer) {
    navToggleBtn.addEventListener("click", () => {
      const open = mobileDrawer.hidden;
      mobileDrawer.hidden = !open;
      navToggleBtn.setAttribute("aria-expanded", String(open));
    });
  }

  if (contactForm && formResult) {
    contactForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const data = new FormData(contactForm);
      const name = String(data.get("name") || "").trim();
      const topic = String(data.get("topic") || "Feedback");
      const message = String(data.get("message") || "").trim();
      if (!name || message.length < 5) {
        formResult.textContent = "Please enter your name and a brief message (at least 5 characters).";
        formResult.hidden = false;
        return;
      }
      const subject = encodeURIComponent(`[PianoGameOnline ${topic}] from ${name}`);
      const body = encodeURIComponent(`${message}\n\nSubmitted from: ${window.location.href}`);
      formResult.textContent = `Thank you, ${name}! Your feedback is ready. `;
      const link = document.createElement("a");
      link.href = `mailto:kpimple234+piano@gmail.com?subject=${subject}&body=${body}`;
      link.textContent = "Click here to send via your email app";
      formResult.appendChild(link);
      formResult.appendChild(document.createTextNode("."));
      formResult.hidden = false;
      contactForm.reset();
    });
  }

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    });
  }
})();
