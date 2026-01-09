import 'dotenv/config';
import { generateText, Output } from 'ai';
import { z } from 'zod';

/**
 * AI Benchmark Runner Logic (Matching benchmarks/runner.js)
 * 1. Use model strings (Vercel AI Gateway).
 * 2. Use Output.object() for structured schema.
 * 3. Extract parsed data from result.output (NOT result.object).
 */

const outputSchema = z.object({
  reasoning: z.string().optional()
    .describe("Room to reason before answering."),
  answer: z.any() // Using any to handle models returning numbers instead of strings
});

async function testRunnerLogic() {
  const modelString = "google/gemini-3-flash"; 

  try {
    const result = await generateText({
      model: modelString,
      output: Output.object({ schema: outputSchema }),
      prompt: "What is 2+2? Respond with reasoning and answer in JSON format.",
    });

    // In AI SDK v6, generateText + Output.object stores result in result.output
    const { output, usage, providerMetadata, reasoningText } = result;

    const answer = String(output?.answer ?? "");
    const reasoning = reasoningText || output?.reasoning || "";

    console.log('--- TEST RESULTS ---');
    console.log('Answer:', answer);
    console.log('Reasoning:', reasoning);
    console.log('Tokens:', {
      input: usage?.inputTokens,
      output: usage?.outputTokens,
      reasoning: usage?.outputTokenDetails?.reasoningTokens
    });

    // Cost logic (matching benchmarks/runner.js)
    const inputRate = 0.10 / 1_000_000;
    const outputRate = 0.40 / 1_000_000;
    let cost = providerMetadata?.google?.usageMetadata?.totalCost ?? null;
    if (cost === null) {
      cost = (usage?.inputTokens ?? 0) * inputRate + (usage?.outputTokens ?? 0) * outputRate;
    }
    console.log('Cost:', cost);

  } catch (error) {
    console.error(error);
  }
}

testRunnerLogic();
