import {
  AI_MENTOR_CONFIGURATION_GENERATION_MODE,
  AI_MENTOR_TYPE,
  AI_MENTOR_PRACTICE_ERROR_CODES,
  AI_MENTOR_PRACTICE_STATUSES,
  MESSAGE_ROLE,
  SUPPORTED_LANGUAGES,
} from "@repo/shared";
import { UnrecoverableError } from "bullmq";

import { AI_JUDGE_GENERATION_MODE } from "src/ai/judge-configuration-generation/ai-judge-configuration-generation.types";
import { AI_MENTOR_CONFIGURATION_GENERATION_PURPOSE } from "src/ai/mentor-configuration-generation/ai-mentor-configuration-generation.constants";

import { AiPracticeService } from "./ai-practice.service";
import { AiService } from "./ai.service";

import type { AiMentorPracticeStatus } from "@repo/shared";
import type { GeneratedAiJudgeConfiguration } from "src/ai/judge-configuration-generation/schemas/ai-judge-configuration-generation.schema";
import type { AiJudgeConfigurationGeneratorService } from "src/ai/judge-configuration-generation/services/ai-judge-configuration-generator.service";
import type { AiMentorConfigurationGeneratorService } from "src/ai/mentor-configuration-generation/services/ai-mentor-configuration-generator.service";

describe("AiPracticeService", () => {
  it("does not change the completed attempt when replacement setup fails", async () => {
    const session = {
      id: "session",
      userId: "owner",
      status: AI_MENTOR_PRACTICE_STATUSES.READY,
      threadStatus: "completed",
      threadId: "old",
    };
    const repository = {
      findPracticeSessionById: jest.fn().mockResolvedValue(session),
      lockPracticeSession: jest.fn(),
    };
    const service = new AiPracticeService(
      repository as never,
      {} as never,
      {} as never,
      {} as never,
      {
        preparePracticeReplay: jest.fn().mockRejectedValue(new Error("provider unavailable")),
      } as never,
      {} as never,
      {} as never,
    );
    await expect(service.replay("session", { userId: "owner" } as never)).rejects.toThrow(
      "provider unavailable",
    );
    expect(repository.lockPracticeSession).not.toHaveBeenCalled();
  });

  function setupGeneration() {
    const sessionId = "00000000-0000-0000-0000-000000000001";
    const scenario = "Practice negotiating a delivery deadline with a customer.";
    const configuration: GeneratedAiJudgeConfiguration = {
      taskGoal: "Reach a clear agreement.",
      passingThresholdPercent: 70,
      criteria: [],
      blockingErrors: [],
    };
    const mentorConfiguration = {
      type: AI_MENTOR_TYPE.ROLEPLAY,
      scenario: "A customer calls about an important delivery that may be late.",
      aiRole: "Customer concerned about a delayed delivery",
      learnerRole: "Account manager",
      characterGoal: "Get a credible recovery plan and protect the customer's deadline.",
      difficulty: "realistic",
      factsAndConstraints: null,
      openingInstruction: "Ask the account manager to explain the delay.",
      additionalInstructions: null,
    } as const;
    const session = {
      id: sessionId,
      userId: "00000000-0000-0000-0000-000000000002",
      tenantId: "00000000-0000-0000-0000-000000000003",
      language: SUPPORTED_LANGUAGES.EN,
      scenario,
      title: null as string | null,
      status: AI_MENTOR_PRACTICE_STATUSES.QUEUED as AiMentorPracticeStatus,
      errorCode: null,
      updatedAt: "initial",
    };
    const job = { tenantId: session.tenantId, sessionId };
    const repository = {
      claimPracticeSessionForGeneration: jest.fn(async (_id: string, recoverStalled: boolean) => {
        if (
          session.status !== AI_MENTOR_PRACTICE_STATUSES.QUEUED &&
          !(recoverStalled && session.status === AI_MENTOR_PRACTICE_STATUSES.PROCESSING)
        )
          return;
        session.status = AI_MENTOR_PRACTICE_STATUSES.PROCESSING;
        session.updatedAt = "claimed";
        return { ...session };
      }),
      saveGeneratedPractice: jest.fn(async (_id: string, _claim: string, title: string) => {
        session.title = title;
        session.updatedAt = "saved";
        return { ...session };
      }),
      updatePracticeGeneration: jest.fn(async (_id: string, claim: string, patch: object) => {
        if (
          claim === session.updatedAt &&
          session.status === AI_MENTOR_PRACTICE_STATUSES.PROCESSING
        )
          Object.assign(session, patch);
      }),
    };
    const judgeGenerator = {
      generate: jest.fn().mockResolvedValue(configuration),
    };
    const mentorGenerator = {
      generate: jest.fn().mockResolvedValue(mentorConfiguration),
    };
    const aiService = {
      getPracticeThreadWithSetup: jest.fn().mockResolvedValue(undefined),
    };
    const service = new AiPracticeService(
      repository as never,
      {} as never,
      mentorGenerator as unknown as AiMentorConfigurationGeneratorService,
      judgeGenerator as unknown as AiJudgeConfigurationGeneratorService,
      aiService as never,
      {} as never,
      {} as never,
    );

    return {
      service,
      repository,
      sessionId,
      scenario,
      session,
      job,
      mentorGenerator,
      judgeGenerator,
      mentorConfiguration,
      aiService,
    };
  }

  it("generates the practice Judge configuration once without semantic validation", async () => {
    const {
      service,
      repository,
      sessionId,
      scenario,
      session,
      job,
      mentorGenerator,
      judgeGenerator,
      mentorConfiguration,
      aiService,
    } = setupGeneration();

    await service.processGenerationJob(job);

    expect(session.status).toBe(AI_MENTOR_PRACTICE_STATUSES.READY);
    expect(mentorGenerator.generate).toHaveBeenCalledWith({
      configurationType: AI_MENTOR_TYPE.ROLEPLAY,
      language: SUPPORTED_LANGUAGES.EN,
      lessonContext: {
        title: scenario,
        taskDescription: scenario,
      },
      mode: AI_MENTOR_CONFIGURATION_GENERATION_MODE.CREATE,
      brief: scenario,
      generationPurpose: AI_MENTOR_CONFIGURATION_GENERATION_PURPOSE.STANDALONE_PRACTICE,
    });
    expect(judgeGenerator.generate).toHaveBeenCalledTimes(1);
    expect(judgeGenerator.generate).toHaveBeenCalledWith({
      language: SUPPORTED_LANGUAGES.EN,
      lessonContext: {
        title: scenario,
        taskDescription: scenario,
        aiMentorConfiguration: mentorConfiguration,
      },
      mode: AI_JUDGE_GENERATION_MODE.CREATE,
      brief: scenario,
    });
    expect(repository.saveGeneratedPractice).toHaveBeenCalledWith(
      sessionId,
      "claimed",
      scenario,
      mentorConfiguration.aiRole,
      expect.objectContaining({
        configuration: expect.objectContaining({
          practiceSessionId: sessionId,
          type: AI_MENTOR_TYPE.ROLEPLAY,
        }),
        roleplayConfiguration: expect.objectContaining({
          scenario: expect.objectContaining({ queryChunks: expect.any(Array) }),
          aiRole: expect.objectContaining({ queryChunks: expect.any(Array) }),
        }),
      }),
      expect.objectContaining({
        configuration: expect.objectContaining({ practiceSessionId: sessionId }),
      }),
    );
    expect(aiService.getPracticeThreadWithSetup).toHaveBeenCalledTimes(1);
    expect(aiService.getPracticeThreadWithSetup).toHaveBeenCalledWith({
      practiceSessionId: sessionId,
      claim: "saved",
      userId: "00000000-0000-0000-0000-000000000002",
      userLanguage: SUPPORTED_LANGUAGES.EN,
    });
  });

  const retryable = { finalAttempt: false, recoverStalled: false };

  it.each([429, 503])(
    "requeues a %i response and produces exactly one ready practice",
    async (statusCode) => {
      const { service, session, job, mentorGenerator, aiService, repository } = setupGeneration();
      const failure = Object.assign(new Error("provider unavailable"), { statusCode });
      mentorGenerator.generate.mockRejectedValueOnce(failure);

      await expect(service.processGenerationJob(job, retryable)).rejects.toBe(failure);
      expect(session).toMatchObject({
        status: AI_MENTOR_PRACTICE_STATUSES.QUEUED,
        errorCode: null,
      });
      await service.processGenerationJob(job, retryable);
      await service.processGenerationJob(job);

      expect(session).toMatchObject({ status: AI_MENTOR_PRACTICE_STATUSES.READY, errorCode: null });
      expect(mentorGenerator.generate).toHaveBeenCalledTimes(2);
      expect(repository.saveGeneratedPractice).toHaveBeenCalledTimes(1);
      expect(aiService.getPracticeThreadWithSetup).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps the session retryable until the last transient failure", async () => {
    const { service, session, job, mentorGenerator } = setupGeneration();
    mentorGenerator.generate.mockRejectedValue(new Error("timeout"));
    for (const finalAttempt of [false, false, true]) {
      await expect(
        service.processGenerationJob(job, { ...retryable, finalAttempt }),
      ).rejects.toThrow("timeout");
      expect(session.status).toBe(
        finalAttempt ? AI_MENTOR_PRACTICE_STATUSES.FAILED : AI_MENTOR_PRACTICE_STATUSES.QUEUED,
      );
    }
    expect(mentorGenerator.generate).toHaveBeenCalledTimes(3);
    expect(session.errorCode).toBe(AI_MENTOR_PRACTICE_ERROR_CODES.GENERATION_FAILED);
  });

  it("fails permanent provider configuration errors without a BullMQ retry", async () => {
    const { service, session, job, mentorGenerator } = setupGeneration();
    mentorGenerator.generate.mockRejectedValueOnce(
      new Error("generation failed", {
        cause: Object.assign(new Error("invalid key"), { statusCode: 401 }),
      }),
    );

    await expect(service.processGenerationJob(job, retryable)).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
    expect(session.status).toBe(AI_MENTOR_PRACTICE_STATUSES.FAILED);
    expect(session.errorCode).toBe(AI_MENTOR_PRACTICE_ERROR_CODES.GENERATION_FAILED);
  });

  it("resumes a failed welcome without regenerating the saved configurations", async () => {
    const { service, session, job, mentorGenerator, judgeGenerator, aiService } = setupGeneration();
    aiService.getPracticeThreadWithSetup.mockRejectedValueOnce(new Error("welcome failed"));
    await expect(service.processGenerationJob(job, retryable)).rejects.toThrow("welcome failed");
    expect(session.status).toBe(AI_MENTOR_PRACTICE_STATUSES.QUEUED);
    await service.processGenerationJob(job, retryable);

    expect(session.status).toBe(AI_MENTOR_PRACTICE_STATUSES.READY);
    expect(mentorGenerator.generate).toHaveBeenCalledTimes(1);
    expect(judgeGenerator.generate).toHaveBeenCalledTimes(1);
    expect(aiService.getPracticeThreadWithSetup).toHaveBeenCalledTimes(2);
  });

  it("only lets a stalled redelivery reclaim a processing session", async () => {
    const { service, session, job, mentorGenerator } = setupGeneration();
    session.status = AI_MENTOR_PRACTICE_STATUSES.PROCESSING;
    await service.processGenerationJob(job, retryable);
    expect(mentorGenerator.generate).not.toHaveBeenCalled();
    await service.processGenerationJob(job, { ...retryable, recoverStalled: true });
    expect(session.status).toBe(AI_MENTOR_PRACTICE_STATUSES.READY);
    expect(mentorGenerator.generate).toHaveBeenCalledTimes(1);
  });

  it("completes an interrupted thread without a second system message or welcome", async () => {
    const repository = {
      findThread: jest.fn().mockResolvedValue({ id: "thread", userId: "user" }),
      createThread: jest.fn(),
      findFirstMessageByRoleAndThread: jest
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce({ content: "existing prompt" })
        .mockResolvedValueOnce({ content: "existing welcome" }),
      lockPracticeSession: jest
        .fn()
        .mockResolvedValue({ status: AI_MENTOR_PRACTICE_STATUSES.PROCESSING, updatedAt: "saved" }),
      insertMessage: jest.fn(),
    };
    const generateMentorChat = jest.fn().mockResolvedValue("Welcome");
    const service = new AiService(
      {} as never,
      { countTokens: () => 1 } as never,
      repository as never,
      {} as never,
      {} as never,
      { loadPrompt: jest.fn().mockResolvedValue("greet") } as never,
      {} as never,
      {} as never,
      { generateMentorChat } as never,
      {} as never,
      {} as never,
      {} as never,
      {
        transaction: (callback: (transaction: unknown) => Promise<void>) => callback("transaction"),
      } as never,
      {} as never,
      {} as never,
    );
    const data = {
      practiceSessionId: "session",
      claim: "saved",
      userId: "user",
      userLanguage: SUPPORTED_LANGUAGES.EN,
    } as const;

    await service.getPracticeThreadWithSetup(data);
    await service.getPracticeThreadWithSetup(data);

    expect(repository.createThread).not.toHaveBeenCalled();
    expect(generateMentorChat).toHaveBeenCalledTimes(1);
    expect(repository.insertMessage).toHaveBeenCalledTimes(1);
    expect(repository.insertMessage).toHaveBeenCalledWith(
      expect.objectContaining({ role: MESSAGE_ROLE.MENTOR, content: "Welcome" }),
      "transaction",
    );
  });

  it("replays a completed practice with its persisted structured configuration", async () => {
    const sessionId = "00000000-0000-0000-0000-000000000001";
    const userId = "00000000-0000-0000-0000-000000000002";
    const session = {
      id: sessionId,
      userId,
      practiceDate: "2026-08-06",
      language: SUPPORTED_LANGUAGES.EN,
      title: "Delivery deadline negotiation",
      scenario: "Practice negotiating a delivery deadline with a customer.",
      status: AI_MENTOR_PRACTICE_STATUSES.READY,
      errorCode: null,
      threadId: "00000000-0000-0000-0000-000000000004",
      threadStatus: "completed",
      taskGoal: "Reach a clear agreement.",
      evaluation: null,
    };
    const repository = {
      findPracticeSessionById: jest
        .fn()
        .mockResolvedValueOnce(session)
        .mockResolvedValueOnce({
          ...session,
          threadId: "00000000-0000-0000-0000-000000000005",
          threadStatus: "active",
        }),
      lockPracticeSession: jest.fn().mockResolvedValue(session),
      archiveCompletedPracticeThread: jest.fn().mockResolvedValue({ id: session.threadId }),
      createThread: jest.fn().mockResolvedValue({ id: "new-thread" }),
      insertMessage: jest.fn(),
    };
    const aiService = {
      preparePracticeReplay: jest
        .fn()
        .mockResolvedValue([{ role: "mentor", content: "Welcome", tokenCount: 1 }]),
    };
    const service = new AiPracticeService(
      repository as never,
      {} as never,
      {} as never,
      {} as never,
      aiService as never,
      {} as never,
      {
        transaction: (callback: (transaction: unknown) => Promise<unknown>) =>
          callback("transaction"),
      } as never,
    );

    const replayed = await service.replay(sessionId, {
      userId,
      tenantId: "00000000-0000-0000-0000-000000000003",
    } as never);

    expect(aiService.preparePracticeReplay).toHaveBeenCalledWith(session.threadId, userId);
    expect(repository.archiveCompletedPracticeThread).toHaveBeenCalledWith(
      sessionId,
      session.threadId,
      "transaction",
    );
    expect(repository.insertMessage).toHaveBeenCalledWith(
      { role: "mentor", content: "Welcome", tokenCount: 1, threadId: "new-thread" },
      "transaction",
    );
    expect(replayed.threadStatus).toBe("active");
    expect(replayed.evaluation).toBeNull();
  });
});
