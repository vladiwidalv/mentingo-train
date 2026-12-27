import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWith } from "~/utils/testUtils";

import { AI_MENTOR_PRACTICE_HANDLES } from "../../../../../e2e/data/ai-mentor-practice/handles";

import { WidgetStudentAiMentorPractice } from "./student-ai-mentor-practice";

const createPractice = vi.hoisted(() => vi.fn());

vi.mock("~/api/mutations/useCreateAiMentorPractice", () => ({
  useCreateAiMentorPractice: () => ({ mutateAsync: createPractice, isPending: false }),
}));
vi.mock("~/api/queries/useAiMentorPracticeToday", () => ({
  useAiMentorPracticeToday: () => ({ data: null, isLoading: false, isError: false }),
}));
vi.mock("~/api/queries/useLumaConfigured", () => ({
  useLumaConfigured: () => ({ data: null }),
}));
vi.mock("motion/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("motion/react")>()),
  useReducedMotion: () => true,
}));

const renderScenario = () => {
  renderWith({ withQuery: true }).render(<WidgetStudentAiMentorPractice />);
  return {
    input: screen.getByTestId(AI_MENTOR_PRACTICE_HANDLES.SCENARIO_INPUT),
    submit: screen.getByTestId(AI_MENTOR_PRACTICE_HANDLES.SUBMIT_BUTTON),
  };
};

describe("AI Mentor dashboard practice scenario", () => {
  beforeEach(() => {
    createPractice.mockReset().mockResolvedValue({ id: "practice" });
  });

  it("blocks whitespace and oversized scenarios even on keyboard submission", () => {
    const { input, submit } = renderScenario();

    expect(input).toHaveAttribute("maxlength", "3000");
    expect(submit).toBeDisabled();
    for (const value of ["   ", "a".repeat(3001), "🙂".repeat(1500) + "a"]) {
      fireEvent.change(input, { target: { value } });
      expect(submit).toBeDisabled();
      fireEvent.keyDown(input, { key: "Enter" });
      expect(createPractice).not.toHaveBeenCalled();
    }
  });

  it("trims a one-character scenario submitted with Enter", async () => {
    const { input } = renderScenario();

    fireEvent.change(input, { target: { value: "  Ж  " } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(createPractice).toHaveBeenCalledWith(expect.objectContaining({ scenario: "Ж" }));
    await waitFor(() => expect(input).toHaveValue(""));
  });

  it("preserves the full scenario at the 3000 UTF-16 code unit boundary", async () => {
    const { input, submit } = renderScenario();
    const scenario = "a".repeat(2998) + "🙂";

    fireEvent.change(input, { target: { value: scenario } });
    fireEvent.click(submit);

    expect(createPractice).toHaveBeenCalledWith(expect.objectContaining({ scenario }));
    await waitFor(() => expect(input).toHaveValue(""));
  });
});
