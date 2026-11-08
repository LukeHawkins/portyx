import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "@web/App";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@web/index.css";

// SSE (`useDaemonEvents`) owns freshness: the daemon pushes every change and the
// hook writes it straight into the cache via `setQueryData`. So each query's
// `queryFn` is only a one-time cold-load seed — mark the data permanently fresh
// and never refetch on window focus, or this always-open new-tab page would
// refire all six queries against the daemon on every refocus for nothing. A
// single retry covers a transient startup race; persistent failure surfaces the
// tiles' offline state.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: Number.POSITIVE_INFINITY,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

// User widgets read React and the kit from `window.__portyxKit`. `loadWidgetComponent` installs it
// just before the first widget module loads: nothing about widgets runs before the first paint.

const root = document.getElementById("root");
if (!root) throw new Error("Root element #root not found");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
