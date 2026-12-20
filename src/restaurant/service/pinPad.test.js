import { fireEvent, render, screen } from "@testing-library/react";
import PinPad from "./StaffPinPad";
import { idleLocked, managerPinRequired, pinComplete, pinDigits } from "./pinPad";
import { pinPadHostAllowed, stagingPinEntryRequested, stagingPinRoutePath } from "../stagingMode";

test("five digits fill the pad and clear empties it", () => {
  expect(pinDigits("", "4")).toBe("4");
  expect(pinDigits("12", "9")).toBe("129");
  expect(pinComplete(pinDigits("1234", "8"))).toBe(true);
  expect(pinComplete("1234")).toBe(false);
  expect(pinDigits("12345", "6")).toBe("12345");
  expect(pinDigits("12345", "clear")).toBe("");
});

test("idle lock and manager step-up follow the staff role", () => {
  expect(idleLocked(0, 119999)).toBe(false);
  expect(idleLocked(0, 120000)).toBe(true);
  expect(managerPinRequired("cashier", "voidItem")).toBe(true);
  expect(managerPinRequired("cashier", "discountBill")).toBe(true);
  expect(managerPinRequired("cashier", "recordRefund")).toBe(true);
  expect(managerPinRequired("manager", "voidItem")).toBe(false);
  expect(managerPinRequired("waiter", "addItem")).toBe(false);
});

test("the pad stays off the production host", () => {
  expect(pinPadHostAllowed("nac-os.netlify.app")).toBe(false);
  expect(pinPadHostAllowed("127.0.0.1")).toBe(true);
  expect(pinPadHostAllowed("preview--nac-os.netlify.app")).toBe(true);
  expect(stagingPinEntryRequested("nac-os.netlify.app", "?view=restaurant")).toBe(false);
  expect(stagingPinEntryRequested("preview--nac-os.netlify.app", "?view=restaurant")).toBe(true);
  expect(stagingPinEntryRequested("preview--nac-os.netlify.app", "")).toBe(false);
  expect(stagingPinRoutePath("/api/restaurant/service/pin/sync")).toBe(true);
  expect(stagingPinRoutePath("/api/restaurant/state")).toBe(false);
});

test("Access Register sends a completed PIN", () => {
  const submitted = [];
  render(<PinPad confirmLabel="Access Register" onComplete={(pin) => submitted.push(pin)} />);
  const access = screen.getByRole("button", { name: "Access Register" });
  expect(access).toBeDisabled();
  for (const key of ["1", "2", "3", "4"]) fireEvent.click(screen.getByRole("button", { name: key }));
  expect(access).toBeDisabled();
  expect(submitted).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "5" }));
  expect(submitted).toEqual([]);
  fireEvent.click(access);
  expect(submitted).toEqual(["12345"]);
});

test("a wrong PIN shakes and the fifth digit submits once", () => {
  const submitted = [];
  const { rerender } = render(<PinPad onComplete={(pin) => submitted.push(pin)} onSync={() => {}} />);
  expect(screen.getByRole("heading", { name: "Enter your login PIN" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sync Users" })).toBeInTheDocument();
  for (const key of ["1", "2", "3", "4"]) fireEvent.click(screen.getByRole("button", { name: key }));
  expect(submitted).toEqual([]);
  expect(screen.getByLabelText("4 of 5 digits")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "5" }));
  expect(submitted).toEqual(["12345"]);
  fireEvent.click(screen.getByRole("button", { name: "6" }));
  expect(submitted).toEqual(["12345"]);
  expect(screen.getByLabelText("1 of 5 digits")).toBeInTheDocument();
  rerender(<PinPad onComplete={(pin) => submitted.push(pin)} shake />);
  expect(screen.getByLabelText("0 of 5 digits")).toBeInTheDocument();
});
