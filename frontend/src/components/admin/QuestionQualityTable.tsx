import { useEffect, useState } from "react";
import { toast } from "sonner";
import { DataTable } from "./DataTable";
import { api } from "@/lib/api";
import type { QuestionQuality } from "@/lib/api/insights.api";

const FLAGS = {
  CHECK_ANSWER_KEY: { label: "Check answer key", style: "bg-destructive/10 text-destructive" },
  VERY_HARD: { label: "Very hard", style: "bg-warning/10 text-warning" },
  VERY_EASY: { label: "Very easy", style: "bg-accent text-brand" },
} as const;

const flagLabel = (row: QuestionQuality) => (row.flag ? FLAGS[row.flag].label : "No problem found");

/** How students answer each question. Flags ones where the marked answer is probably wrong. */
export function QuestionQualityTable() {
  const [rows, setRows] = useState<QuestionQuality[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.insights
      .getQuestionQuality()
      .then(setRows)
      .catch((err) => toast.error(err.message || "Failed to load question quality"))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="mt-8">
      <h2 className="text-lg font-semibold">Question Quality</h2>
      <p className="mb-4 mt-1 text-sm text-muted-foreground">
        “Check answer key” means most students chose the same option and it is not the one marked
        correct. Questions need at least 5 answers to be flagged.
      </p>
      <DataTable
        rows={rows}
        loading={loading}
        search={(r) => `${r.body} ${r.topic ?? ""} ${r.department.name}`}
        filters={{
          label: "Results",
          key: flagLabel,
          options: [...Object.values(FLAGS).map((flag) => flag.label), "No problem found"],
        }}
        exportAs={{
          name: "question-quality",
          columns: [
            ["Question", (r) => r.body],
            ["Department", (r) => r.department.name],
            ["Topic", (r) => r.topic],
            ["Answers", (r) => r.answers],
            ["Correct %", (r) => r.correctRate],
            ["Result", flagLabel],
          ],
        }}
        cols={[
          {
            h: "Question",
            r: (r) => (
              <div className="max-w-md">
                <div className="line-clamp-2 font-medium">{r.body}</div>
                <div className="text-xs text-muted-foreground">
                  {r.department.name} · {r.topic || "General"}
                </div>
              </div>
            ),
          },
          {
            h: "Choices",
            r: (r) => (
              <ul className="space-y-0.5 text-xs">
                {r.options.map((option, index) => (
                  <li key={index} className={option.isCorrect ? "font-semibold text-success" : ""}>
                    {option.picks} × {option.optionText}
                  </li>
                ))}
              </ul>
            ),
          },
          { h: "Correct", r: (r) => <span className="font-semibold">{r.correctRate}%</span> },
          {
            h: "Result",
            r: (r) =>
              r.flag && (
                <span
                  className={`whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium ${FLAGS[r.flag].style}`}
                >
                  {FLAGS[r.flag].label}
                </span>
              ),
          },
        ]}
      />
    </div>
  );
}
