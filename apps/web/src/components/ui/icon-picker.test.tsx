import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { IconPicker } from "@web/components/ui/icon-picker";

afterEach(cleanup);

function renderPicker(onEscape: () => void, icon = "lucide:Home") {
  render(
    // Stands in for the form dialog: any Escape reaching it would close the form.
    // biome-ignore lint/a11y/noStaticElementInteractions: stands in for the form dialog
    <div
      onKeyDown={(e) => {
        if (e.key === "Escape") onEscape();
      }}
    >
      <IconPicker icon={icon} onChange={() => {}} />
    </div>,
  );
}

test("the clear control is a sibling button, not nested in the trigger", () => {
  renderPicker(() => {});
  const clear = screen.getByRole("button", { name: "Clear icon" });
  expect(clear.closest("button:not([aria-label='Clear icon'])")).toBeNull();
  expect(clear.tagName).toBe("BUTTON");
});

test("tabs, grid items and search expose their state and a label", () => {
  renderPicker(() => {}, "");
  fireEvent.click(screen.getByRole("button", { name: /Choose icon/ }));
  expect(screen.getByRole("button", { name: "Brands" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "Icons" }).getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByLabelText("Search brands")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Icons" }));
  expect(screen.getByLabelText("Search icons")).toBeTruthy();
  const items = screen.getAllByRole("button").filter((b) => b.hasAttribute("title"));
  expect(items.length).toBeGreaterThan(0);
  for (const item of items) expect(item.getAttribute("aria-pressed")).toBe("false");
});

test("Escape closes only the picker, then a second Escape reaches the form", () => {
  let escapes = 0;
  renderPicker(() => escapes++, "");
  const trigger = screen.getByRole("button", { name: /Choose icon/ });
  fireEvent.click(trigger);
  const search = screen.getByLabelText("Search brands");
  fireEvent.keyDown(search, { key: "Escape" });
  expect(screen.queryByLabelText("Search brands")).toBeNull();
  expect(escapes).toBe(0);
  fireEvent.keyDown(trigger, { key: "Escape" });
  expect(escapes).toBe(1);
});

test("Escape from outside the picker (mouse-opened) still closes only the picker and refocuses the trigger", () => {
  let escapes = 0;
  renderPicker(() => escapes++, "");
  const trigger = screen.getByRole("button", { name: /Choose icon/ });
  fireEvent.click(trigger);
  // Safari does not focus a button on click: focus stays on the body.
  (document.activeElement as HTMLElement | null)?.blur();
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.queryByLabelText("Search brands")).toBeNull();
  expect(escapes).toBe(0);
  expect(document.activeElement).toBe(trigger);
});
