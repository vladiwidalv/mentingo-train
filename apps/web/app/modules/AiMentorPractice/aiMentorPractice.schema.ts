import { z } from "zod";

import { PRACTICE_SCENARIO_MAX_LENGTH } from "./aiMentorPractice.constants";

export const createPracticeFormSchema = (requiredMessage: string) =>
  z.object({
    scenario: z.string().trim().min(1, requiredMessage).max(PRACTICE_SCENARIO_MAX_LENGTH),
  });

export type PracticeFormValues = z.infer<ReturnType<typeof createPracticeFormSchema>>;
