import { COURSE_DUE_DATE_AT_RISK_DAYS } from "@repo/shared";

import { CourseDueDateNotificationService } from "./course-due-date-notification.service";
import { COURSE_DUE_DATE_REMINDER_DAYS } from "./course-due-date-reminders.constants";

describe("CourseDueDateNotificationService UTC windows", () => {
  const repository = {
    findCoursesDueInWindowByLanguage: jest.fn().mockResolvedValue([]),
    findCourseDueDateReminderRecipients: jest.fn().mockResolvedValue([]),
  };
  const service = new CourseDueDateNotificationService(
    repository as never,
    {} as never,
    {} as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("covers the entire UTC day for every deadline in 2026 including both DST changes", async () => {
    for (let day = 1; day <= 365; day++) {
      jest.setSystemTime(new Date(Date.UTC(2026, 0, day - COURSE_DUE_DATE_AT_RISK_DAYS, 23, 59)));
      await service.sendCourseDueDatesAtRiskEmails();

      expect(repository.findCoursesDueInWindowByLanguage).toHaveBeenLastCalledWith(
        expect.any(Array),
        {
          dueFrom: new Date(Date.UTC(2026, 0, day)),
          dueBefore: new Date(Date.UTC(2026, 0, day + 1)),
        },
      );
    }
  });

  it.each(["2026-03-08", "2026-03-29", "2026-10-25", "2026-11-01", "2028-02-29"])(
    "aligns overdue cutoffs and learner deadlines at UTC midnight for %s",
    async (today) => {
      jest.setSystemTime(new Date(today + "T23:59:59.999Z"));
      await service.sendOverdueCoursesEmails();
      await service.sendCourseDueDateReminders();

      const midnight = new Date(today + "T00:00:00.000Z");
      const dayMs = 24 * 60 * 60 * 1000;
      expect(repository.findCoursesDueInWindowByLanguage).toHaveBeenCalledWith(expect.any(Array), {
        dueFrom: null,
        dueBefore: midnight,
      });
      expect(repository.findCourseDueDateReminderRecipients).toHaveBeenCalledWith(
        COURSE_DUE_DATE_REMINDER_DAYS.map((daysBeforeDueDate) => ({
          daysBeforeDueDate,
          dueFrom: new Date(midnight.getTime() + daysBeforeDueDate * dayMs),
          dueBefore: new Date(midnight.getTime() + (daysBeforeDueDate + 1) * dayMs),
        })),
      );
    },
  );
});
