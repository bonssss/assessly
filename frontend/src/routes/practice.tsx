import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Shuffle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { PracticeQuestion } from "@/components/PracticeQuestion";
import { StudentShell } from "@/components/StudentShell";
import { PageHeader, Section, btn, input } from "@/components/ui-kit";
import { api } from "@/lib/api";
import type { DepartmentInsights, PracticeQuestionData } from "@/lib/api/insights.api";

const SET_SIZE = 5;
const DIFFICULTIES = ["EASY", "MEDIUM", "HARD"];

interface PracticeFilters {
  departmentId?: string;
  topic?: string;
  difficulty?: string;
}

export const Route = createFileRoute("/practice")({
  validateSearch: (search: Record<string, unknown>): PracticeFilters => {
    const filters: PracticeFilters = {};
    for (const key of ["departmentId", "topic", "difficulty"] as const) {
      const value = search[key];
      if (typeof value === "string" && value) filters[key] = value;
    }
    return filters;
  },
  head: () => ({
    meta: [
      { title: "Practice Questions — Assessly" },
      { name: "description", content: "Department practice questions and self-assessment." },
      { property: "og:title", content: "Practice Questions — Assessly" },
    ],
  }),
  component: PracticeComponent,
});

function PracticeComponent() {
  const { departmentId, topic, difficulty } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [questions, setQuestions] = useState<PracticeQuestionData[]>([]);
  const [departments, setDepartments] = useState<DepartmentInsights[]>([]);
  const [loading, setLoading] = useState(true);
  const [trialQuota, setTrialQuota] = useState({ used: 0, limit: 5 });
  // Departments unlocked by an active pass; null means every department
  const [unlocked, setUnlocked] = useState<Set<string | null>>(new Set());
  const latestLoad = useRef(0);

  const loadQuestions = async () => {
    const thisLoad = ++latestLoad.current;
    setLoading(true);
    try {
      const { questions: drawn } = await api.questions.list({
        limit: SET_SIZE,
        random: true,
        ...(departmentId && { departmentId }),
        ...(topic && { topic }),
        ...(difficulty && { difficulty }),
      });
      // Changing a filter quickly must not let an older answer replace a newer one
      if (thisLoad === latestLoad.current) setQuestions(drawn);
    } catch (err: any) {
      if (thisLoad === latestLoad.current) {
        setQuestions([]);
        toast.error(err.message || "Failed to load questions");
      }
    } finally {
      if (thisLoad === latestLoad.current) setLoading(false);
    }
  };

  useEffect(() => {
    loadQuestions();
  }, [departmentId, topic, difficulty]);

  useEffect(() => {
    api.entitlements
      .getStatus()
      .then((status) => {
        setTrialQuota({ used: status.trial.usedCount, limit: status.trial.quotaLimit });
        setUnlocked(new Set(status.activeEntitlements.map((e) => e.departmentId)));
      })
      .catch(() => {});
    api.insights
      .getStudyInsights()
      .then((insights) => setDepartments(insights.departments))
      .catch(() => {});
  }, []);

  const setFilter = (change: PracticeFilters) =>
    navigate({
      search: Object.fromEntries(
        Object.entries({ departmentId, topic, difficulty, ...change }).filter(([, value]) => value),
      ),
      replace: true,
    });

  const topics = [
    ...new Set(
      departments
        .filter((d) => !departmentId || d.department.id === departmentId)
        .flatMap((d) => d.topics.map((t) => t.topic)),
    ),
  ].sort();

  const isCovered = (q: PracticeQuestionData) => unlocked.has(null) || unlocked.has(q.departmentId);
  const allCovered = questions.length > 0 ? questions.every(isCovered) : unlocked.size > 0;
  const isQuotaExhausted = !allCovered && trialQuota.used >= trialQuota.limit;

  return (
    <StudentShell>
      <PageHeader
        title="Practice Arena"
        description="Random questions from your departments, marked as soon as you answer."
        action={
          <div className="flex items-center gap-2">
            <button onClick={loadQuestions} disabled={loading} className={btn.secondary}>
              <Shuffle className="size-3.5" /> New Questions
            </button>
            <Link to="/exams" className={btn.primary}>
              Take a Timed Exam <ArrowRight className="size-4" />
            </Link>
          </div>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <select
          aria-label="Department"
          value={departmentId ?? ""}
          onChange={(e) => setFilter({ departmentId: e.target.value, topic: "" })}
          className={input}
        >
          <option value="">All my departments</option>
          {departments.map(({ department }) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Topic"
          value={topic ?? ""}
          onChange={(e) => setFilter({ topic: e.target.value })}
          className={input}
        >
          <option value="">All topics</option>
          {topic && !topics.includes(topic) && <option value={topic}>{topic}</option>}
          {topics.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="Difficulty"
          value={difficulty ?? ""}
          onChange={(e) => setFilter({ difficulty: e.target.value })}
          className={input}
        >
          <option value="">Any difficulty</option>
          {DIFFICULTIES.map((level) => (
            <option key={level} value={level}>
              {level}
            </option>
          ))}
        </select>
      </div>

      {isQuotaExhausted && (
        <div className="mb-6 flex items-center justify-between gap-4 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm text-foreground">
          <div>
            <strong className="block font-semibold">
              Free credits used ({trialQuota.used}/{trialQuota.limit})
            </strong>
            <span>Buy an access pass to keep practising.</span>
          </div>
          <Link to="/payments" className={btn.primary}>
            Purchase Access Pass
          </Link>
        </div>
      )}

      <Section
        title="Practice Set"
        action={
          <span className="text-xs font-normal text-muted-foreground">
            {allCovered
              ? "Full access"
              : `${Math.max(0, trialQuota.limit - trialQuota.used)} free credits left`}
          </span>
        }
      >
        {loading ? (
          <p className="p-4 text-sm text-muted-foreground">Drawing questions…</p>
        ) : questions.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">No questions match these filters.</p>
        ) : (
          <div className="divide-y">
            {questions.map((question, index) => (
              <PracticeQuestion
                key={question.id}
                question={question}
                label={`Question ${index + 1} of ${questions.length}`}
                locked={isQuotaExhausted && !isCovered(question)}
                onAnswered={() => {
                  if (!isCovered(question))
                    setTrialQuota((prev) => ({ ...prev, used: prev.used + 1 }));
                }}
              />
            ))}
          </div>
        )}
      </Section>
    </StudentShell>
  );
}
