import { IsString, IsOptional, MaxLength, MinLength, IsArray, IsUUID, ArrayMaxSize, ArrayMinSize } from 'class-validator';

export class CreateChatTeamDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(99)
  @IsUUID('4', { each: true })
  memberIds: string[];
}

export class UpdateChatTeamDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}

export class ChatTeamMembersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(99)
  @IsUUID('4', { each: true })
  userIds: string[];
}

export class ChatTeamOwnerDto {
  @IsUUID('4')
  userId: string;
}

export class ChatOpenDirectDto {
  @IsUUID('4')
  userId: string;
}

export class ForwardChatMessageDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID('4', { each: true })
  conversationIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID('4', { each: true })
  userIds?: string[];
}
