import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DAY_MS,
  questionFlag,
  readiness,
  reviewStates,
  studyActivity,
  topicMastery,
} from "../../src/modules/insights/study-insights.js";

const NOW = new Date("2027-01-10T09:00:00Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS);
const answer = (questionId: string, isCorrect: boolean, days: number) => ({
  questionId,
  isCorrect,
  at: daysAgo(days),
});

describe("Study insights", () => {
  it("counts recent answers more than old ones", () => {
    const old = [0, 1, 2, 3].map((n) => answer(`o${n}`, false, 120));
    const recent = [0, 1, 2, 3].map((n) => answer(`r${n}`, true, 1));
    const improved = topicMastery("T", 10, [...old, ...recent], NOW);
    assert.ok(improved.mastery > 70, String(improved.mastery));
    assert.equal(topicMastery("T", 10, [], NOW).mastery, 0);
    assert.equal(topicMastery("T", 10, [answer("a", true, 0)], NOW).level, "new");
  });

  it("gives no readiness score until there are enough answers", () => {
    const topic = (answered: number) => ({ topic: "T", questionCount: 5, answered, mastery: 80, level: "strong" as const });
    assert.deepEqual(readiness([topic(4)], []), { score: null, topicScore: 80, examScore: null, answersNeeded: 6 });
    assert.equal(readiness([topic(10)], [90, 60, 60, 0]).score, 76);
    assert.equal(readiness([], []).score, null);
  });

  it("counts topics never tried against readiness", () => {
    const tried = { topic: "A", questionCount: 10, answered: 20, mastery: 90, level: "strong" as const };
    const untried = { topic: "B", questionCount: 10, answered: 0, mastery: 0, level: "new" as const };
    assert.equal(readiness([tried, untried], []).topicScore, 45);
  });

  it("masters a mistake only after three spaced correct reviews", () => {
    const wrong = answer("q", false, 10);
    const [rushed] = reviewStates([wrong, answer("q", true, 9.9), answer("q", true, 9.8), answer("q", true, 9.7)]);
    assert.equal(rushed!.correctReviews, 1);
    const [spaced] = reviewStates([wrong, answer("q", true, 9), answer("q", true, 7), answer("q", true, 3)]);
    assert.equal(spaced!.mastered, true);
    const [again] = reviewStates([wrong, answer("q", true, 9), answer("q", true, 7), answer("q", true, 3), answer("q", false, 1)]);
    assert.deepEqual([again!.mastered, again!.correctReviews], [false, 0]);
    assert.deepEqual(reviewStates([answer("x", true, 1)]), []);
  });

  it("keeps the streak alive until the day is over and uses Ethiopian days", () => {
    const yesterdayOnly = studyActivity([daysAgo(1), daysAgo(2), daysAgo(5)], NOW);
    assert.equal(yesterdayOnly.currentStreak, 2);
    assert.equal(yesterdayOnly.longestStreak, 2);
    assert.equal(yesterdayOnly.answeredToday, 0);
    assert.equal(studyActivity([daysAgo(2)], NOW).currentStreak, 0);
    // 22:00 UTC is already the next day in Addis Ababa
    assert.equal(studyActivity([new Date("2027-01-09T22:00:00Z")], NOW).answeredToday, 1);
    assert.equal(yesterdayOnly.days.length, 84);
    assert.equal(yesterdayOnly.days.at(-1)!.date, "2027-01-10");
  });

  it("flags a question when most students pick the same wrong option", () => {
    const options = (correct: number, wrongA: number, wrongB: number) => [
      { optionText: "A", isCorrect: true, picks: correct },
      { optionText: "B", isCorrect: false, picks: wrongA },
      { optionText: "C", isCorrect: false, picks: wrongB },
    ];
    assert.equal(questionFlag(options(2, 8, 0)), "CHECK_ANSWER_KEY");
    assert.equal(questionFlag(options(2, 4, 4)), "VERY_HARD");
    assert.equal(questionFlag(options(6, 3, 1)), null);
    assert.equal(questionFlag(options(0, 4, 0)), null);
  });
});
