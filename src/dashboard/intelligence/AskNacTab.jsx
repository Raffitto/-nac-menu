import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Sparkles,
  Server,
  ServerOff,
  BarChart3,
  GitBranch,
  HelpCircle,
  TrendingUp,
  MessageSquarePlus,
  Menu,
  ShieldCheck,
  BookOpen,
  ClipboardList,
  Trash2,
  MessageSquare,
  ArrowLeft,
  MapPin,
} from "lucide-react";
import { supabase, isSupabaseConfigured } from "../../lib/supabase";
import { usePlatformFiltersOptional } from "../context/PlatformFiltersContext";
import { useRbacOptional } from "../context/RbacContext";
import { allowedBranchIds, canAccessAllBranches, canAccessIntelligenceTab } from "../config/rbac";
import { branchDashboardName } from "../config/branchDisplayConfig";
import { rangeExportLabel } from "../utils/rangeState";
import { askNac } from "../../intelligence/askNac";
import {
  createEmptyConversationContext,
  resetConversationContext,
  updateConversationContext,
} from "../../intelligence/askNac/conversation/conversationContext";
import AskNacComposer from "./AskNacComposer";
import { conversationStorageKey, loadAskNacThreads, saveAskNacThreads } from "./askNacThreadStore";
import AskNacMessageList from "./AskNacMessageList";
import AskNacDataVaultPanel from "./AskNacDataVaultPanel";
import IntelligenceMobileMoreMenu from "./mobile/IntelligenceMobileMoreMenu";
import { useAskNacConnectionStatus } from "./useAskNacConnectionStatus";
import { createAssistantMessage, createUserMessage, resolveAskNacSuggestions } from "./askNacChatUtils";
import "../styles/ask-nac.css";
import "../styles/ask-nac-data-vault.css";

const SUGGESTED_PROMPTS = [
  { text: "What were weekly sales for the last completed Sunday–Saturday week?", icon: TrendingUp },
  { text: "What is the Cash-Up variance versus Foodics for this week?", icon: ShieldCheck },
  { text: "Show BOH and Bar wastage for this week.", icon: ClipboardList },
  { text: "What are the top review themes this month?", icon: Sparkles },
  { text: "Summarize guest complaints in Khobar this month, with dates and resolutions.", icon: ClipboardList },
  { text: "What operational problems happened in Khobar this week?", icon: BookOpen },
  { text: "Compare branches this month", icon: GitBranch },
  { text: "How many menu QR scans today?", icon: BarChart3 },
  { text: "What were the top 10 items last month?", icon: TrendingUp },
  { text: "Which item entered the top 10 compared to last month?", icon: TrendingUp },
  { text: "Which item dropped from the top 10?", icon: TrendingUp },
  { text: "Rank items by quantity instead of sales.", icon: TrendingUp },
  { text: "Which category generated the most revenue?", icon: TrendingUp },
  { text: "What is average spend per guest?", icon: HelpCircle },
  { text: "Delivery platform sales this week", icon: HelpCircle },
  { text: "What happened in Khobar on 5 June?", icon: TrendingUp },
  { text: "Generate management report for Khobar on 5 June.", icon: TrendingUp },
  { text: "Which uploaded files cover June?", icon: HelpCircle },
  { text: "Summarize reception performance on 5 June.", icon: TrendingUp },
];

const MOBILE_WELCOME =
  "Ask NAC anything about sales, menu performance, reviews, staff, branches, or uploaded reports.";

const MOBILE_WELCOME_EXAMPLES = [
  "What were weekly sales for the last completed Sunday–Saturday week?",
  "What is the Cash-Up variance versus Foodics for this week?",
  "Show BOH and Bar wastage for this week.",
  "What are the top review themes this month?",
];

function historyAuthorizationScope(profile) {
  if (profile?.authenticated !== true || !canAccessIntelligenceTab(profile, "ask")) return null;
  // Use the existing RBAC scope; never derive access from the selected branch.
  return JSON.stringify({
    role: profile.role || null,
    all: canAccessAllBranches(profile),
    branches: [...allowedBranchIds(profile)].sort(),
    permissions: [...(profile.permissions || [])].sort(),
  });
}

function readHistory(key) {
  try {
    return loadAskNacThreads(typeof localStorage === "undefined" ? null : localStorage, key);
  } catch {
    return [];
  }
}

function DefaultScope({ filters }) {
  const branch = filters.branch && filters.branch !== "all"
    ? branchDashboardName(filters.branch)
    : "All permitted branches";
  return (
    <div className="nac-ask-nac-default-scope" data-testid="ask-nac-default-scope" title="Default filters for new questions; explicit questions and returned evidence determine the actual answer scope.">
      <MapPin size={14} aria-hidden="true" />
      <span>Default filter: <strong>{branch}</strong> · {rangeExportLabel(filters.selectedRange)}</span>
    </div>
  );
}

function ConversationHistory({ threads, activeThreadId, onNew, onOpen, onDelete, loading, persistent, mobile = false, onClose }) {
  return (
    <aside id="ask-nac-conversations" className={`nac-ask-nac-threads${mobile ? " nac-ask-nac-threads--mobile" : ""}`} aria-label="Conversation history">
      <div className="nac-ask-nac-threads__header">
        {mobile ? <button type="button" onClick={onClose} aria-label="Back to conversation"><ArrowLeft size={18} /></button> : null}
        <strong>Conversations</strong>
        <button type="button" onClick={onNew} disabled={loading} aria-label="New conversation"><MessageSquarePlus size={18} /></button>
      </div>
      <div className="nac-ask-nac-threads__list">
        {threads.length === 0 ? <p className="nac-ask-nac-threads__empty">Your conversations for this account and branch will appear here.</p> : null}
        {threads.map((thread) => (
          <div key={thread.id} className={`nac-ask-nac-threads__item${activeThreadId === thread.id ? " is-active" : ""}`}>
            <button type="button" className="nac-ask-nac-threads__open" onClick={() => onOpen(thread)} disabled={loading} title={thread.title} aria-current={activeThreadId === thread.id ? "true" : undefined}>
              <MessageSquare size={15} aria-hidden /><span>{thread.title}</span>
            </button>
            <button type="button" className="nac-ask-nac-threads__delete" onClick={() => onDelete(thread.id)} disabled={loading} aria-label={`Delete ${thread.title}`}><Trash2 size={16} /></button>
          </div>
        ))}
      </div>
      <p className="nac-ask-nac-threads__privacy">{persistent
        ? "Stored on this browser for up to 7 days; not synced. Older history without a verified account and branch scope is not imported."
        : "History is available only in this open chat. Verified browser storage is unavailable."}</p>
    </aside>
  );
}

export default function AskNacTab(props) {
  const platform = usePlatformFiltersOptional();
  const rbac = useRbacOptional();
  const consumedPrefillRef = useRef(null);
  const userId = rbac?.session?.user?.id;
  const scope = historyAuthorizationScope(rbac?.profile);
  const historyKey = conversationStorageKey(userId, platform?.branch, scope);
  // A branch/account/permission change cannot reuse a mounted chat, pending
  // assistant response, draft, or persistence effect from the former scope.
  const lifecycleKey = historyKey || JSON.stringify([userId || rbac?.session?.user?.email || null, platform?.branch || null, scope]);
  return <AskNacWorkspace key={lifecycleKey} {...props} platform={platform} rbac={rbac} historyKey={historyKey} consumedPrefillRef={consumedPrefillRef} />;
}

function AskNacWorkspace({
  initialQuestion = "",
  prefillSeed = 0,
  onInitialQuestionConsumed,
  mobileFirst = false,
  showVaultPanel = false,
  maxSuggestions = 8,
  onMobileNavigate,
  platform,
  rbac,
  historyKey,
  consumedPrefillRef,
}) {
  const [initialThreads] = useState(() => readHistory(historyKey));
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState(() => initialThreads[0]?.messages || []);
  const [conversationContext, setConversationContext] = useState(() => initialThreads[0]?.context || createEmptyConversationContext());
  const [loading, setLoading] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [threads, setThreads] = useState(initialThreads);
  const [activeThreadId, setActiveThreadId] = useState(() => initialThreads[0]?.id || null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySaved, setHistorySaved] = useState(Boolean(historyKey));
  const inputRef = useRef(null);
  const scrollAnchorRef = useRef(null);
  const chatGenerationRef = useRef(0);

  const session = rbac?.session;
  const newThreadId = () => `thread-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

  useEffect(() => () => { chatGenerationRef.current += 1; }, []);

  useEffect(() => {
    if (!historyKey) return;
    try {
      setHistorySaved(saveAskNacThreads(typeof localStorage === "undefined" ? null : localStorage, historyKey, threads));
    } catch {
      // Browser storage may be blocked; chat still works in this tab.
      setHistorySaved(false);
    }
  }, [threads, historyKey]);
  const statusBadge = useAskNacConnectionStatus({ messages, session });

  const filters = useMemo(
    () => ({
      branch: platform?.branch ?? null,
      selectedRange: platform?.selectedRange ?? "today",
      timeRangeHours: platform?.timeRangeHours ?? 24,
      language: platform?.language,
      shift: platform?.shift,
      eventType: platform?.eventType,
      dayType: platform?.dayType,
      role: platform?.role,
    }),
    [platform],
  );

  const focusInput = useCallback(() => {
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, []);

  const clearChat = useCallback(() => {
    chatGenerationRef.current += 1;
    setActiveThreadId(null);
    setMessages([]);
    setLoading(false);
    setHistoryOpen(false);
    setDraft("");
    setConversationContext(resetConversationContext());
    focusInput();
  }, [focusInput]);

  const submitQuestion = useCallback(
    async (q) => {
      const text = String(q ?? draft).trim();
      if (!text || loading) return;

      const threadId = activeThreadId || newThreadId();
      if (!activeThreadId) setActiveThreadId(threadId);
      const userMessage = createUserMessage(text);
      setMessages((prev) => [...prev, userMessage]);
      setThreads((prev) => {
        const existing = prev.find((item) => item.id === threadId);
        const thread = { id: threadId, title: existing?.title || text.slice(0, 80), updatedAt: Date.now(), messages: [...(existing?.messages || []), userMessage], context: existing?.context || conversationContext };
        return [thread, ...prev.filter((item) => item.id !== threadId)];
      });
      setDraft("");
      if (mobileFirst) setHistoryOpen(false);
      setLoading(true);

      const generation = chatGenerationRef.current;
      let timeoutId;
      try {
        const result = await Promise.race([
          askNac({
            question: text,
            supabase,
            session,
            profile: rbac?.profile ?? null,
            filters,
            conversationContext,
          }),
          new Promise((_, reject) => {
            timeoutId = setTimeout(() => reject(new Error("Ask NAC did not respond. Try again.")), 28000);
          }),
        ]);
        if (generation !== chatGenerationRef.current) return;
        const nextContext = result.nextContext || updateConversationContext(conversationContext, {
          question: text,
          resolvedQuestion: result.conversationResolution?.resolvedQuestion || text,
          response: result,
        });
        setThreads((prev) => prev.map((thread) => thread.id === threadId ? {
          ...thread, updatedAt: Date.now(), context: nextContext,
          messages: [...thread.messages, createAssistantMessage({ question: text, response: result, filters })],
        } : thread));
        setConversationContext((prev) =>
          result.nextContext
            ? result.nextContext
            : updateConversationContext(prev, {
              question: text,
              resolvedQuestion: result.conversationResolution?.resolvedQuestion || text,
              response: result,
            }),
        );
        setMessages((prev) => [
          ...prev,
          createAssistantMessage({ question: text, response: result, filters }),
        ]);
      } catch (err) {
        if (generation !== chatGenerationRef.current) return;
        setThreads((prev) => prev.map((thread) => thread.id === threadId ? {
          ...thread, updatedAt: Date.now(),
          messages: [...thread.messages, createAssistantMessage({ question: text, error: err?.message || "Ask NAC failed." })],
        } : thread));
        setMessages((prev) => [
          ...prev,
          createAssistantMessage({
            question: text,
            error: err?.message || "Ask NAC failed.",
          }),
        ]);
      } finally {
        clearTimeout(timeoutId);
        if (generation === chatGenerationRef.current) {
          setLoading(false);
          focusInput();
        }
      }
    },
    [draft, loading, session, rbac?.profile, filters, conversationContext, focusInput, activeThreadId, mobileFirst],
  );

  useEffect(() => {
    const prefill = String(initialQuestion || "").trim();
    if (!prefill || !prefillSeed || loading || consumedPrefillRef.current === prefillSeed) return;
    consumedPrefillRef.current = prefillSeed;
    submitQuestion(prefill);
    onInitialQuestionConsumed?.();
  }, [initialQuestion, prefillSeed, onInitialQuestionConsumed, submitQuestion, loading, consumedPrefillRef]);

  const openThread = useCallback((thread) => {
    if (loading) return;
    chatGenerationRef.current += 1;
    setActiveThreadId(thread.id);
    setMessages(thread.messages || []);
    setConversationContext(thread.context || createEmptyConversationContext());
    setDraft("");
    if (mobileFirst) setHistoryOpen(false);
  }, [loading, mobileFirst]);

  const deleteThread = useCallback((id) => {
    if (loading) return;
    setThreads((prev) => prev.filter((thread) => thread.id !== id));
    if (activeThreadId === id) clearChat();
  }, [loading, activeThreadId, clearChat]);

  const suggestions = useMemo(
    () =>
      resolveAskNacSuggestions({
        mobileFirst,
        maxSuggestions,
        messageCount: messages.length,
        allPrompts: SUGGESTED_PROMPTS,
        mobilePrompts: [], // The mobile welcome already presents these prompts once.
      }),
    [mobileFirst, maxSuggestions, messages.length],
  );

  const composerPlaceholder = mobileFirst
    ? "Ask NAC anything…"
    : "Ask about menu scans, sales, staff, branches, Foodics, or vault reports…";

  if (mobileFirst) {
    return (
      <div className="nac-ask-nac-mobile">
        <header className="nac-intelligence-mobile-topbar">
          <div className="nac-intelligence-mobile-topbar__title">
            <p className="nac-intelligence-mobile-topbar__kicker">NAC</p>
            <h1>Ask NAC</h1>
          </div>
          <div
            className={`nac-ask-nac-server-status nac-ask-nac-server-status--${statusBadge.tone} nac-intelligence-mobile-topbar__status`}
            title={statusBadge.label}
          >
            {statusBadge.tone === "local" ? <ServerOff size={14} /> : <Server size={14} />}
            <span>{statusBadge.shortLabel}</span>
          </div>
          <button
            type="button"
            className="nac-intelligence-mobile-topbar__more"
            aria-label="Open Intelligence menu"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen(true)}
          >
            <Menu size={20} />
          </button>
        </header>

        <div className="nac-ask-nac-mobile__scope-bar">
          <DefaultScope filters={filters} />
          <button type="button" className="nac-ask-nac-new-chat" aria-expanded={historyOpen} aria-controls={historyOpen ? "ask-nac-conversations" : undefined} onClick={() => setHistoryOpen((open) => !open)}>
            <MessageSquare size={16} aria-hidden />
            <span>Conversations{threads.length ? ` (${threads.length})` : ""}</span>
          </button>
        </div>
        <main className="nac-ask-nac-mobile__body">
          {historyOpen ? <ConversationHistory mobile threads={threads} activeThreadId={activeThreadId} onNew={clearChat} onOpen={openThread} onDelete={deleteThread} loading={loading} persistent={historySaved} onClose={() => setHistoryOpen(false)} /> : <>
          {messages.length === 0 && !loading ? (
            <div className="nac-ask-nac-mobile__empty">
              <p className="nac-ask-nac-mobile__welcome">{MOBILE_WELCOME}</p>
              <ul className="nac-ask-nac-mobile__examples" aria-label="Example questions">
                {MOBILE_WELCOME_EXAMPLES.map((example) => (
                  <li key={example}>
                    <button type="button" onClick={() => submitQuestion(example)} disabled={loading}>
                      {example}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <AskNacMessageList
            messages={messages}
            loading={loading}
            filters={filters}
            scrollAnchorRef={scrollAnchorRef}
            compact={true}
          />
          </>}
        </main>

        <footer className="nac-ask-nac-mobile__footer">
          <AskNacComposer
            value={draft}
            onChange={setDraft}
            onSubmit={submitQuestion}
            loading={loading}
            suggestions={suggestions}
            inputRef={inputRef}
            placeholder={composerPlaceholder}
            variant="mobile"
          />
        </footer>

        <IntelligenceMobileMoreMenu
          open={moreOpen}
          onClose={() => setMoreOpen(false)}
          onSelect={onMobileNavigate}
          showNewChat={messages.length > 0 && !loading}
          onNewChat={clearChat}
        />
      </div>
    );
  }

  const showEmptyState = messages.length === 0 && !loading;
  const inConversation = messages.length > 0 || loading;

  return (
    <div className={`nac-ask-nac-tab nac-ask-nac-workspace${historyOpen ? "" : " is-history-collapsed"}`} data-testid="ask-nac-workspace">
      {historyOpen ? <ConversationHistory threads={threads} activeThreadId={activeThreadId} onNew={clearChat} onOpen={openThread} onDelete={deleteThread} loading={loading} persistent={historySaved} /> : null}
      <div className="nac-ask-nac-workspace__column">
        <header
          className={`nac-glass-panel nac-ask-nac-hero${inConversation ? " nac-ask-nac-hero--compact" : ""}`.trim()}
        >
          <div className="nac-ask-nac-hero__top">
            <div>
              <p className="nac-ask-nac-eyebrow">NAC / INTELLIGENCE WORKSPACE</p>
              <h2>Ask NAC</h2>
              <DefaultScope filters={filters} />
              {!inConversation ? (
                <p className="nac-ask-nac-subtitle">
                  Explore operations, guest feedback, staff performance and commercial results with source-backed answers.
                </p>
              ) : null}
            </div>
            <div className="nac-ask-nac-hero__actions">
              <button
                type="button"
                className="nac-ask-nac-new-chat"
                aria-expanded={historyOpen}
                aria-controls={historyOpen ? "ask-nac-conversations" : undefined}
                onClick={() => setHistoryOpen((open) => !open)}
              >
                <MessageSquare size={16} aria-hidden />
                <span>{historyOpen ? "Hide conversations" : "Conversations"}</span>
              </button>
              {messages.length ? (
                <button
                  type="button"
                  className="nac-ask-nac-new-chat"
                  onClick={clearChat}
                  disabled={loading}
                  aria-label="Start a new chat"
                >
                  <MessageSquarePlus size={16} aria-hidden />
                  <span>New chat</span>
                </button>
              ) : null}
              <div
                className={`nac-ask-nac-server-status nac-ask-nac-server-status--${statusBadge.tone}`}
                title={statusBadge.label}
              >
                {statusBadge.tone === "local" ? <ServerOff size={16} /> : <Server size={16} />}
                <span>{statusBadge.label}</span>
              </div>
            </div>
          </div>

          {!isSupabaseConfigured() ? (
            <p className="nac-ask-nac-config-warn">Supabase is not configured — metric queries will not run.</p>
          ) : null}
        </header>

        <section className="nac-ask-nac-chat nac-ask-nac-chat--page" data-testid="ask-nac-chat-page">
          {showEmptyState ? (
            <div className="nac-ask-nac-empty nac-ask-nac-empty--chat">
              <Sparkles size={20} aria-hidden />
              <p>
                Ask a question about your restaurant. Explore incidents, guest complaints, staff, sales, or uploaded reports.
              </p>
            </div>
          ) : null}

          <AskNacMessageList
            messages={messages}
            loading={loading}
            filters={filters}
            scrollAnchorRef={scrollAnchorRef}
          />
        </section>

        <AskNacComposer
          value={draft}
          onChange={setDraft}
          onSubmit={submitQuestion}
          loading={loading}
          suggestions={suggestions}
          inputRef={inputRef}
          placeholder={composerPlaceholder}
        />
      </div>

      {showVaultPanel ? <AskNacDataVaultPanel session={session} /> : null}
    </div>
  );
}
