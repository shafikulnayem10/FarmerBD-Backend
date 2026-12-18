import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { ChatRole } from '../../common/enums/chat-role.enum.js';
import { ChatConversation } from './chat-conversation.entity.js';

@Entity('chat_messages')
@Index('IDX_chat_messages_conversation_created', ['conversationId', 'createdAt'])
export class ChatMessage {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'conversation_id', type: 'uuid' })
  conversationId!: string;

  @ManyToOne(() => ChatConversation, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'conversation_id' })
  conversation!: Relation<ChatConversation>;

  @Column({ type: 'enum', enum: ChatRole })
  role!: ChatRole;

  @Column({ type: 'text' })
  content!: string;

  @Column({ name: 'tool_name', type: 'varchar', length: 60, nullable: true })
  toolName!: string | null;

  @Column({ name: 'tool_args', type: 'jsonb', nullable: true })
  toolArgs!: Record<string, unknown> | null;

  /** Tool call metadata: row count, success, duration. */
  @Column({ name: 'tool_meta', type: 'jsonb', nullable: true })
  toolMeta!: Record<string, unknown> | null;

  @Column({ name: 'prompt_tokens', type: 'int', nullable: true })
  promptTokens!: number | null;

  @Column({ name: 'completion_tokens', type: 'int', nullable: true })
  completionTokens!: number | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  provider!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
