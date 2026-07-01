import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { App } from "./App";

test("renders the bento dashboard shell with its tile sections", () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
  );

  // The shell (and every tile) is always in the DOM — the entrance only toggles
  // opacity/animation via `.tile-reveal`, so the labels are present immediately.
  expect(screen.getByText("Localhost")).toBeTruthy();
  expect(screen.getByText("Now Playing")).toBeTruthy();
  expect(screen.getByText("Shortcuts")).toBeTruthy();
});
