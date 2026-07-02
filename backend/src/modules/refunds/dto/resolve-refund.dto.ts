import { IsIn, IsString, MinLength } from 'class-validator';

export class ResolveRefundDto {
  @IsIn(['REFUNDED', 'REFUND_FAILED'])
  outcome!: 'REFUNDED' | 'REFUND_FAILED';

  /** What was verified in the provider dashboard — required for the audit trail. */
  @IsString()
  @MinLength(5)
  note!: string;
}
