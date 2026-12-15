import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const RequestSchema = z.object({
  apiKey: z.string().min(10).max(500),
  model: z
    .string()
    .min(3)
    .max(160)
    .regex(/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.:/-]+$/),
  prompt: z.string().min(1).max(20_000),
  system: z.string().max(5_000).optional(),
});

export const runOpenRouterModel = createServerFn({ method: "POST" })
  .validator((data: unknown) => RequestSchema.parse(data))
  .handler(async ({ data }) => {
    const started = Date.now();
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${data.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: data.model,
        messages: [
          ...(data.system ? [{ role: "system", content: data.system }] : []),
          { role: "user", content: data.prompt },
        ],
        temperature: 0,
        max_tokens: 1024,
      }),
      signal: AbortSignal.timeout(60_000),
      cache: "no-store",
    });
    if (!response.ok) {
      // Do not return the provider body; some upstream errors may echo request details.
      throw new Error(
        `Model request failed (${response.status}). Check your key, model ID, and provider balance.`,
      );
    }
    const body = (await response.json()) as {
      model?: string;
      choices?: { message?: { content?: string | { type: string; text?: string }[] } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const content = body.choices?.[0]?.message?.content;
    const text =
      typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content
              .filter((part) => part.type === "text")
              .map((part) => part.text ?? "")
              .join("\n")
          : "";
    if (!text.trim()) throw new Error("The provider returned no text response.");
    return {
      model: body.model ?? data.model,
      response: text,
      durationMs: Date.now() - started,
      inputTokens: body.usage?.prompt_tokens ?? null,
      outputTokens: body.usage?.completion_tokens ?? null,
    };
  });

export const getOpenRouterRates = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z.object({ models: z.array(z.string().min(3).max(160)).min(1).max(20) }).parse(data),
  )
  .handler(async ({ data }) => {
    const response = await fetch("https://openrouter.ai/api/v1/models", {
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Could not fetch current model rates.");
    const body = (await response.json()) as {
      data?: { id: string; pricing?: { prompt?: string; completion?: string } }[];
    };
    const rates = data.models.map((name) => {
      const model = body.data?.find((item) => item.id === name);
      const prompt = Number(model?.pricing?.prompt);
      const completion = Number(model?.pricing?.completion);
      if (!model || !Number.isFinite(prompt) || !Number.isFinite(completion))
        throw new Error(`No current text token rate found for ${name}.`);
      return {
        name,
        input_per_million: prompt * 1_000_000,
        output_per_million: completion * 1_000_000,
      };
    });
    return { rates, fetchedAt: new Date().toISOString() };
  });
