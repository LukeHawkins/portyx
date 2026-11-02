import { afterEach, expect, spyOn, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

test("Retry re-renders the tile once the fault is gone", () => {
  const err = spyOn(console, "error").mockImplementation(() => {});
  let broken = true;
  function Flaky() {
    if (broken) throw new Error("bad");
    return <p>recovered</p>;
  }
  render(
    <TileErrorBoundary>
      <Flaky />
    </TileErrorBoundary>,
  );
  expect(screen.getByText("This tile failed")).toBeTruthy();
  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(screen.getByText("recovered")).toBeTruthy();
  err.mockRestore();
});

test("a failed tile resets when its data changes", () => {
  const err = spyOn(console, "error").mockImplementation(() => {});
  function Show({ data }: { data: string }) {
    if (data === "bad") throw new Error("crafted");
    return <p>{`shows ${data}`}</p>;
  }
  const ui = (data: string) => (
    <TileErrorBoundary resetKey={data}>
      <Show data={data} />
    </TileErrorBoundary>
  );
  const { rerender } = render(ui("bad"));
  expect(screen.getByText("This tile failed")).toBeTruthy();
  rerender(ui("good"));
  expect(screen.getByText("shows good")).toBeTruthy();
  err.mockRestore();
});
