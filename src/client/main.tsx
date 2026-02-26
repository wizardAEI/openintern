import { createRoot } from "react-dom/client";
import "./i18n";
import { App } from "./App";
import { ThemeProvider } from "./contexts/ThemeContext";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("No #root element found");

createRoot(root).render(
  <ThemeProvider>
    <App />
  </ThemeProvider>
);
