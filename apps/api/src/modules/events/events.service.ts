import { EventRepository } from './events.repository';
import { CreateEventDto, EventQueryDto, EventResponseDto } from './events.dto';
import { NotFoundError } from '../../errors/app-error';
import { aiIntelligenceService } from '../../services/ai-intelligence.service';
import { PrismaClient } from '@prisma/client';

export class EventService {
  private repository: EventRepository;
  private prisma?: PrismaClient;

  constructor(repository: EventRepository, prisma?: PrismaClient) {
    this.repository = repository;
    this.prisma = prisma;
  }

  private mapToResponseDto(event: any): EventResponseDto {
    return {
      id: event.id,
      userId: event.userId,
      source: event.source,
      sender: event.sender,
      title: event.title,
      body: event.body,
      category: event.category,
      priority: event.priority,
      status: event.status,
      payload: (event.payload as Record<string, any>) || null,
      metadata: (event.metadata as Record<string, any>) || null,
      decision: (event.decision as Record<string, any>) || null,
      aiClassification: (event.aiClassification as Record<string, any>) || null,
      embeddingVersion: event.embeddingVersion || null,
      clusterId: event.clusterId || null,
      cluster: (event.cluster as Record<string, any>) || null,
      timestamp: event.timestamp.toISOString(),
      createdAt: event.createdAt.toISOString(),
    };
  }

  async createEvent(userId: string, data: CreateEventDto): Promise<EventResponseDto> {
    const created = await this.repository.create(userId, data);
    if (this.prisma) {
      try {
        const enriched = await aiIntelligenceService.enrichAndClusterEvent(this.prisma, {
          id: created.id,
          userId,
          source: created.source,
          sender: created.sender,
          title: created.title,
          body: created.body,
          evidenceType: 'user_supplied',
          metadata: (created.metadata as Record<string, any>) || null,
        });
        return this.mapToResponseDto({
          ...created,
          aiClassification: enriched.classification,
          clusterId: enriched.clusterId,
        });
      } catch {
        // Never fail event ingestion if model is unavailable
      }
    }
    return this.mapToResponseDto(created);
  }

  async listEvents(
    userId: string,
    query: EventQueryDto
  ): Promise<{ items: EventResponseDto[]; total: number; page: number; limit: number }> {
    const { items, total } = await this.repository.findManyByUserId(userId, query);

    return {
      items: items.map((item) => this.mapToResponseDto(item)),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async getEventById(id: string, userId: string): Promise<EventResponseDto> {
    const event = await this.repository.findByIdAndUserId(id, userId);
    if (!event) {
      throw new NotFoundError(`Event with ID ${id} not found`);
    }
    return this.mapToResponseDto(event);
  }

  async deleteEvent(id: string, userId: string): Promise<void> {
    const result = await this.repository.deleteByIdAndUserId(id, userId);
    if (result.count === 0) {
      throw new NotFoundError(`Event with ID ${id} not found`);
    }
  }
}
