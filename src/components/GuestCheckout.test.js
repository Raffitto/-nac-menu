import { render, screen } from "@testing-library/react";
import GuestCheckout from "./GuestCheckout";

test("the public menu does not show a basket without a table code", () => {
  window.history.pushState({}, "", "/");
  window.sessionStorage.removeItem("nac-guest-token");
  render(<GuestCheckout />);
  expect(screen.queryByRole("button", { name: /Your basket/ })).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
});
