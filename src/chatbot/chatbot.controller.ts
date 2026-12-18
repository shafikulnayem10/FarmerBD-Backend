import {
  Body,
  CanActivate,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { PaginationQueryDto } from '../common/dtos/pagination-query.dto.js';
import { Role } from '../common/enums/role.enum.js';
import { CHAT_LIMIT } from '../common/throttle/limits.js';
import { CHAT_LIMITS, ChatbotService } from './chatbot.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateConversationDto {
  @IsOptional()
  @IsString()
  @MaxLength(150)
  @Transform(trim)
  title?: string;
}

export class SendMessageDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(CHAT_LIMITS.maxMessageChars)
  @Transform(trim)
  content!: string;
}

/** CHAT_ENABLED=false turns the whole chatbot off (503). */
@Injectable()
export class ChatEnabledGuard implements CanActivate {
  constructor(private readonly chatbot: ChatbotService) {}

  canActivate() {
    if (!this.chatbot.isEnabled()) {
      throw new ServiceUnavailableException({ message: 'The chatbot is turned off', code: 'CHAT_DISABLED' });
    }
    return true;
  }
}

@Controller('chat/conversations')
@UseGuards(ChatEnabledGuard, JwtGuard)
export class ChatbotController {
  constructor(private readonly chatbot: ChatbotService) {}

  @Post()
  create(@CurrentUser('id') userId: string, @Body() dto: CreateConversationDto) {
    return this.chatbot.createConversation(userId, dto.title);
  }

  @Get()
  list(@CurrentUser('id') userId: string, @Query() q: PaginationQueryDto) {
    return this.chatbot.listConversations(userId, q.page, q.limit);
  }

  @Get(':id/messages')
  messages(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Query() q: PaginationQueryDto) {
    return this.chatbot.messages(userId, id, q.page, q.limit);
  }

  @Post(':id/messages')
  @Throttle(CHAT_LIMIT)
  send(
    @CurrentUser() user: { id: string; role: Role },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.chatbot.sendMessage(user, id, dto.content);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    await this.chatbot.deleteConversation(userId, id);
  }
}
