// Test-only entry for StarsPage (TASK-0046), served by the Vite dev server at
// /src/stars/harness.html. The production build has a single entry (index.html), so this file
// never ships. Remove it once main.tsx routes #/stars.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { StarsPage } from "./StarsPage";
import "../styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("stars harness: #root element is missing");
createRoot(root).render(
  <StrictMode>
    <StarsPage />
  </StrictMode>,
);
