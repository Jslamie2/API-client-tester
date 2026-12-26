import "./globals.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import TesterPage from "./TesterPage";
import Welcome from "./Welcome";

const path = location.pathname.replace(/\/+$/, "");
createRoot(document.getElementById("root")!).render(
  <StrictMode>{path === "/tester" ? <TesterPage /> : <Welcome />}</StrictMode>,
);
