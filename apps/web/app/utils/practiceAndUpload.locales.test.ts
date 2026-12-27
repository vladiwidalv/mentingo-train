import { requireDefined } from "@repo/shared";
import { createInstance } from "i18next";
import { describe, expect, it } from "vitest";

import { PRACTICE_SUGGESTIONS } from "~/modules/AiMentorPractice/aiMentorPractice.constants";
import { createPracticeFormSchema } from "~/modules/AiMentorPractice/aiMentorPractice.schema";

const locales = import.meta.glob<{ default: Record<string, unknown> }>(
  "../locales/*/translation.json",
  {
    eager: true,
  },
);

describe("practice examples and upload limits", () => {
  it.each(Object.entries(locales))(
    "keeps local copy and size parameters in %s",
    async (path, resource) => {
      const language = requireDefined(path.split("/").at(-2), "Locale path has no language");
      const i18n = createInstance();
      await i18n.init({
        lng: language,
        fallbackLng: false,
        resources: { [language]: { translation: resource.default } },
      });

      const schema = createPracticeFormSchema("Required");
      for (const { labelKey, valueKey } of PRACTICE_SUGGESTIONS) {
        expect(i18n.exists(labelKey)).toBe(true);
        expect(i18n.t(labelKey).trim()).not.toBe("");
        expect(i18n.exists(valueKey)).toBe(true);
        expect(schema.safeParse({ scenario: i18n.t(valueKey) }).success).toBe(true);
      }

      for (const key of [
        "uploadFile.details.video",
        "modernCourseView.media.imageLimit",
        "modernCourseView.media.videoLimit",
      ]) {
        expect(i18n.t(key, { maxSize: "37 MB" })).toContain("37 MB");
      }
      const audioError = i18n.t("files.toast.audioFileTooLarge", { size: 37, unit: "MiB" });
      expect(audioError).toContain("37");
      expect(audioError).toContain("MiB");
    },
  );
});
