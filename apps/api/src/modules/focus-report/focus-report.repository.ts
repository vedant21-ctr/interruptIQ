import { PrismaClient } from '@prisma/client';

export class FocusReportRepository {
  private prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async getPrivacyPreferences(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { privacyPreferences: true, deletedAt: true },
    });
    if (!user || user.deletedAt) return { analysisPaused: true };
    return (user.privacyPreferences as Record<string, unknown> | null) ?? {};
  }

  async getCalendarBlocks(userId: string, startAt: Date, endAt: Date) {
    return this.prisma.calendarBlock.findMany({
      where: {
        userId,
        startAt: { lte: endAt },
        endAt: { gte: startAt },
      },
      orderBy: { startAt: 'asc' },
    });
  }

  async getFocusSessions(userId: string, startAt: Date, endAt: Date) {
    return this.prisma.focusSession.findMany({
      where: {
        userId,
        startedAt: { lte: endAt },
        plannedEndAt: { gte: startAt },
      },
      orderBy: { startedAt: 'asc' },
    });
  }

  async getEvents(userId: string, startAt: Date, endAt: Date) {
    return this.prisma.event.findMany({
      where: {
        userId,
        source: { in: ['Slack', 'GitHub', 'Gmail', 'Linear'] },
        timestamp: {
          gte: startAt,
          lte: endAt,
        },
      },
      orderBy: { timestamp: 'asc' },
    });
  }

  async getDeviceContextIntervals(userId: string, startAt: Date, endAt: Date) {
    return this.prisma.deviceContextInterval.findMany({
      where: {
        userId,
        startedAt: { lte: endAt },
        endedAt: { gte: startAt },
      },
      orderBy: { startedAt: 'asc' },
    });
  }

  async upsertReview(data: {
    userId: string;
    reportId: string;
    interruptionId: string;
    policyVersion?: string;
    verdict: string;
    comment?: string;
    reasonCode?: string;
    focusState?: string;
    outcome?: string;
    channelType?: string;
    mentionType?: string;
    hasUrgencySignal?: boolean;
    harmCategory?: string;
  }) {
    const policyVersion = data.policyVersion || 'shadow-v0.1';
    return this.prisma.focusReportReview.upsert({
      where: {
        userId_interruptionId_policyVersion: {
          userId: data.userId,
          interruptionId: data.interruptionId,
          policyVersion,
        },
      },
      create: {
        userId: data.userId,
        reportId: data.reportId,
        interruptionId: data.interruptionId,
        policyVersion,
        verdict: data.verdict,
        comment: data.comment || null,
        reasonCode: data.reasonCode || null,
        focusState: data.focusState || null,
        outcome: data.outcome || null,
        channelType: data.channelType || null,
        mentionType: data.mentionType || null,
        hasUrgencySignal: data.hasUrgencySignal ?? null,
        harmCategory: data.harmCategory || null,
      },
      update: {
        reportId: data.reportId,
        verdict: data.verdict,
        comment: data.comment || null,
        reasonCode: data.reasonCode || null,
        focusState: data.focusState || null,
        outcome: data.outcome || null,
        channelType: data.channelType || null,
        mentionType: data.mentionType || null,
        hasUrgencySignal: data.hasUrgencySignal ?? null,
        harmCategory: data.harmCategory || null,
        updatedAt: new Date(),
      },
    });
  }

  async findUserReviews(userId: string, policyVersion: string = 'shadow-v0.1') {
    return this.prisma.focusReportReview.findMany({
      where: {
        userId,
        policyVersion,
      },
    });
  }

  async findReviewsForPeriod(
    userId: string,
    startAt?: Date,
    endAt?: Date,
    policyVersion: string = 'shadow-v0.1'
  ) {
    const where: any = {
      userId,
      policyVersion,
    };

    if (startAt || endAt) {
      where.createdAt = {};
      if (startAt) where.createdAt.gte = startAt;
      if (endAt) where.createdAt.lte = endAt;
    }

    return this.prisma.focusReportReview.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });
  }

  async findReviewByUserAndInterruption(
    userId: string,
    interruptionId: string,
    policyVersion: string = 'shadow-v0.1'
  ) {
    return this.prisma.focusReportReview.findUnique({
      where: {
        userId_interruptionId_policyVersion: {
          userId,
          interruptionId,
          policyVersion,
        },
      },
    });
  }

  async findEventById(id: string) {
    return this.prisma.event.findUnique({
      where: { id },
    });
  }

  async getAttentionPreferences(userId: string): Promise<unknown> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { attentionPreferences: true },
    });
    return user?.attentionPreferences ?? null;
  }

  async updateAttentionPreferences(userId: string, prefs: unknown): Promise<unknown> {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { attentionPreferences: prefs as any },
      select: { attentionPreferences: true },
    });
    return updated.attentionPreferences;
  }
}
