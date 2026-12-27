export const PRACTICE_VOICE_ENTRY_STATE = { startPracticeInVoice: true } as const;

export const PRACTICE_SCENARIO_MAX_LENGTH = 3000;

export const PRACTICE_SUGGESTIONS = [
  {
    labelKey: "aiMentorPractice.form.suggestions.delayedOrder.label",
    valueKey: "aiMentorPractice.form.suggestions.delayedOrder.value",
  },
  {
    labelKey: "aiMentorPractice.form.suggestions.orderMistake.label",
    valueKey: "aiMentorPractice.form.suggestions.orderMistake.value",
  },
  {
    labelKey: "aiMentorPractice.form.suggestions.sensitiveData.label",
    valueKey: "aiMentorPractice.form.suggestions.sensitiveData.value",
  },
] as const;
