import { useEffect, useState } from "react";
import { en } from "./copy";

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function standalone() {
  return window.matchMedia("(display-mode: standalone)").matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

function iphone() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function InstallCard() {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(() => (window as Window & { mybillInstall?: InstallPrompt }).mybillInstall || null);
  const [installed, setInstalled] = useState(standalone);
  const [help, setHelp] = useState(false);
  const secure = window.isSecureContext;
  const installUrl = `https://${window.location.hostname}:5443`;

  useEffect(() => {
    function ready() {
      const saved = (window as Window & { mybillInstall?: InstallPrompt }).mybillInstall;
      if (saved) setPrompt(saved);
    }
    window.addEventListener("mybill-install-ready", ready);
    window.addEventListener("appinstalled", () => setInstalled(true));
    return () => window.removeEventListener("mybill-install-ready", ready);
  }, []);

  if (installed) return null;

  async function add() {
    if (!prompt) {
      setHelp(true);
      return;
    }
    await prompt.prompt();
    const choice = await prompt.userChoice;
    (window as Window & { mybillInstall?: InstallPrompt }).mybillInstall = undefined;
    setPrompt(null);
    if (choice.outcome === "accepted") setInstalled(true);
  }

  return (
    <div className="card install-card">
      <img src="/icon-192.png" alt="" width={56} height={56} />
      <div>
        <strong>{en.addToHome}</strong>
        <p className="muted">{en.addToHomeHint}</p>
      </div>
      {prompt ? <button className="btn-dark" type="button" onClick={add}>{en.addMyBill}</button> : null}
      {!prompt && iphone() ? <p className="muted">{en.iphoneInstall}</p> : null}
      {!prompt && !iphone() && !secure ? <a className="btn-dark" href={installUrl}>{en.addMyBill}</a> : null}
      {!prompt && !iphone() && !secure ? <p className="muted">{en.androidSecure}</p> : null}
      {!prompt && !iphone() && secure ? <button className="btn-dark" type="button" onClick={add}>{en.addMyBill}</button> : null}
      {help && !iphone() && secure ? <p className="muted">{en.androidInstallSteps}</p> : null}
    </div>
  );
}
