import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ServiceShell from "./ServiceShell";

const mockDevLogin = jest.fn();
const mockDevDemoLogin = jest.fn();
const mockDevState = jest.fn();
const mockSetDevToken = jest.fn();

jest.mock("../devApi/client", () => ({
  devAct: jest.fn(),
  devJson: jest.fn(),
  devListen: () => () => {},
  devLogin: (...args) => mockDevLogin(...args),
  devDemoLogin: (...args) => mockDevDemoLogin(...args),
  devState: (...args) => mockDevState(...args),
  devToken: () => "",
  setDevToken: (...args) => mockSetDevToken(...args),
  setRestaurantBranch: jest.fn(),
}));

jest.mock("../devApi/endpoint", () => ({
  restaurantApiBase: () => "http://127.0.0.1:4197",
  usesHostedRestaurantAuth: () => false,
}));

const serviceState = {
  ok: true,
  revision: 1,
  role: "manager",
  email: "manager.khobar@nac.test",
  state: {
    developmentDatabase: true,
    branchId: "khobar",
    revision: 1,
    floors: [],
    tables: [],
    guests: [],
    reservations: [],
    sessions: [],
    orders: [],
    tickets: [],
    bills: [],
    payments: [],
    visits: [],
    waitlist: [],
    stations: [],
    adjustments: [],
    layouts: [],
  },
  menu: [],
};

function sessionFor(email, role) {
  return {
    ok: true,
    token: `token-${role}`,
    email,
    role,
    branchId: "khobar",
  };
}

beforeEach(() => {
  mockDevLogin.mockReset();
  mockDevDemoLogin.mockReset();
  mockDevState.mockReset();
  mockSetDevToken.mockReset();
  mockDevState.mockResolvedValue(serviceState);
  window.history.pushState({}, "", "/?demo=1&restaurant-db=1");
});

test("the local demo signs in as the Khobar manager without a password", async () => {
  mockDevDemoLogin.mockResolvedValue(sessionFor("manager.khobar@nac.test", "manager"));

  render(<ServiceShell databaseMode />);

  expect(screen.queryByRole("heading", { name: "Local development sign-in" })).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Sign in with passkey" })).not.toBeInTheDocument();
  await waitFor(() => {
    expect(mockDevDemoLogin).toHaveBeenCalledWith("manager.khobar@nac.test", "manager");
  });
  expect(mockDevLogin).not.toHaveBeenCalled();
  await waitFor(() => {
    expect(screen.getByTestId("service-banner")).toHaveTextContent(/Signed in as the Khobar manager/i);
  });
  expect(mockSetDevToken).toHaveBeenCalledWith("token-manager");
});

test("role buttons open the matching local demo session", async () => {
  mockDevDemoLogin.mockImplementation(async (email, role) => sessionFor(email, role));

  render(<ServiceShell databaseMode />);
  const roles = () => screen.getByRole("navigation", { name: "Service role" });
  await waitFor(() => {
    expect(within(roles()).getByRole("button", { name: "Manager" })).toHaveAttribute("aria-current", "page");
  });

  fireEvent.click(within(roles()).getByRole("button", { name: "Kitchen" }));
  await waitFor(() => {
    expect(mockDevDemoLogin).toHaveBeenCalledWith("kitchen.khobar@nac.test", "kitchen");
  });
  await waitFor(() => {
    expect(within(roles()).getByRole("button", { name: "Kitchen" })).toHaveAttribute("aria-current", "page");
  });
  expect(mockDevLogin).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
});

test("a database page outside the local demo still requires the password", async () => {
  window.history.pushState({}, "", "/?restaurant-db=1");
  render(<ServiceShell databaseMode />);

  expect(screen.getByRole("heading", { name: "Local development sign-in" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Manager" }));
  await waitFor(() => {
    expect(screen.getByTestId("service-banner")).toHaveTextContent(/Enter the local development password/i);
  });
  expect(mockDevDemoLogin).not.toHaveBeenCalled();
  expect(mockDevLogin).not.toHaveBeenCalled();
});
