export type AiRole = 'system' | 'user' | 'assistant';

export interface AiMessage {
  role: AiRole;
  content: string;
}

export interface AiRequest {
  messages: AiMessage[];
  maxOutputTokens?: number;
  temperature?: number;
  /** Correlates log entries without putting personal content in a provider's analytics. */
  requestId?: string;
}

export interface AiUsage {
  inputTokens?: number;
  outputTokens?: number;
}

export interface AiResponse {
  text: string;
  providerId: string;
  modelId: string;
  usage?: AiUsage;
}

/**
 * Optional, replaceable AI port. Core learning flows are offline-first and must not
 * require this interface. Any concrete provider (DeepSeek, a local model, or none)
 * is wired only by an application adapter.
 */
export interface AiProvider {
  readonly id: string;
  complete(request: AiRequest): Promise<AiResponse>;
}
