import { apiClient, type AgentChatRequest, type AgentChatResponse } from './api';

// Cliente del agente IA. OPS02: reservado; ningún módulo de la aplicación importa este archivo,
// por lo que el endpoint no entra al bundle de producción.
export const agentApi = {
  chat: (request: AgentChatRequest) => apiClient.post<AgentChatResponse>('/api/agent/chat', request),
};
