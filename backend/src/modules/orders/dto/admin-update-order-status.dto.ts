import { IsEnum } from 'class-validator';

export type AdminOrderStatus =
  | 'RESTAURANT_NOTIFIED'
  | 'RESTAURANT_PREPARING'
  | 'READY_FOR_PICKUP'
  | 'REJECTED_BY_RESTAURANT'
  | 'REFUND_REQUIRED';

export class AdminUpdateOrderStatusDto {
  @IsEnum([
    'RESTAURANT_NOTIFIED',
    'RESTAURANT_PREPARING',
    'READY_FOR_PICKUP',
    'REJECTED_BY_RESTAURANT',
    'REFUND_REQUIRED',
  ])
  status!: AdminOrderStatus;
}
