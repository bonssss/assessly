import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

export type SaveStatus = "saved" | "saving" | "retrying";
type Answers = Record<string, string>;

const SAVE_DELAY_MS = 1_000;
const RETRY_DELAY_MS = 5_000;

interface AutosaveOptions {
  attemptId?: string;
  answers: Answers;
  /** What the server already held when the attempt was opened. */
  serverAnswers: Answers;
  enabled: boolean;
}

/** Sends changed answers to the server during an exam, one request at a time, retrying on failure. */
export function useAnswerAutosave({
  attemptId,
  answers,
  serverAnswers,
  enabled,
}: AutosaveOptions): { status: SaveStatus; synced: Answers } {
  const [synced, setSynced] = useState<Answers>(serverAnswers);
  const [failed, setFailed] = useState(false);
  const latest = useRef({ attemptId, answers, synced, enabled });
  const inFlight = useRef(false);
  const rejected = useRef(false);

  useEffect(() => {
    setSynced(serverAnswers);
    setFailed(false);
    rejected.current = false;
  }, [attemptId, serverAnswers]);

  useEffect(() => {
    latest.current = { attemptId, answers, synced, enabled };
  });

  const save = useCallback(async (leaving = false) => {
    const { attemptId: id, answers: current, synced: known, enabled: active } = latest.current;
    const changed = Object.entries(current).filter(([q, option]) => known[q] !== option);
    if (!id || !active || rejected.current || changed.length === 0) return;
    if (inFlight.current && !leaving) return;

    inFlight.current = true;
    try {
      await api.exams.saveAnswers(
        id,
        changed.map(([questionId, selectedOptionId]) => ({ questionId, selectedOptionId })),
        leaving,
      );
      if (latest.current.attemptId !== id) return;
      setSynced((prev) => ({ ...prev, ...Object.fromEntries(changed) }));
      setFailed(false);
    } catch (err) {
      if (latest.current.attemptId !== id) return;
      // Already submitted, out of time or not allowed: trying again cannot help
      rejected.current = [400, 403, 404, 409].includes((err as { status?: number }).status ?? 0);
      setFailed(true);
    } finally {
      inFlight.current = false;
    }
  }, []);

  const pending = Object.entries(answers).some(([q, option]) => synced[q] !== option);

  useEffect(() => {
    if (!enabled || !pending) return undefined;
    // Repeats until everything is saved, so a change made during a request is picked up too
    const timer = setInterval(() => void save(), failed ? RETRY_DELAY_MS : SAVE_DELAY_MS);
    return () => clearInterval(timer);
  }, [enabled, pending, failed, save]);

  useEffect(() => {
    const saveNow = () => {
      if (document.visibilityState === "hidden") void save(true);
    };
    const saveOnLeave = () => void save(true);
    document.addEventListener("visibilitychange", saveNow);
    window.addEventListener("pagehide", saveOnLeave);
    return () => {
      document.removeEventListener("visibilitychange", saveNow);
      window.removeEventListener("pagehide", saveOnLeave);
      void save(true); // Leaving through a link inside the app
    };
  }, [save]);

  return { status: !pending ? "saved" : failed ? "retrying" : "saving", synced };
}
