import { IsNumber, IsOptional, IsString } from 'class-validator';

export class CreateMenuItemDto {
  @IsString() name: string;
  @IsOptional() @IsString() description?: string;
  @IsNumber() price: number;
  @IsOptional() @IsString() imageUrl?: string;
}
