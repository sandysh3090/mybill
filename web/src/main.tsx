import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "./App";
import "./styles.css";

const queryClient = new QueryClient();

function keyboardLift() {
  const viewport = window.visualViewport;
  if (!viewport) return 0;
  const keyboard = Math.max(0, window.innerHeight - viewport.height);
  const nav = document.querySelector(".nav")?.getBoundingClientRect().height || 0;
  const bar = document.querySelector(".composer-bar")?.getBoundingClientRect().height || 0;
  const accessory = fieldNav.hidden ? 0 : 44;
  return Math.max(0, Math.round(keyboard - nav - bar + accessory));
}

function easeFieldIntoView(field: HTMLElement) {
  const block = field.closest(".field") || field;
  const scroller = field.closest(".composer-body");
  if (!(scroller instanceof HTMLElement)) return;
  const fieldBox = block.getBoundingClientRect();
  const box = scroller.getBoundingClientRect();
  const accessory = fieldNav.hidden ? 0 : 44;
  const visibleBottom = Math.min(box.bottom, (window.visualViewport?.height || window.innerHeight) - accessory) - 12;
  if (fieldBox.bottom <= visibleBottom && fieldBox.top >= box.top) return;
  const delta = fieldBox.bottom > visibleBottom ? fieldBox.bottom - visibleBottom : fieldBox.top - box.top;
  scroller.scrollTo({ top: Math.max(0, scroller.scrollTop + delta), behavior: "smooth" });
}

function keyboardHasFieldNav() {
  const ua = navigator.userAgent;
  const iPadAsMac = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  return /iPad|iPhone|iPod/.test(ua) || iPadAsMac;
}

const TEXT_FIELDS = "input:not([type='checkbox']):not([type='radio']):not([type='file']):not([type='button']):not([type='submit']):not([type='hidden']), textarea";

function textFields() {
  return [...document.querySelectorAll<HTMLElement>(TEXT_FIELDS)].filter((field) => {
    if ((field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && field.disabled) return false;
    const box = field.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  });
}

document.querySelector(".field-nav")?.remove();
const fieldNav = document.createElement("div");
fieldNav.className = "field-nav";
fieldNav.hidden = true;
fieldNav.innerHTML = `<button type="button" data-move="-1" aria-label="Previous field">↑</button><button type="button" data-move="1" aria-label="Next field">↓</button><button type="button" data-done="1">Done</button>`;
document.body.appendChild(fieldNav);
let lastField: HTMLElement | null = null;
let holdingNav = false;
fieldNav.querySelectorAll("button").forEach((button) => {
  button.addEventListener("pointerdown", (event) => event.preventDefault());
  button.addEventListener("mousedown", (event) => event.preventDefault());
});
fieldNav.addEventListener("pointerdown", () => {
  holdingNav = true;
});
fieldNav.addEventListener("pointerup", () => {
  holdingNav = false;
});
fieldNav.addEventListener("pointercancel", () => {
  holdingNav = false;
});

function placeFieldNav() {
  const viewport = window.visualViewport;
  if (!viewport || fieldNav.hidden) return;
  fieldNav.style.top = `${Math.round(viewport.offsetTop + viewport.height - 44)}px`;
}

function refreshFieldNav() {
  const fields = textFields();
  const index = fields.indexOf(currentField() as HTMLElement);
  const previous = fieldNav.querySelector<HTMLButtonElement>("[data-move='-1']");
  const next = fieldNav.querySelector<HTMLButtonElement>("[data-move='1']");
  if (previous) previous.disabled = index <= 0;
  if (next) next.disabled = index < 0 || index >= fields.length - 1;
  const touch = window.matchMedia("(pointer: coarse)").matches || keyboardLift() > 80;
  fieldNav.hidden = keyboardHasFieldNav() || !touch || index < 0 || fields.length < 2;
  placeFieldNav();
}

function currentField() {
  const active = document.activeElement;
  if (active instanceof HTMLElement && textFields().includes(active)) return active;
  return lastField;
}

function moveField(direction: number) {
  const fields = textFields();
  const index = fields.indexOf(currentField() as HTMLElement);
  const next = fields[index + direction];
  if (next instanceof HTMLElement) {
    lastField = next;
    next.focus();
  }
  refreshFieldNav();
}

fieldNav.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest("button");
  if (!button) return;
  if (button.dataset.done) {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    fieldNav.hidden = true;
    document.documentElement.style.setProperty("--keyboard", "0px");
    return;
  }
  moveField(Number(button.dataset.move));
});

window.visualViewport?.addEventListener("resize", placeFieldNav);
window.visualViewport?.addEventListener("scroll", placeFieldNav);

let settleTimer = 0;
function settleTypingField(field: HTMLElement) {
  const run = () => {
    const lift = field.closest(".composer-body") ? keyboardLift() : 0;
    document.documentElement.style.setProperty("--keyboard", `${lift}px`);
    requestAnimationFrame(() => easeFieldIntoView(field));
  };
  window.clearTimeout(settleTimer);
  if (keyboardLift() > 80) run();
  else settleTimer = window.setTimeout(run, 280);
}

window.visualViewport?.addEventListener("resize", () => {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.closest(".composer-body")) settleTypingField(active);
});
document.addEventListener("focusin", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
  const fields = textFields();
  const index = fields.indexOf(target);
  if (target instanceof HTMLInputElement && index >= 0) target.enterKeyHint = index < fields.length - 1 ? "next" : "done";
  lastField = target;
  refreshFieldNav();
  if (target.closest(".composer-body")) settleTypingField(target);
});
document.addEventListener("keydown", (event) => {
  if (keyboardHasFieldNav()) return;
  if (event.key !== "Enter" || event.shiftKey) return;
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  const fields = textFields();
  const index = fields.indexOf(target);
  if (index < 0 || index >= fields.length - 1) return;
  event.preventDefault();
  fields[index + 1].focus();
});
document.addEventListener("focusout", () => {
  window.setTimeout(() => {
    const active = document.activeElement;
    if (holdingNav || (active instanceof HTMLElement && (active.closest(".composer-body") || active.closest(".field-nav")))) {
      refreshFieldNav();
      return;
    }
    fieldNav.hidden = true;
    document.documentElement.style.setProperty("--keyboard", "0px");
  }, 120);
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
