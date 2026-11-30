const prefix = "castodia.daily-note.";
const retentionMs = 12 * 60 * 60 * 1000;

export const dailyNoteType = "Daily Note";

export type DailyNoteDraft = {
  id: string;
  content: string;
  eventTime: string;
  updatedAt: number;
  submitted: boolean;
};

export function dailyNoteKey(accountId: string, organisationId: string, personId: string) {
  return prefix + JSON.stringify([accountId, organisationId, personId]);
}

export function readDailyNoteDraft(storage: Storage, key: string): DailyNoteDraft | null {
  const raw = storage.getItem(key);
  if (!raw) return null;

  let draft: Partial<DailyNoteDraft> | null;
  try {
    draft = JSON.parse(raw);
  } catch {
    draft = null;
  }

  if (
    draft &&
    typeof draft.id === "string" &&
    typeof draft.content === "string" &&
    typeof draft.eventTime === "string" &&
    Number.isFinite(Date.parse(draft.eventTime)) &&
    typeof draft.updatedAt === "number" &&
    Date.now() - draft.updatedAt < retentionMs &&
    typeof draft.submitted === "boolean"
  ) {
    return { ...draft } as DailyNoteDraft;
  }

  storage.removeItem(key);
  return null;
}

export function clearDailyNoteDrafts() {
  try {
    const storage = window.sessionStorage;
    for (let index = storage.length - 1; index >= 0; index--) {
      const key = storage.key(index);
      if (key?.startsWith(prefix)) storage.removeItem(key);
    }
  } catch {
    // Browser storage can be disabled.
  }
}
