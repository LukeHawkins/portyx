import { afterEach, expect, spyOn, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { TileErrorBoundary } from "@web/components/tile-error-boundary";

afterEach(cleanup);

function Boom(): never {
  throw new Error("crafted config");
}

test("a throwing tile shows the fallback card and leaves its siblings mounted", () => {
  const err = spyOn(console, "error").mockImplementation(() => {});
  render(
    <main>
      <TileErrorBoundary className="tile-a">
        <Boom />
      </TileErrorBoundary>
      <TileErrorBoundary className="tile-b">
        <p>healthy tile</p>
      </TileErrorBoundary>
    </main>,
  );
  expect(screen.getByText("This tile failed")).toBeTruthy();
  expect(screen.getByRole("alert").className).toContain("tile-a");
  expect(screen.getByText("healthy tile")).toBeTruthy();
  err.mockRestore();
});

test("a healthy tile renders its children untouched", () => {
  render(
    <TileErrorBoundary>
      <p>fine</p>
    </TileErrorBoundary>,
  );
  expect(screen.getByText("fine")).toBeTruthy();
  expect(screen.queryByText("This tile failed")).toBeNull();
});
