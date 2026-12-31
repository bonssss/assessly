import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ExamResultSummary } from "@/components/exam/ExamResultSummary";
import { StudentShell } from "@/components/StudentShell";
import { PageHeader, Section, btn, td, th } from "@/components/ui-kit";
import { api } from "@/lib/api";
import type { ExamResult } from "@/lib/api/exams.api";

export const Route = createFileRoute("/results")({
  validateSearch: (search: Record<string, unknown>): { attemptId?: string } =>
    typeof search["attemptId"] === "string" ? { attemptId: search["attemptId"] } : {},
  head: () => ({
    meta: [
      { title: "Past Results — Assessly" },
      { name: "description", content: "Review your previous exams question by question." },
    ],
  }),
  component: ResultsComponent,
});

function ResultsComponent() {
  const { attemptId } = Route.useSearch();
  return attemptId ? <ResultDetail key={attemptId} attemptId={attemptId} /> : <ResultList />;
}

function ResultDetail({ attemptId }: { attemptId: string }) {
  const [result, setResult] = useState<ExamResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.exams
      .getResults(attemptId)
      .then(setResult)
      .catch((err) => setError(err.message || "This result could not be loaded"));
  }, [attemptId]);

  if (result) return <ExamResultSummary examTitle={result.examTitle ?? "Exam"} result={result} />;
  return (
    <StudentShell>
      <PageHeader title="Exam Result" />
      <p className="mb-4 text-sm text-muted-foreground">{error ?? "Loading…"}</p>
      <Link to="/results" search={{}} className={btn.outline}>
        Back to past results
      </Link>
    </StudentShell>
  );
}

function ResultList() {
  const [attempts, setAttempts] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.exams
      .getHistory()
      .then(setAttempts)
      .catch((err) => setError(err.message || "Your results could not be loaded"));
  }, []);

  return (
    <StudentShell>
      <PageHeader
        title="Past Results"
        description="Every exam you have taken. Open one to see your answers and the explanations."
      />
      <Section title={attempts ? `${attempts.length} attempts` : "Attempts"}>
        {!attempts ? (
          <p className="p-4 text-sm text-muted-foreground">{error ?? "Loading…"}</p>
        ) : attempts.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">You have not taken an exam yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b">
                <tr>
                  {["Exam", "Department", "Date", "Score", ""].map((h) => (
                    <th key={h} className={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {attempts.map((attempt) => (
                  <tr key={attempt.id}>
                    <td className={`${td} font-medium`}>{attempt.examTitle}</td>
                    <td className={td}>{attempt.department?.name}</td>
                    <td className={td}>{new Date(attempt.startedAt).toLocaleString()}</td>
                    <td className={`${td} font-semibold`}>
                      {attempt.percentage === null ? "—" : `${attempt.percentage}%`}
                    </td>
                    <td className={`${td} text-right`}>
                      {attempt.status === "IN_PROGRESS" ? (
                        <Link
                          to="/exam"
                          search={{ examId: attempt.examId }}
                          className={`${btn.primary} px-3 py-1.5 text-xs`}
                        >
                          Continue
                        </Link>
                      ) : (
                        <Link
                          to="/results"
                          search={{ attemptId: attempt.id }}
                          className={`${btn.outline} px-3 py-1.5 text-xs`}
                        >
                          Review
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </StudentShell>
  );
}
