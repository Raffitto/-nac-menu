import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import AskNacTab from "./AskNacTab";
import { askNac } from "../../intelligence/askNac";
let mockPlatform, mockRbac;
jest.mock("../../lib/supabase", () => ({ supabase: null, isSupabaseConfigured: () => true }));
jest.mock("../../intelligence/askNac", () => ({ askNac: jest.fn(), isAskNacServerConfigured: () => true }));
jest.mock("../context/PlatformFiltersContext", () => ({ usePlatformFiltersOptional: () => mockPlatform }));
jest.mock("../context/RbacContext", () => ({ useRbacOptional: () => mockRbac }));
jest.mock("./AskNacDataVaultPanel", () => () => null);
jest.mock("./AskNacAnswerCard", () => ({ response, filters }) => <div data-testid="test-answer" data-filter={filters.selectedRange}>{response.directAnswer}</div>);
const networkProfile = { authenticated: true, role: "network_gm", allBranches: true, permissions: ["view:intelligence", "view:reviews"] };
const scope = (branch = "khobar", id = "person-a", profile = networkProfile, range = "today") => {
  mockPlatform = { branch, selectedRange: range, timeRangeHours: range === "7d" ? 168 : 24 };
  mockRbac = { session: { user: { id }, access_token: "fake-test-token" }, profile };
};
const reply = (directAnswer) => ({ answerType: "metric", directAnswer, nextContext: { previous: directAnswer }, serverConnected: true });
function send(text) {
  fireEvent.change(screen.getByRole("textbox", { name: "Ask NAC a question" }), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send question" }));
}
const keys = () => Object.keys(localStorage).filter(key => key.startsWith("nac:ask-nac:threads:v3:"));
beforeEach(() => { localStorage.clear(); jest.clearAllMocks(); scope(); });

test("switching branch while answer pending never copies or displays prior scope", async () => {
  let resolveOld;
  askNac.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
  const {rerender} = render(<AskNacTab />);
  send("Khobar confidential question");
  expect(await screen.findByText("Khobar confidential question")).toBeInTheDocument();
  const oldKey = keys().find(key => key.includes(":khobar:"));
  expect(localStorage.getItem(oldKey)).toContain("Khobar confidential question");
  scope("riyadh"); rerender(<AskNacTab />);
  expect(screen.queryByText("Khobar confidential question")).not.toBeInTheDocument();
  expect(screen.getByRole("textbox", {name:"Ask NAC a question"})).not.toBeDisabled();
  expect(screen.getByTestId("ask-nac-default-scope")).toHaveTextContent(/Laysen Valley/i);
  const newKey = keys().find(key => key.includes(":riyadh:"));
  expect(localStorage.getItem(newKey)).toBe("[]");
  askNac.mockResolvedValueOnce(reply("Riyadh answer")); send("Riyadh question");
  await screen.findByText("Riyadh answer");
  await act(async () => { resolveOld(reply("Khobar confidential delayed answer")); });
  expect(screen.queryByText("Khobar confidential delayed answer")).not.toBeInTheDocument();
  expect(localStorage.getItem(newKey)).not.toMatch(/Khobar confidential/);
  expect(localStorage.getItem(oldKey)).not.toContain("Khobar confidential delayed answer");
  expect(askNac.mock.calls[1][0].filters.branch).toBe("riyadh");
});

test("switch account on same branch and restore original account without copying", async () => {
  askNac.mockResolvedValueOnce(reply("Person A answer"));
  const {rerender} = render(<AskNacTab />); send("Person A question"); await screen.findByText("Person A answer");
  const a = keys().find(key => key.includes("person-a"));
  scope("khobar", "person-b"); rerender(<AskNacTab />);
  expect(screen.queryByText("Person A answer")).not.toBeInTheDocument();
  expect(localStorage.getItem(keys().find(key=>key.includes("person-b")))).toBe("[]");
  scope("khobar", "person-a"); rerender(<AskNacTab />);
  expect(screen.getByText("Person A answer")).toBeInTheDocument();
  expect(localStorage.getItem(a)).not.toContain("fake-test-token");
});

test("permission reduction isolates history; unverified profile cannot persist it", async () => {
  askNac.mockResolvedValueOnce(reply("Network answer"));
  const {rerender} = render(<AskNacTab />); send("Network comparison"); await screen.findByText("Network answer");
  const originalKey = keys()[0];
  scope("khobar", "person-a", {authenticated:true, role:"branch_gm", allBranches:false, branchScope:"khobar", permissions:["view:intelligence"]}); rerender(<AskNacTab />);
  expect(screen.queryByText("Network answer")).not.toBeInTheDocument();
  expect(keys()).toHaveLength(2); expect(localStorage.getItem(originalKey)).toContain("Network answer");
  scope("khobar", "person-a", null); rerender(<AskNacTab />);
  fireEvent.click(screen.getByRole("button", {name:"Conversations"}));
  expect(screen.getByText(/Verified browser storage is unavailable/)).toBeInTheDocument();
  expect(keys()).toHaveLength(2);
});

test("legacy v2 local entries remain exactly untouched and are not replayed", () => {
  const oldKey = "nac:ask-nac:threads:v2:person-a:khobar";
  const old = JSON.stringify([{id:"old",updatedAt:Date.now(),title:"Old unverified history",messages:[{id:"old-1",role:"user",content:"Old private question"}]}]);
  localStorage.setItem(oldKey,old); render(<AskNacTab />);
  expect(screen.queryByText("Old private question")).not.toBeInTheDocument(); expect(localStorage.getItem(oldKey)).toBe(old);
  fireEvent.click(screen.getByRole("button", {name:"Conversations"}));
  expect(screen.getByText(/Older history without a verified account and branch scope is not imported/)).toBeInTheDocument();
});

test("old answers preserve submitted filter as default period changes", async () => {
  askNac.mockResolvedValueOnce(reply("Original period"));
  const {rerender} = render(<AskNacTab />); send("Today's orders"); await screen.findByText("Original period");
  scope("khobar", "person-a", networkProfile, "7d"); rerender(<AskNacTab />);
  expect(screen.getByTestId("ask-nac-default-scope")).toHaveTextContent("7D");
  expect(screen.getByTestId("test-answer")).toHaveAttribute("data-filter","today");
  expect(localStorage.getItem(keys()[0])).toContain('"selectedRange":"today"');
});

test("mobile shows prompts once and opens saved conversation history", async () => {
  askNac.mockResolvedValueOnce(reply("First mobile answer")); render(<AskNacTab mobileFirst />);
  expect(screen.getAllByRole("button", {name:/What were weekly sales/})).toHaveLength(1);
  send("First mobile question"); await screen.findByText("First mobile answer");
  fireEvent.click(screen.getByRole("button", {name:/Conversations/}));
  const history = screen.getByRole("complementary", {name:"Conversation history"});
  expect(within(history).getByRole("button", {name:"First mobile question"})).toBeInTheDocument();
  fireEvent.click(within(history).getByRole("button", {name:"New conversation"}));
  expect(screen.queryByText("First mobile answer")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name:/Conversations/}));
  fireEvent.click(within(screen.getByRole("complementary", {name:"Conversation history"})).getByRole("button", {name:"First mobile question"}));
  expect(screen.getByText("First mobile answer")).toBeInTheDocument();
  expect(screen.queryByRole("complementary", {name:"Conversation history"})).not.toBeInTheDocument();
});

test("a consumed prefill never resubmits when switching scope", async () => {
  askNac.mockResolvedValueOnce(reply("Prefilled answer"));
  const onInitialQuestionConsumed = jest.fn();
  const {rerender} = render(<AskNacTab initialQuestion="Report this week" prefillSeed={1} onInitialQuestionConsumed={onInitialQuestionConsumed} />);
  await screen.findByText("Prefilled answer"); scope("riyadh");
  rerender(<AskNacTab initialQuestion="Report this week" prefillSeed={1} onInitialQuestionConsumed={onInitialQuestionConsumed} />);
  await waitFor(()=>expect(askNac).toHaveBeenCalledTimes(1)); expect(onInitialQuestionConsumed).toHaveBeenCalledTimes(1);
});
