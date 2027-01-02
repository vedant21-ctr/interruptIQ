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
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;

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
        const remainingMembers = await tx.event.findMany({
          where: { clusterId: target.clusterId, userId },
          select: { embedding: true },
        });
        if (remainingMembers.length === 0) {
          await tx.notificationCluster.deleteMany({
            where: { id: target.clusterId, userId },
          });
        } else {
          const validVecs = remainingMembers
            .map((m) => m.embedding)
            .filter((vec) => Array.isArray(vec) && vec.length > 0);
          let centroidUpdate: { centroid?: number[] } = {};
          if (validVecs.length > 0) {
            const dims = validVecs[0].length;
            const sum = new Array<number>(dims).fill(0);
            for (const vec of validVecs) {
              if (vec.length !== dims) continue;
              for (let i = 0; i < dims; i++) sum[i] += vec[i];
            }
            const norm = Math.sqrt(sum.reduce((acc, v) => acc + v * v, 0)) || 1;
            centroidUpdate = { centroid: sum.map((v) => v / norm) };
          }
          await tx.notificationCluster.updateMany({
            where: { id: target.clusterId, userId },
            data: {
              memberCount: remainingMembers.length,
              ...centroidUpdate,
            },
          });
        }
      }

      return deleted;
    });
  }
}
