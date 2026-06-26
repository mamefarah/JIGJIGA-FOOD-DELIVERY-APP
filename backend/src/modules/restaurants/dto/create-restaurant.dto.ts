import { IsNumber, IsOptional, IsString } from 'class-validator';

export class CreateRestaurantDto {
  @IsString() name: string;
  @IsString() phone: string;
  @IsOptional() @IsString() whatsappPhone?: string;
  @IsString() address: string;
  @IsNumber() lat: number;
  @IsNumber() lng: number;
}
