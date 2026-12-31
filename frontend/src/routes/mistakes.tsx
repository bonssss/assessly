import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarClock, CheckCircle2, NotebookPen } from "lucide-react";
import { useEffect, useState } from "react";
import { PracticeQuestion } from "@/components/PracticeQuestion";
import { StudentShell } from "@/components/StudentShell";
import { PageHeader, Section, Stat, btn } from "@/components/ui-kit";
import { api } from "@/lib/api";
import type { Mistakes } from "@/lib/api/insights.api";

export const Route = createFileRoute("/mistakes")({
  head: () => ({
    meta: [
      { title: "Mistakes Notebook — Assessly" },
      { name: "description", content: "Review the questions you got wrong until they stick." },
    ],
  }),
  component: MistakesComponent,
});

function MistakesComponent() {
  const [mistakes, setMistakes] = useState<Mistakes | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answered, setAnswered] = useState(0);

  const load = () => {
    setError(null);
    api.insights
      .getMistakes()
      .then((data) => {
        setAnswered(0);
        setMistakes(data);
      })
      .catch((err) => setError(err.message || "Your mistakes could not be loaded"));
  };
  useEffect(load, []);

  return (
    <StudentShell>
      <PageHeader
        title="Mistakes Notebook"
        description="Questions you got wrong come back after 1 day, then 3 days. Three correct reviews in a row and they are mastered."
      />
      {error && (
        <div className="rounded-lg border p-6 text-center text-sm">
          <p className="mb-3 text-muted-foreground">{error}</p>
          <button onClick={load} className={btn.outline}>
            Try again
          </button>
        </div>
      )}
      {!mistakes && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {mistakes && !error && (
        <>
          <div className="mb-6 grid grid-cols-3 gap-4">
            <Stat label="Due Now" value={mistakes.dueCount} icon={NotebookPen} />
            <Stat
              label="Coming Up"
              value={mistakes.upcomingCount}
              {...(mistakes.nextDueAt && {
                hint: `Next: ${new Date(mistakes.nextDueAt).toLocaleDateString()}`,
              })}
              icon={CalendarClock}
            />
            <Stat label="Mastered" value={mistakes.masteredCount} icon={CheckCircle2} />
          </div>
          <Section
            title="Due for Review"
            action={
              <span className="text-xs text-muted-foreground">
                Without an active pass, each answer uses 1 free credit
              </span>
            }
          >
            {mistakes.questions.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                <p className="mb-4">Nothing to review right now.</p>
                <Link to="/practice" className={btn.primary}>
                  Practise new questions
                </Link>
              </div>
            ) : (
              <div className="divide-y">
                {mistakes.questions.map((question, index) => (
                  <PracticeQuestion
                    key={question.id}
                    question={question}
                    label={`Review ${index + 1} of ${mistakes.questions.length} · ${question.correctReviews}/3 correct so far`}
                    onAnswered={() => setAnswered((count) => count + 1)}
                  />
                ))}
              </div>
            )}
          </Section>
          {answered > 0 && (
            <div className="mt-4 flex justify-end">
              <button onClick={load} className={btn.primary}>
                {mistakes.dueCount > answered ? "Continue reviewing" : "Finish"}
              </button>
            </div>
          )}
        </>
      )}
    </StudentShell>
  );
}
