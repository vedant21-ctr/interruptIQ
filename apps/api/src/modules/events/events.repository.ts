import { PrismaClient } from '@prisma/client';
import { CreateEventDto, EventQueryDto } from './events.dto';

export class EventRepository {
  private prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async create(userId: string, data: CreateEventDto) {
    const { payload, metadata, ...rest } = data;
    return this.prisma.event.create({
      data: {
        userId,
        ...rest,
        payload: payload || undefined,
        metadata: metadata || undefined,
      },
    });
  }

  async findManyByUserId(userId: string, query: EventQueryDto) {
    const {
      page,
      limit,
      source,
      category,
      priority,
      decision,
      repository,
      reason,
      startAt,
      endAt,
      title,
      sender,
      search,
    } = query;
    const skip = (page - 1) * limit;
    const take = limit;

    const where: any = { userId };

    // Filtering
    if (source) {
      where.source = source;
    }
    if (category) {
      where.category = category;
    }
    if (priority) {
      where.priority = priority;
    }
    if (decision) {
      where.decision = { is: { decision } };
    }
    if (repository) {
      where.sender = { equals: repository, mode: 'insensitive' };
    }
    if (reason) {
      where.metadata = { path: ['github', 'reason'], equals: reason };
    }
    if (startAt || endAt) {
      where.timestamp = {};
      if (startAt) where.timestamp.gte = new Date(startAt);
      if (endAt) where.timestamp.lte = new Date(endAt);
    }

    // Searching over authorized metadata (title, sender, body summary)
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { sender: { contains: search, mode: 'insensitive' } },
        { body: { contains: search, mode: 'insensitive' } },
      ];
    } else {
      if (title) {
        where.title = { contains: title, mode: 'insensitive' };
      }
      if (sender) {
        where.sender = { contains: sender, mode: 'insensitive' };
      }
    }

    const items = await this.prisma.event.findMany({
      where,
      include: {
        decision: true,
        cluster: {
          select: {
            id: true,
            title: true,
            category: true,
            memberCount: true,
          },
        },
      },
      orderBy: { timestamp: 'desc' },
      skip,
      take,
    });

    const total = await this.prisma.event.count({ where });

    return { items, total };
  }

  async findByIdAndUserId(id: string, userId: string) {
    return this.prisma.event.findFirst({
      where: { id, userId },
    });
  }

  async deleteByIdAndUserId(id: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const target = await tx.event.findFirst({
        where: { id, userId },
        select: { id: true, clusterId: true },
      });
      if (!target) {
        return { count: 0 };
      }

      const deleted = await tx.event.deleteMany({
        where: { id, userId },
      });

      if (target.clusterId) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
        const remainingCount = await tx.event.count({
          where: { clusterId: target.clusterId, userId },
        });
        if (remainingCount === 0) {
          await tx.notificationCluster.deleteMany({
            where: { id: target.clusterId, userId },
          });
        } else {
          await tx.notificationCluster.updateMany({
            where: { id: target.clusterId, userId },
            data: { memberCount: remainingCount },
          });
        }
      }

      return deleted;
    });
  }
}
