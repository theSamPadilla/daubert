import { IsString, IsOptional, IsBoolean, IsObject, IsISO8601 } from 'class-validator';

export class UpdateTraceDto {
  @IsOptional()
  @IsISO8601({ strict: true })
  expectedUpdatedAt?: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @IsBoolean()
  visible?: boolean;

  @IsOptional()
  @IsBoolean()
  collapsed?: boolean;

  @IsOptional()
  @IsObject()
  data?: Record<string, unknown>;
}
