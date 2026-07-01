import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma.service';

@Injectable()
export class UnitEconomicsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Pilot success metric: % of delivered orders with positive contribution margin.
   * PRD §11 target: >= 70%.
   */
  async getPilotSummary(): Promise<Record<string, unknown>> {
    const all = await this.prisma.unitEconomics.findMany();
    if (all.length === 0)
      return {
        totalOrders: 0,
        positiveMarginCount: 0,
        positiveMarginPct: null,
      };

    const positive = all.filter((r) => Number(r.contributionMargin) > 0).length;
    const pct = (positive / all.length) * 100;

    return {
      totalOrders: all.length,
      positiveMarginCount: positive,
      negativeMarginCount: all.length - positive,
      positiveMarginPct: pct.toFixed(1),
      meetsTarget: pct >= 70,
      avgContributionMargin: (
        all.reduce((sum, r) => sum + Number(r.contributionMargin), 0) /
        all.length
      ).toFixed(2),
    };
  }

  /**
   * Post-pilot rolling 3-week check: average contribution must remain positive.
   * PRD §11 post-pilot metric.
   */
  async getRollingWeeklyAverage(
    weeksBack = 3,
  ): Promise<Record<string, unknown>> {
    const results: Array<{
      weekStart: string;
      avgMargin: number;
      orders: number;
      positive: boolean;
    }> = [];

    for (let w = 0; w < weeksBack; w++) {
      const end = new Date();
      end.setDate(end.getDate() - w * 7);
      const start = new Date(end);
      start.setDate(start.getDate() - 7);

      const rows = await this.prisma.unitEconomics.findMany({
        where: { calculatedAt: { gte: start, lt: end } },
      });
      const avg = rows.length
        ? rows.reduce((s, r) => s + Number(r.contributionMargin), 0) /
          rows.length
        : 0;

      results.push({
        weekStart: start.toISOString().split('T')[0],
        avgMargin: parseFloat(avg.toFixed(2)),
        orders: rows.length,
        positive: avg > 0,
      });
    }

    const allPositive = results.every((r) => r.orders === 0 || r.positive);
    return { weeks: results, postPilotTargetMet: allPositive };
  }
}
