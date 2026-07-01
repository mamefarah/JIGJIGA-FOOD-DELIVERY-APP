import { UnitEconomicsService } from '../unit-economics.service';

const makePrisma = () => ({
  unitEconomics: {
    findMany: jest.fn(),
  },
});

const makeRow = (contributionMargin: number, calculatedAt = new Date()) => ({
  contributionMargin: contributionMargin.toString(),
  calculatedAt,
});

describe('UnitEconomicsService', () => {
  let service: UnitEconomicsService;
  let prisma: ReturnType<typeof makePrisma>;

  beforeEach(() => {
    jest.resetAllMocks();
    prisma = makePrisma();
    service = new UnitEconomicsService(prisma as any);
  });

  describe('getPilotSummary', () => {
    it('returns null pct when no records exist', async () => {
      prisma.unitEconomics.findMany.mockResolvedValue([]);
      const result = await service.getPilotSummary();
      expect(result).toMatchObject({ totalOrders: 0, positiveMarginPct: null });
    });

    it('calculates correct percentages and meets target when >=70% positive', async () => {
      prisma.unitEconomics.findMany.mockResolvedValue([
        makeRow(20),
        makeRow(15),
        makeRow(10),
        makeRow(5),
        makeRow(-5),
        makeRow(8),
        makeRow(12),
        makeRow(-2),
        makeRow(7),
        makeRow(3),
      ]); // 8 positive out of 10 = 80%
      const result = await service.getPilotSummary();
      expect(result.totalOrders).toBe(10);
      expect(result.positiveMarginCount).toBe(8);
      expect(result.negativeMarginCount).toBe(2);
      expect(result.positiveMarginPct).toBe('80.0');
      expect(result.meetsTarget).toBe(true);
    });

    it('reports meetsTarget=false when <70% positive', async () => {
      prisma.unitEconomics.findMany.mockResolvedValue([
        makeRow(10),
        makeRow(-5),
        makeRow(-8),
        makeRow(-3),
        makeRow(-1),
      ]); // 1 out of 5 = 20%
      const result = await service.getPilotSummary();
      expect(result.meetsTarget).toBe(false);
      expect(result.positiveMarginPct).toBe('20.0');
    });

    it('calculates correct avgContributionMargin', async () => {
      prisma.unitEconomics.findMany.mockResolvedValue([
        makeRow(30),
        makeRow(10),
      ]);
      const result = await service.getPilotSummary();
      expect(result.avgContributionMargin).toBe('20.00');
    });
  });

  describe('getRollingWeeklyAverage', () => {
    it('returns empty weeks and postPilotTargetMet=true for zero-order weeks', async () => {
      prisma.unitEconomics.findMany.mockResolvedValue([]);
      const result = await service.getRollingWeeklyAverage(3);
      const weeks = result.weeks as Array<{
        weekStart: string;
        avgMargin: number;
        orders: number;
        positive: boolean;
      }>;
      expect(weeks).toHaveLength(3);
      // weeks with 0 orders are skipped in allPositive check
      expect(result.postPilotTargetMet).toBe(true);
    });

    it('sets positive=true for weeks with avg > 0', async () => {
      // First call (week 0) has positive margin; weeks 1 and 2 are empty
      prisma.unitEconomics.findMany
        .mockResolvedValueOnce([makeRow(10), makeRow(5)])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);

      const result = await service.getRollingWeeklyAverage(3);
      const weeks = result.weeks as Array<{
        weekStart: string;
        avgMargin: number;
        orders: number;
        positive: boolean;
      }>;
      expect(weeks[0].positive).toBe(true);
      expect(weeks[0].orders).toBe(2);
      expect(result.postPilotTargetMet).toBe(true);
    });

    it('sets postPilotTargetMet=false when any non-empty week has negative avg', async () => {
      prisma.unitEconomics.findMany
        .mockResolvedValueOnce([makeRow(-5)])
        .mockResolvedValueOnce([makeRow(10)])
        .mockResolvedValueOnce([]);

      const result = await service.getRollingWeeklyAverage(3);
      const weeks = result.weeks as Array<{
        weekStart: string;
        avgMargin: number;
        orders: number;
        positive: boolean;
      }>;
      expect(weeks[0].positive).toBe(false);
      expect(result.postPilotTargetMet).toBe(false);
    });

    it('respects weeksBack parameter', async () => {
      prisma.unitEconomics.findMany.mockResolvedValue([]);
      const result = await service.getRollingWeeklyAverage(1);
      expect(result.weeks).toHaveLength(1);
    });
  });
});
