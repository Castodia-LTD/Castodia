import { afterEach, describe, expect, it, vi } from "vitest";
import { clearDailyNoteDrafts, dailyNoteKey, readDailyNoteDraft } from "@/lib/care/timelines/dailyNoteDraft";

function createStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
    key: (index) => [...data.keys()][index] ?? null,
    clear: () => data.clear(),
  };
}

const key = dailyNoteKey("staff", "org", "person");
const note = {
  id: "entry-id",
  content: "Test daily note",
  eventTime: "2026-11-30T23:55:00.000Z",
  updatedAt: Date.parse("2026-12-01T00:05:00.000Z"),
  submitted: true,
};

afterEach(() => vi.unstubAllGlobals());

describe("tab-scoped Daily Note drafts", () => {
  it("restores the original time and retry ID only in the matching scope", () => {
    const storage = createStorage();
    vi.spyOn(Date, "now").mockReturnValue(note.updatedAt);
    storage.setItem(key, JSON.stringify(note));
    expect(readDailyNoteDraft(storage, key)).toEqual(note);
    expect(readDailyNoteDraft(storage, dailyNoteKey("other staff", "org", "person"))).toBeNull();
    expect(readDailyNoteDraft(storage, dailyNoteKey("staff", "other org", "person"))).toBeNull();
    expect(readDailyNoteDraft(storage, dailyNoteKey("staff", "org", "other person"))).toBeNull();
  });

  it("removes stale and malformed drafts", () => {
    const storage = createStorage();
    vi.spyOn(Date, "now").mockReturnValue(note.updatedAt + 12 * 60 * 60 * 1000);
    for (const value of [JSON.stringify(note), "{unreadable"]) {
      storage.setItem(key, value);
      expect(readDailyNoteDraft(storage, key)).toBeNull();
      expect(storage.getItem(key)).toBeNull();
    }
  });

  it("clears all Daily Note drafts while preserving other browser state", () => {
    const storage = createStorage();
    vi.stubGlobal("window", { sessionStorage: storage });
    storage.setItem(key, JSON.stringify(note));
    storage.setItem(dailyNoteKey("staff", "org", "other person"), JSON.stringify(note));
    storage.setItem("other-feature", "keep");
    clearDailyNoteDrafts();
    expect(storage.length).toBe(1);
    expect(storage.getItem("other-feature")).toBe("keep");
  });
});
