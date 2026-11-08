import { expect, test } from "bun:test";
import { WIDGET_REACT_NAMES } from "@shared";
import { REACT_API_NAMES } from "@web/widgets/kit";

// The daemon compiler accepts exactly WIDGET_REACT_NAMES from "react"; the frame runtime must
// provide exactly the same names, or a widget compiles and then fails at run time.
test("the frame runtime provides exactly the React names the compiler accepts", () => {
  expect(REACT_API_NAMES).toEqual([...WIDGET_REACT_NAMES].sort());
});
