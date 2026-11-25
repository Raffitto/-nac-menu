import React, { useMemo } from "react";
import baseline from "../catalogue/guest-menu-baseline-khobar.json";
import { buildOrderingCatalogue } from "./catalogueAdapter";
import ServiceShell from "./service/ServiceShell";
import StaffApp from "./connected/StaffApp";

export function orderingMenuForBranch(branchId) {
  const catalogue = buildOrderingCatalogue(baseline, { branchId });
  return (catalogue.lines || []).filter((line) => line.available !== false).map((line) => ({
    id: line.itemId,
    name: line.name,
    price: line.price,
    modifiers: line.modifiers,
    available: line.available,
    image: line.image || null,
    categoryId: line.categoryId || null,
    categoryName: line.categoryName || "Menu",
    sectionName: line.sectionName || "",
    sectionSort: line.sectionSort ?? 999,
    calories: line.calories ?? null,
  }));
}

export default function RestaurantSim({ databaseMode = false, platformAuth = false }) {
  const menu = useMemo(() => orderingMenuForBranch("khobar"), []);
  const catalogue = useMemo(
    () => (menu || []).map((row) => ({
      itemId: row.id,
      name: row.name,
      price: row.price,
      modifiers: row.modifiers,
      available: row.available,
      image: row.image,
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      sectionName: row.sectionName,
      sectionSort: row.sectionSort,
      calories: row.calories,
    })),
    [menu],
  );
  const staff = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("staff") === "1";
  if (staff) return <StaffApp />;
  return (
    <ServiceShell
      databaseMode={databaseMode}
      platformAuth={platformAuth}
      menu={menu}
      catalogue={catalogue}
      menuForBranch={orderingMenuForBranch}
    />
  );
}
