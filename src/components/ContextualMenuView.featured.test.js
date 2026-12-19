import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import ContextualMenuView from "./ContextualMenuView";

jest.mock("./GuestFeaturedSection", () => function MockGuestFeaturedSection({ items }) {
  if (!items.length) return null;
  return <div data-testid="guest-featured-section">{items.map((item) => item.en).join(", ")}</div>;
});

jest.mock("./FoodMenuCard", () => function MockFoodMenuCard() {
  return <div data-testid="food-card" />;
});

jest.mock("./DrinkMenuCard", () => function MockDrinkMenuCard() {
  return <div data-testid="drink-card" />;
});

jest.mock("./MenuSkeleton", () => function MockMenuSkeleton() {
  return <div data-testid="menu-skeleton" />;
});

const categories = [
  { id: "breakfast", en: "Breakfast", ar: "فطور", timeEn: "", timeAr: "", icon: "" },
];

const menuData = {
  breakfast: [
    {
      title: { en: "Eggs", ar: "بيض" },
      items: [
        {
          id: "item-1",
          en: "Shakshuka",
          ar: "شكشوكة",
          featured: true,
          soldOut: false,
          allergens: [],
          tags: [],
        },
        {
          id: "item-2",
          en: "Toast",
          ar: "توست",
          featured: false,
          soldOut: false,
          allergens: [],
          tags: [],
        },
      ],
    },
  ],
};

describe("ContextualMenuView featured rendering", () => {
  test("shows the recommended section when highlighted items are available", () => {
    render(
      <ContextualMenuView
        categoryIds={["breakfast"]}
        isManualMode={false}
        categories={categories}
        menuData={menuData}
        activeCategory="breakfast"
        setActiveCategory={() => {}}
        isArabic={false}
        lang="en"
        search=""
        isAllowed={() => true}
        onOpenItem={() => {}}
        loading={false}
      />,
    );

    expect(screen.getByTestId("guest-featured-section")).toHaveTextContent("Shakshuka");
  });

  test("hides the recommended section when no highlighted items pass filters", () => {
    render(
      <ContextualMenuView
        categoryIds={["breakfast"]}
        isManualMode={false}
        categories={categories}
        menuData={menuData}
        activeCategory="breakfast"
        setActiveCategory={() => {}}
        isArabic={false}
        lang="en"
        search="toast"
        isAllowed={() => true}
        onOpenItem={() => {}}
        loading={false}
      />,
    );

    expect(screen.queryByTestId("guest-featured-section")).not.toBeInTheDocument();
  });
});

describe("Khobar Ferrero teaser placement", () => {
  const noop = () => {};
  const dessertProps = {
    categoryIds: ["breakfast"],
    isManualMode: false,
    categories,
    menuData: {
      breakfast: [{ ...menuData.breakfast[0], title: { en: "Desserts", ar: "حلى" } }],
    },
    activeCategory: "breakfast",
    setActiveCategory: noop,
    isArabic: false,
    lang: "en",
    search: "",
    isAllowed: () => true,
    onOpenItem: noop,
    loading: false,
  };

  beforeEach(() => {
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-19T18:20:00Z"));
  });
  afterEach(() => jest.restoreAllMocks());

  test("places the teaser above desserts without loading the video up front", () => {
    const { container } = render(<ContextualMenuView {...dessertProps} showFerreroTeaser />);
    const teaser = screen.getByTestId("ferrero-khobar-teaser");
    expect(teaser).toHaveTextContent("Available 20 December");
    expect(teaser).not.toHaveTextContent(/SAR|order/i);
    expect(container.querySelector("video")).toBeNull();
    expect(teaser.nextElementSibling).toContainElement(screen.getAllByTestId("food-card")[0]);
    fireEvent.click(screen.getByRole("button", { name: "Watch the 15-second film" }));
    expect(container.querySelector("video")).toHaveAttribute("src", "/promos/ferrero-khobar-20261219.mp4");
  });

  test.each([
    [false, "", false],
    [true, "toast", false],
    [true, "", true],
  ])("shows nothing when branch flag is %s, search is %s, expiry is %s", (showFerreroTeaser, search, expired) => {
    if (expired) Date.now.mockReturnValue(Date.parse("2026-12-19T21:00:00Z"));
    render(<ContextualMenuView {...dessertProps} showFerreroTeaser={showFerreroTeaser} search={search} />);
    expect(screen.queryByTestId("ferrero-khobar-teaser")).not.toBeInTheDocument();
  });
});
