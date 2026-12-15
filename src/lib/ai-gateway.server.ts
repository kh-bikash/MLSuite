import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

export function createAiGatewayProvider(apiKey: string) {
  return createOpenAICompatible({
    name: "openai",
    baseURL: "https://integrate.api.nvidia.com/v1",
    supportsStructuredOutputs: true,
    headers: { Authorization: `Bearer ${apiKey}` },
    fetch: async (url, options) => {
      if (options && typeof options.body === "string") {
        try {
          const body = JSON.parse(options.body);
          body.chat_template_kwargs = { thinking: false };
          options.body = JSON.stringify(body);
        } catch {
          // Preserve requests that do not contain JSON.
        }
      }
      // The SDK handles provider errors. Never log prompts, responses, or credentials.
      return fetch(url, options);
    },
  });
}
