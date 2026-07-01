import { Injectable } from '@nestjs/common';
import { AuditAction, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma.service';

export interface AuditEntry {
  action: AuditAction;
  actorId?: string;
  orderId?: string;
  resourceId?: string;
  resourceType?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

type TxClient = Prisma.TransactionClient;

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry, tx?: TxClient): Promise<void> {
    const client = tx ?? this.prisma;
    await client.auditLog.create({
      data: {
        action: entry.action,
        actorId: entry.actorId ?? null,
        orderId: entry.orderId ?? null,
        resourceId: entry.resourceId ?? null,
        resourceType: entry.resourceType ?? null,
        before:
          entry.before !== undefined
            ? (entry.before as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        after:
          entry.after !== undefined
            ? (entry.after as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        metadata:
          entry.metadata !== undefined
            ? (entry.metadata as Prisma.InputJsonValue)
            : Prisma.JsonNull,
      },
    });
  }
}
