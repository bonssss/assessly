import { CheckCircle, Lock, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { btn } from "@/components/ui-kit";
import { api } from "@/lib/api";
import type { PracticeQuestionData } from "@/lib/api/insights.api";

interface PracticeQuestionProps {
  question: PracticeQuestionData;
  label: string;
  locked?: boolean;
  onAnswered?: (isCorrect: boolean) => void;
}

/** One question the student answers and gets marked straight away. */
export function PracticeQuestion({
  question,
  label,
  locked = false,
  onAnswered,
}: PracticeQuestionProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const [result, setResult] = useState<Awaited<
    ReturnType<typeof api.questions.submitPractice>
  > | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const isLocked = locked && !result;

  const checkAnswer = async () => {
    if (!selected) return;
    setSubmitting(true);
    try {
      const res = await api.questions.submitPractice(question.id, selected);
      setResult(res);
      onAnswered?.(res.isCorrect);
    } catch (err: any) {
      toast.error(
        err.code === "PAYWALL_REQUIRED"
          ? "You have used all your free credits. Buy a pass to continue."
          : err.message || "Your answer could not be checked",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const optionStyle = (optionId: string) => {
    if (result?.correctOptionId === optionId)
      return "border-success bg-success/10 text-success font-medium";
    if (result && selected === optionId)
      return "border-destructive bg-destructive/10 text-destructive";
    if (selected === optionId) return "border-primary bg-primary/5 ring-1 ring-primary";
    return "bg-card hover:bg-muted/50";
  };

  return (
    <div className="p-5">
      <div className="flex items-start justify-between gap-4">
        <span className="text-sm font-semibold text-muted-foreground">{label}</span>
        <span className="rounded bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
          {question.topic || "General"} · {question.difficulty}
        </span>
      </div>

      <p className="mt-2 text-base font-medium text-foreground">{question.body}</p>

      <div className="mt-4 space-y-2">
        {question.options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={selected === option.id}
            disabled={result !== null || isLocked}
            onClick={() => setSelected(option.id)}
            className={`flex w-full items-center justify-between rounded-lg border p-3 text-left text-sm transition-colors ${optionStyle(option.id)}`}
          >
            <span>{option.optionText}</span>
            {result?.correctOptionId === option.id && (
              <CheckCircle className="size-4 text-success" aria-label="Correct answer" />
            )}
            {result && !result.isCorrect && selected === option.id && (
              <XCircle className="size-4 text-destructive" aria-label="Your answer" />
            )}
          </button>
        ))}
      </div>

      {result && (
        <div className="mt-3 rounded-md border bg-muted/60 p-3 text-xs text-muted-foreground">
          <strong className={result.isCorrect ? "text-success" : "text-destructive"}>
            {result.isCorrect ? "Correct." : "Not quite."}
          </strong>{" "}
          {result.explanation}
        </div>
      )}

      {!result && (
        <div className="mt-4 flex justify-end">
          {isLocked ? (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Lock className="size-3.5" /> Locked: no free credits left
            </span>
          ) : (
            <button
              type="button"
              disabled={!selected || submitting}
              onClick={checkAnswer}
              className={`${btn.primary} px-3 py-1.5 text-xs`}
            >
              {submitting ? "Checking…" : "Check Answer"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
