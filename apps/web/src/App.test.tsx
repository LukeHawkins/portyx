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

  // The shell's tile labels are present even before any live data loads.
  expect(screen.getByText("Localhost")).toBeTruthy();
  expect(screen.getByText("Now Playing")).toBeTruthy();
  expect(screen.getByText("Shortcuts")).toBeTruthy();
});
