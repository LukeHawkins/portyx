import { afterEach, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { FormModal } from "./form-modal";
import { ModalDialog } from "./modal-dialog";

afterEach(cleanup);

function Harness({ onClose = () => {} }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Opener
      </button>
      {open && (
        <ModalDialog
          titleId="t"
          onClose={() => {
            onClose();
            setOpen(false);
          }}
        >
          <h2 id="t">Title</h2>
          <button type="button">Inside</button>
        </ModalDialog>
      )}
    </>
  );
}

function openIt() {
  const opener = screen.getByText("Opener");
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

test("opens as a modal dialog named by its title", () => {
  render(<Harness />);
  expect(screen.queryByRole("dialog")).toBeNull();
  openIt();
  const dialog = screen.getByRole("dialog", { name: "Title" }) as HTMLDialogElement;
  expect(dialog.open).toBe(true);
  expect(dialog.className).toContain("portyx-dialog");
});

test("Escape (cancel) calls onClose and closes", () => {
  const onClose = mock(() => {});
  render(<Harness onClose={onClose} />);
  openIt();
  const cancel = new Event("cancel", { cancelable: true });
  fireEvent(screen.getByRole("dialog"), cancel);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(cancel.defaultPrevented).toBe(true);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("focus returns to the opener on close", () => {
  render(<Harness />);
  const opener = openIt();
  (screen.getByText("Inside") as HTMLElement).focus();
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(document.activeElement).toBe(opener);
});

test("a click on the backdrop closes; a click inside does not", () => {
  const onClose = mock(() => {});
  render(<Harness onClose={onClose} />);
  openIt();
  fireEvent.click(screen.getByText("Inside"));
  expect(onClose).not.toHaveBeenCalled();
  // happy-dom boxes are 0x0, so a point at (-10, -10) is outside the dialog box.
  fireEvent.click(screen.getByRole("dialog"), { clientX: -10, clientY: -10 });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("FormModal opens, and Close and Escape both call onClose", () => {
  const onClose = mock(() => {});
  render(
    <FormModal title="Edit" onClose={onClose}>
      <p>Body</p>
    </FormModal>,
  );
  expect(screen.getByRole("dialog", { name: "Edit" })).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Close"));
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(onClose).toHaveBeenCalledTimes(2);
});
