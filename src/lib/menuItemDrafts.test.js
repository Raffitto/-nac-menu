jest.mock("./supabase", () => ({
  supabase: {
    from: jest.fn(),
  },
}));

import { supabase } from "./supabase";
import {
  deleteMenuItemDraft,
  listMenuItemDrafts,
  readMenuItemDraft,
  saveMenuItemDraft,
} from "./menuItemDrafts";

describe("menuItemDrafts staging-only gate", () => {
  const originalStaging = process.env.REACT_APP_NAC_STAGING;
  const originalUrl = process.env.REACT_APP_SUPABASE_URL;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.REACT_APP_NAC_STAGING;
    delete process.env.REACT_APP_SUPABASE_URL;
  });

  afterAll(() => {
    if (originalStaging === undefined) delete process.env.REACT_APP_NAC_STAGING;
    else process.env.REACT_APP_NAC_STAGING = originalStaging;
    if (originalUrl === undefined) delete process.env.REACT_APP_SUPABASE_URL;
    else process.env.REACT_APP_SUPABASE_URL = originalUrl;
  });

  test("never queries public.menu_item_drafts in production mode", async () => {
    const listed = await listMenuItemDrafts("khobar");
    const read = await readMenuItemDraft("item-1");
    const saved = await saveMenuItemDraft({
      itemId: "item-1",
      branchId: "khobar",
      payload: { price: "55" },
    });
    const deleted = await deleteMenuItemDraft("item-1");

    expect(listed).toEqual({ data: [], error: null });
    expect(read).toEqual({ data: null, error: null });
    expect(saved.error).toBeInstanceOf(Error);
    expect(saved.error.message).toMatch(/staging catalogue mode/i);
    expect(deleted).toEqual({ error: null });
    expect(supabase.from).not.toHaveBeenCalled();
  });

  test("queries public.menu_item_drafts when REACT_APP_NAC_STAGING=1", async () => {
    process.env.REACT_APP_NAC_STAGING = "1";
    const eq = jest.fn().mockResolvedValue({ data: [{ item_id: "item-1" }], error: null });
    const select = jest.fn().mockReturnValue({ eq });
    supabase.from.mockReturnValue({ select });

    const listed = await listMenuItemDrafts("khobar");
    expect(supabase.from).toHaveBeenCalledWith("menu_item_drafts");
    expect(listed).toEqual({ data: [{ item_id: "item-1" }], error: null });
  });
});
