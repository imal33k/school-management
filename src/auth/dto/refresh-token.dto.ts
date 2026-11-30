import { IsNotEmpty, IsString, ValidateIf } from 'class-validator';
import { Transform } from 'class-transformer';

export class RefreshTokenDto {
  @IsString()
  @IsNotEmpty()
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(({ obj }) => obj.refreshToken ?? obj.refresh_token)
  refreshToken!: string;
}
