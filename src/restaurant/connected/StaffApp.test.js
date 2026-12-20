import { render, screen } from "@testing-library/react";
import StaffApp from "./StaffApp";

test("the staff sign-in offers the synthetic accounts and bottom navigation is not shown yet", () => {
  render(<StaffApp />);
  expect(screen.getByRole("heading", { name: "NAC Staff" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /waiter.khobar@nac.test/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /cleaner.khobar@nac.test/ })).toBeInTheDocument();
  expect(screen.queryByRole("navigation", { name: "Staff" })).not.toBeInTheDocument();
});
