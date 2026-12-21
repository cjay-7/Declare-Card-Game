import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./screen-motion.css";
import App from "./App.tsx";
import { SkinProvider } from "./skins/SkinContext";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SkinProvider>
      <App />
    </SkinProvider>
  </StrictMode>
);
