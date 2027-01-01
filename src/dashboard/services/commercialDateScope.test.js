import { commercialBusinessDate, commercialDateWindow } from "./commercialDateScope";

test("commercial periods respect 03:00 Riyadh at midnight and New Year", () => {
  expect(commercialBusinessDate(new Date("2027-01-02T00:10:00+03:00"))).toBe("2027-01-01");
  expect(commercialBusinessDate(new Date("2027-01-01T02:59:59+03:00"))).toBe("2026-12-31");
  expect(commercialBusinessDate(new Date("2027-01-01T03:00:00+03:00"))).toBe("2027-01-01");
  expect(commercialDateWindow("today",new Date("2027-01-02T00:30:00+03:00"))).toMatchObject({days:1,endDate:"2027-01-01"});
  expect(commercialDateWindow("mtd",new Date("2027-01-03T00:30:00+03:00"))).toMatchObject({days:2,endDate:"2027-01-02"});
  expect(commercialDateWindow("last_week",new Date("2027-01-03T02:59:59+03:00"))).toMatchObject({days:7,endDate:"2026-12-26"});
  expect(commercialDateWindow("last_week",new Date("2027-01-03T03:00:00+03:00"))).toMatchObject({days:7,endDate:"2027-01-02"});
});
