import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { Catch } from "./hud/Trouble";
import { startAtTheMiddle } from "./hud/Opening";
import { TRY } from "./sky/try";
import { store } from "./app/store";
import { loadManifest, nearestSnapshot } from "./data/snapshots";
import { loadSnapshot } from "./map/borders";
import "./index.css";

// nothing asked for in the link: begin in the middle of a story
if (!TRY && window.location.hash.length < 2) startAtTheMiddle();

// the borders need not wait for the globe to be ready
void loadManifest().then((m) => loadSnapshot(nearestSnapshot(m, store.get().year).file)).catch(() => {});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Catch>
      <App />
    </Catch>
  </StrictMode>,
);

if (!TRY && import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}));
}
