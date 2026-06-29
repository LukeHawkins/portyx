import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "@web/App";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@web/index.css";

const queryClient = new QueryClient();

const root = document.getElementById("root");
if (!root) throw new Error("Root element #root not found");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
