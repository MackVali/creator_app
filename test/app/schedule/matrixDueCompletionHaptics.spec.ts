import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const matrixContent = readFileSync(
  "src/app/(app)/schedule/matrix/MatrixContent.tsx",
  "utf8"
);

const countOccurrences = (content: string, needle: string) =>
  content.split(needle).length - 1;

const callbackBlock = (name: string) => {
  const start = matrixContent.indexOf(`const ${name} = useCallback(`);
  expect(start).toBeGreaterThanOrEqual(0);
  const next = matrixContent.indexOf("\n  const ", start + 1);
  return matrixContent.slice(start, next === -1 ? undefined : next);
};

const functionBlock = (name: string) => {
  const start = matrixContent.indexOf(`function ${name}(`);
  expect(start).toBeGreaterThanOrEqual(0);
  const next = matrixContent.indexOf("\nfunction ", start + 1);
  return matrixContent.slice(start, next === -1 ? undefined : next);
};

describe("Matrix Due panel completion haptics", () => {
  it("fires one immediate Due completion impact before network requests", () => {
    const block = callbackBlock("handleCompleteDueHabit");
    const haptic = block.indexOf("void hapticMediumImpact();");
    const lock = block.indexOf("pendingCompletionKey = completionKey;");
    const repair = block.indexOf("await reverseMatrixXpOccurrence(");

    expect(countOccurrences(block, "void hapticMediumImpact();")).toBe(1);
    expect(haptic).toBeGreaterThan(lock);
    expect(haptic).toBeLessThan(repair);
    const optimistic = block.indexOf("applyDueOverride(nextDueHabitOverride)");
    expect(optimistic).toBeGreaterThan(haptic);
    expect(optimistic).toBeLessThan(repair);
    expect(block).not.toContain("setState(previousStateForOptimisticRollback)");
    expect(block).toContain("rollbackOptimisticDueHabitCompletion();");
    expect(block.lastIndexOf("if (!completedToday)", haptic)).toBeGreaterThan(lock);
    expect(block).not.toContain("void hapticComplete();");
  });

  it("touch and click Due-card entry points converge before the haptic call", () => {
    const block = callbackBlock("handleCompleteDueHabit");
    const dueHabitCard = functionBlock("DueHabitCard");
    const routineCard = functionBlock("MatrixRoutineCard");
    const todoRow = functionBlock("MatrixTodoRow");

    expect(block.indexOf("if (completingDueHabitIdsRef.current.has(habitId)) return false;"))
      .toBeLessThan(block.indexOf("completingDueHabitIdsRef.current.add(habitId);"));
    expect(block.indexOf("completingDueHabitIdsRef.current.add(habitId);"))
      .toBeLessThan(block.indexOf("const response = await fetch("));
    expect(dueHabitCard).toContain("const completeHabit = useCallback");
    expect(dueHabitCard).toContain("onComplete(habit.id, isCompletedToday, source)");
    expect(dueHabitCard).not.toContain("hapticComplete");
    expect(routineCard).not.toContain("hapticComplete");
    expect(todoRow).not.toContain("hapticComplete");
  });

  it("card interactions and form-open paths do not trigger completion haptics", () => {
    const block = callbackBlock("handleCompleteDueHabit");
    const dueHabitCard = functionBlock("DueHabitCard");
    const memoOpenBranch = block.slice(
      block.indexOf("!bypassMemoCaptureRef.current"),
      block.indexOf("if (completingDueHabitIdsRef.current.has(habitId))")
    );

    expect(memoOpenBranch).toContain("setMemoCompletionState({");
    expect(memoOpenBranch).not.toContain("hapticComplete");
    expect(dueHabitCard).toContain("fabCreation.requestEntityEdit({");
    expect(dueHabitCard).not.toContain("hapticComplete");
  });

  it("scheduled Matrix completion fires one immediate impact", () => {
    const scheduledBlock = callbackBlock("commitScheduledEventCompletion");
    const scheduledCard = functionBlock("ScheduledEventCard");

    expect(countOccurrences(scheduledBlock, "void hapticMediumImpact();")).toBe(1);
    expect(scheduledBlock).toContain('persistedStatus === "completed"');
    expect(scheduledBlock).toContain("options?.hapticOnComplete !== false");
    expect(scheduledBlock.indexOf("void hapticMediumImpact();")).toBeLessThan(
      scheduledBlock.indexOf("await reverseMatrixXpOccurrence(")
    );
    expect(scheduledCard).toContain(
      "const targetHabit = event.routine.habits.find("
    );
    expect(scheduledCard).toContain("hapticOnComplete: true");
    expect(scheduledCard).not.toContain("shouldFireCompletionHaptic");
  });
});
