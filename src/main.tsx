import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { Catch } from "./hud/Trouble";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Catch>
      <App />
    </Catch>
  </StrictMode>,
);
