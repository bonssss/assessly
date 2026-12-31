import { useRef, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { btn, input } from "@/components/ui-kit";

interface Question {
  title: string;
  description: string;
  confirmLabel: string;
  /** Asks for a written reason of at least three characters. */
  reasonLabel?: string;
}

/**
 * Replaces the browser's confirm() and prompt(). `ask` resolves to null when cancelled,
 * and otherwise to the reason, which is empty when none was asked for.
 */
export function useAsk(): {
  ask: (question: Question) => Promise<string | null>;
  dialog: ReactNode;
} {
  const [question, setQuestion] = useState<Question | null>(null);
  const [reason, setReason] = useState("");
  const answer = useRef<(value: string | null) => void>(() => {});

  const ask = (next: Question) => {
    setReason("");
    setQuestion(next);
    return new Promise<string | null>((resolve) => {
      answer.current = resolve;
    });
  };

  const close = (value: string | null) => {
    answer.current(value);
    setQuestion(null);
  };

  const needsReason = Boolean(question?.reasonLabel);
  const dialog = (
    <AlertDialog open={question !== null} onOpenChange={(open) => !open && close(null)}>
      <AlertDialogContent>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            close(reason.trim());
          }}
          className="space-y-4"
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{question?.title}</AlertDialogTitle>
            <AlertDialogDescription>{question?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          {needsReason && (
            <label className="block text-xs font-semibold">
              {question?.reasonLabel}
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={500}
                autoFocus
                className={`${input} mt-1 min-h-20 font-normal`}
              />
            </label>
          )}
          <AlertDialogFooter>
            <button type="button" onClick={() => close(null)} className={btn.ghost}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={needsReason && reason.trim().length < 3}
              className={btn.primary}
            >
              {question?.confirmLabel}
            </button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { ask, dialog };
}
