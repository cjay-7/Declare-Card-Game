import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./screen-motion.css";
import App from "./App.tsx";
import { SkinProvider } from "./skins/SkinContext";
import { installAudioUnlock } from "./sound/sfx";

// Web Audio needs a user gesture: the first tap or key anywhere creates/resumes the context.
installAudioUnlock();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SkinProvider>
      <App />
    </SkinProvider>
  </StrictMode>
);
