"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { FormAlert, FormInput, FormLabel, FormTextarea, primaryActionBase, secondaryActionBase } from "@/components/care/timelines/forms/shared";
import { dailyNoteType, readDailyNoteDraft, type DailyNoteDraft } from "@/lib/care/timelines/dailyNoteDraft";
import { combineDateAndTime } from "@/lib/shared/date";
import { supabase } from "@/lib/supabase";

type Props = {
  draftKey: string;
  accountId: string;
  personId: string;
  onSaving: (saving: boolean) => void;
  onSaved: () => Promise<void>;
};

function newDraft(): DailyNoteDraft {
  return {
    id: crypto.randomUUID(),
    content: "",
    eventTime: new Date().toISOString(),
    updatedAt: Date.now(),
    submitted: false,
  };
}

export default function DailyNoteForm({ draftKey, accountId, personId, onSaving, onSaved }: Props) {
  const [draft, setDraft] = useState<DailyNoteDraft | null>(null);
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const updateConnection = () => setOffline(!navigator.onLine);
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      updateConnection();
      try {
        setDraft(readDailyNoteDraft(window.sessionStorage, draftKey) ?? newDraft());
      } catch {
        setStorageAvailable(false);
        setDraft(newDraft());
      }
    });
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    return () => {
      active = false;
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
    };
  }, [draftKey]);

  function persist(next: DailyNoteDraft) {
    const updated = { ...next, updatedAt: Date.now() };
    setDraft(updated);
    try {
      if (updated.content) window.sessionStorage.setItem(draftKey, JSON.stringify(updated));
      else window.sessionStorage.removeItem(draftKey);
      setStorageAvailable(true);
    } catch {
      setStorageAvailable(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft?.content.trim() || saving.current || !navigator.onLine) return;
    saving.current = true;
    setBusy(true);
    onSaving(true);
    setError("");

    try {
      const { data, error: authError } = await supabase.auth.getUser();
      if (authError || data.user?.id !== accountId) {
        setError("Your sign-in could not be verified. Check the connection and try again.");
        return;
      }

      // Keep the exact submission and ID until the server confirms it.
      persist({ ...draft, submitted: true });
      const entry = {
        id: draft.id,
        service_user_id: personId,
        created_by: accountId,
        entry_type: dailyNoteType,
        content: draft.content.trim(),
        event_time: draft.eventTime,
      };
      const { error: insertError } = await supabase.from("timeline_entries").insert(entry);
      if (insertError) {
        if (insertError.code !== "23505") throw insertError;
        const { data: existing, error: lookupError } = await supabase
          .from("timeline_entries")
          .select("content, event_time")
          .eq("id", entry.id)
          .eq("created_by", accountId)
          .eq("service_user_id", personId)
          .eq("entry_type", dailyNoteType)
          .maybeSingle();
        if (lookupError || existing?.content !== entry.content ||
          Date.parse(existing.event_time) !== Date.parse(entry.event_time)) {
          throw insertError;
        }
      }
    } catch {
      setError("Castodia could not confirm the save. Reconnect and retry this note to check it reached the timeline.");
      return;
    } finally {
      saving.current = false;
      setBusy(false);
      onSaving(false);
    }

    persist(newDraft());
    await onSaved();
  }

  if (!draft) return <p role="status">Opening Daily Note…</p>;

  const eventDate = new Date(draft.eventTime);
  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="space-y-2">
        <FormLabel htmlFor="daily-note-time">
          Time of note · {eventDate.toLocaleDateString("en-GB", { dateStyle: "long" })}
        </FormLabel>
        <FormInput id="daily-note-time" type="time" required
          value={eventDate.toTimeString().slice(0, 5)} disabled={busy || draft.submitted}
          onChange={(event) => {
            if (event.target.value) persist({ ...draft, eventTime: combineDateAndTime(eventDate, event.target.value) });
          }} />
      </div>
      <div className="space-y-2">
        <FormLabel htmlFor="daily-note">What happened?</FormLabel>
        <FormTextarea id="daily-note" value={draft.content} required readOnly={busy || draft.submitted}
          onChange={(event) => persist({ ...draft, content: event.target.value })} />
      </div>
      {!storageAvailable ? (
        <FormAlert variant="warning">Draft storage is unavailable. Keep this form open until you can save.</FormAlert>
      ) : (
        <FormAlert variant={offline ? "warning" : "info"}>
          {offline && "You’re offline. Reconnect to save to the timeline. "}
          {draft.content ? "Draft saved in this tab." : "Drafts are saved in this tab as you type."} Save before closing the tab or signing out.
        </FormAlert>
      )}
      {draft.submitted && <p className="text-sm text-slate-600">Retry the same note to confirm the save. Check the timeline before discarding an unconfirmed note.</p>}
      {error && <FormAlert variant="error">{error}</FormAlert>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" className={primaryActionBase} disabled={busy || offline || !draft.content.trim()}>
          {busy ? "Saving…" : draft.submitted ? "Retry save" : "Save entry"}
        </button>
        {draft.content && (
          <button type="button" className={secondaryActionBase} disabled={busy} onClick={() => {
            if (window.confirm("Discard this Daily Note draft?")) {
              persist(newDraft());
              setError("");
            }
          }}>Discard draft</button>
        )}
      </div>
    </form>
  );
}
