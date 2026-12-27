import { Logger } from "@nestjs/common";
import { Worker, type Job } from "bullmq";

import { AI_MENTOR_PRACTICE_JOB_NAME } from "./ai-practice.queue.service";
import { AiPracticeWorker } from "./ai-practice.worker";

import type { AiMentorPracticeJobData } from "./ai-practice.types";

jest.mock("bullmq", () => ({
  Worker: jest.fn().mockImplementation(() => ({ on: jest.fn(), close: jest.fn() })),
}));

describe("AiPracticeWorker", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("only closes a stalled session when BullMQ skips the processor", async () => {
    jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const failStalledGeneration = jest.fn();
    const runWithTenant = jest.fn(async (_tenantId, callback) => callback());
    const worker = new AiPracticeWorker(
      { getConnection: () => ({}) } as never,
      { failStalledGeneration } as never,
      { runWithTenant } as never,
    );
    const { on } = jest.mocked(Worker).mock.results[0].value;
    const [event, onFailure] = on.mock.calls[0];
    expect(event).toBe("failed");
    const data = { tenantId: "tenant", sessionId: "session" };
    onFailure({ data });
    expect(runWithTenant).not.toHaveBeenCalled();
    onFailure({ data, deferredFailure: "job stalled more than allowable limit" });

    expect(runWithTenant).toHaveBeenCalledWith(data.tenantId, expect.any(Function));
    expect(failStalledGeneration).toHaveBeenCalledWith(data.sessionId);
    await worker.onModuleDestroy();
  });

  it.each([
    { attemptsMade: 0, attempts: 3, stalledCounter: 0, finalAttempt: false },
    { attemptsMade: 1, attempts: 3, stalledCounter: 0, finalAttempt: false },
    { attemptsMade: 2, attempts: 3, stalledCounter: 0, finalAttempt: true },
    { attemptsMade: 0, attempts: 3, stalledCounter: 1, finalAttempt: false },
    { attemptsMade: 0, attempts: undefined, stalledCounter: 0, finalAttempt: true },
  ])(
    "passes the attempt budget and stalled state to the tenant-scoped processor ($attemptsMade/$attempts, stalls $stalledCounter)",
    async ({ attemptsMade, attempts, stalledCounter, finalAttempt }) => {
      const processGenerationJob = jest.fn();
      const runWithTenant = jest.fn((_tenantId, callback) => callback());
      const worker = new AiPracticeWorker(
        { getConnection: () => ({}) } as never,
        { processGenerationJob } as never,
        { runWithTenant } as never,
      );
      const processor = jest.mocked(Worker).mock.calls[0][1];
      if (typeof processor !== "function") throw new Error("Missing practice processor");
      const data = { sessionId: "session", tenantId: "tenant" };
      await processor({
        name: AI_MENTOR_PRACTICE_JOB_NAME,
        data,
        attemptsMade,
        stalledCounter,
        opts: { attempts },
      } as Job<AiMentorPracticeJobData>);

      expect(runWithTenant).toHaveBeenCalledWith(data.tenantId, expect.any(Function));
      expect(processGenerationJob).toHaveBeenCalledWith(data, {
        finalAttempt,
        recoverStalled: stalledCounter > 0,
      });
      await worker.onModuleDestroy();
    },
  );
});
