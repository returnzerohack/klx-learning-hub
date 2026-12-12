/**
 * Every user-facing phrase of the AI assistant and its mascot, in one place.
 * Change a name or a sentence here and it updates everywhere: the classic workspace, the
 * companion (mascot) mode, the header, the command palette and the dashboard shortcuts.
 */

/** Product name of the AI assistant. */
export const ASSISTANT_NAME = "Assistant";
/** Name of the mascot that fronts the assistant in companion mode. */
export const MASCOT_NAME = "ReturnZero";

/** The assistant's page. */
export const ASSISTANT_PATH = "/assistant";

/** Link that opens the assistant and, when given, asks `question` straight away. */
export function assistantHref(question?: string): string {
  const q = question?.trim();
  return q ? `${ASSISTANT_PATH}?q=${encodeURIComponent(q)}` : ASSISTANT_PATH;
}

export const ASSISTANT_COPY = {
  /* entry points */
  navLabel: ASSISTANT_NAME,
  navDescription: "Ask questions about learning and compliance",
  askButton: "Ask the assistant",
  openLink: "Open the assistant",
  paletteGroup: ASSISTANT_NAME,
  paletteAsk: (q: string) => `Ask the assistant: “${q}”`,

  /* classic workspace */
  title: "Learning Assistant",
  subtitle: (role: string) => `Your guide to training and compliance. It only uses data your ${role} session can see.`,
  emptyTitle: "How can I help today?",
  emptyBody: "Ask in plain words. Specialist agents look up the answer using the same figures as your dashboards, and every number is checked before you see it.",
  emptyFootnote: "Each question is answered on its own, so include all the details you need.",
  newConversation: "New conversation",
  searchConversations: "Search conversations",
  savedAnalyses: "Saved analyses",
  noConversations: "Your conversations are saved on this device, for your user and role.",
  answerLabel: "Assistant answer",
  working: "Working on it…",
  workingDetail: "Checking your question, choosing the right specialists and gathering the data. The detailed steps appear with the answer.",
  failedTitle: "Sorry, I couldn't answer that",
  tryAgain: "Try again",

  /* composer */
  inputLabel: "Ask about compliance, learning, IFCAM or KPIs",
  inputPlaceholder: "Ask about deadlines, training, compliance or KPIs…",
  sendLabel: "Send question",
  composerHint: "Press Enter to send, Shift + Enter for a new line. The assistant suggests actions; you decide what gets approved.",
} as const;

export type MascotState = "idle" | "listening" | "thinking" | "happy" | "error";

export const MASCOT_COPY = {
  greeting: (firstName: string, hour: number) =>
    `${hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}, ${firstName}`,
  stageHint: `Hover over ${MASCOT_NAME} for shortcuts, or click to ask a question.`,
  idleHint: `Click ${MASCOT_NAME} and start typing`,
  mascotLabel: `${MASCOT_NAME}, your learning companion. Click to ask a question`,
  dockedLabel: (status: string) => `${MASCOT_NAME} is ${status.toLowerCase()}. Click to type a question`,
  inputPlaceholder: `Ask ${MASCOT_NAME} about deadlines, training, compliance or KPIs…`,
  continueChip: "Pick up where you left off",
  untitled: "New conversation",

  status: {
    idle: "Ready",
    listening: "Listening",
    thinking: "Thinking",
    happy: "Here's what I found",
    error: "Something went wrong",
  } satisfies Record<MascotState, string>,

  actions: {
    newChat: "New chat",
    history: "History",
    prompts: "Suggested questions",
    dashboard: "Dashboard",
    approvals: "Approvals",
    compliance: "Compliance",
    settings: "Settings",
    minimize: `Back to ${MASCOT_NAME}`,
    close: "Close",
  },

  screens: {
    title: "Go to a screen",
    open: "Screens",
    filter: "Find a screen…",
    none: "No screen matches.",
    opening: (label: string) => `Opening ${label}…`,
  },
  mini: {
    label: `${MASCOT_NAME}, your companion. Open shortcuts`,
    title: MASCOT_NAME,
    back: "Back",
    expand: `Open ${MASCOT_NAME}`,
    close: "Close shortcuts",
    ask: `Ask ${MASCOT_NAME}, or type “open compliance”…`,
    continueChat: "Continue the conversation",
    hint: "Ask anything, or jump to another screen.",
  },

  historyTitle: "Your conversations",
  historyEmpty: "No conversations yet. They're saved on this device, for your user and role.",
  questionCount: (n: number) => `${n} question${n === 1 ? "" : "s"}`,
  deleteLabel: (title: string) => `Delete “${title}”`,
  promptsTitle: "Suggested questions",
  promptsLoading: "Loading suggestions…",
  agentsLine: (agents: string, llm: boolean) => `Answered by: ${agents}. AI writing ${llm ? "on, checked against the data" : "off, answers use fixed templates"}.`,
} as const;

/** Action cards and file attachments in the assistant. */
export const ACTION_COPY = {
  sectionLabel: "Actions ready for your confirmation",
  kind: { assign: "Assignment", decide: "Approval", remind: "Reminder", plan: "Remediation plan", enrol: "Enrolment" },
  types: { Mandatory: "Mandatory", Recommendation: "Recommended" },
  typeLabel: "Assignment type",
  dateLabel: "Due",
  noteLabel: "Comment (optional)",
  notePlaceholder: "Add a comment (optional)",
  needDate: "Pick a due date for a mandatory assignment.",
  confirm: "Confirm",
  confirmAll: (n: number) => `Confirm all ${n}`,
  dismiss: "Dismiss",
  dismissed: "Dismissed, nothing was changed.",
  open: "Open",
  safety: "Runs only when you confirm",
} as const;

export const ATTACH_COPY = {
  button: "Attach a CSV or Excel file",
  accept: ".csv,.txt,.xlsx,.xlsm,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  remove: (name: string) => `Remove ${name}`,
  wrongType: "Attach a .csv or .xlsx file.",
  tooBig: "The file is larger than 8 MB.",
  dropHint: "Drop the CSV or Excel file to attach it",
  placeholder: "Ask about this file, or just send to get a summary…",
} as const;
