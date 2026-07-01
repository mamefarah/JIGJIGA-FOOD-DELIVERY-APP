import { IsString, MaxLength } from 'class-validator';

export class UpdateFcmTokenDto {
  @IsString()
  @MaxLength(512)
  fcmToken: string;
}
