import React from "react";
import { render, screen } from "@testing-library/react";
import LiveDay from "./LiveDay";

test("unknown stock stays unrecorded instead of an empty zero", () => {
  render(<LiveDay state={{ bills: [], orders: [], payments: [], adjustments: [], sessions: [], tables: [], tickets: [] }} stockLines={null} stockFailed />);
  expect(screen.getByLabelText("Low stock")).toHaveTextContent("Stock not recorded.");
  expect(screen.getByLabelText("Low stock")).not.toHaveTextContent("No low or negative stock.");
});

test("a loaded empty stock board can say there is no low stock", () => {
  render(<LiveDay state={{ bills: [], orders: [], payments: [], adjustments: [], sessions: [], tables: [], tickets: [] }} stockLines={[]} />);
  expect(screen.getByLabelText("Low stock")).toHaveTextContent("No low or negative stock.");
});
