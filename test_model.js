import 'dotenv/config';
import { generateText, Output } from 'ai';
import { z } from 'zod';

const outputSchema = z.object({
  reasoning: z
    .string()
    .optional()
    .describe(
      'Room to reason before answering. Optional and discouraged if model is capable of internal reasoning.',
    ),
  answer: z
    .string()
    .describe('The expected console output. If unable to solve, input "OMIT".'),
});

function getModelName(modelOrString) {
  // Handle string models like "google/gemini-3-flash" (preferred - uses Vercel routing)
  if (typeof modelOrString === 'string') {
    const parts = modelOrString.split('/');
    return parts.length > 1 ? parts[1] : parts[0];
  }
  // Handle model instances with modelId property (fallback)
  return modelOrString?.modelId || modelOrString?.id || 'unknown-model';
}

async function testModel() {
  console.log('Testing model extraction and result parsing...\n');

  // Test 1: String model (current models.js way - uses Vercel routing)
  const stringModel = 'google/gemini-3-flash';
  console.log('=== STRING MODEL (current models.js) ===');
  console.log('String model:', stringModel);
  console.log('String model type:', typeof stringModel);
  const modelName = getModelName(stringModel);
  console.log('Extracted model name:', modelName);
  console.log('');

  // Test 2: Run generation with string model (matches runner.js)
  console.log('=== RUNNING GENERATION WITH STRING MODEL ===');
  const testPrompt = 'What is 2 + 2? Respond with just the number.';
  
  try {
    const result = await generateText({
      model: stringModel, // String format - uses Vercel API routing
      providerOptions: {
        google: {
          thinkingConfig: {
            includeThoughts: true,
            thinkingLevel: 'low',
          },
        },
      },
      output: Output.object({ schema: outputSchema }),
      prompt: testPrompt,
    });

    console.log('\n=== RESULT OBJECT ===');
    console.log('Full result keys:', Object.keys(result));
    console.log('finishReason:', result.finishReason);
    console.log('result.text:', result.text);
    console.log('result.object:', result.object);
    console.log('result._output:', result._output);
    console.log('result.steps:', result.steps?.length);
    if (result.steps && result.steps.length > 0) {
      const step = result.steps[0];
      console.log('result.steps[0].keys:', Object.keys(step));
      console.log('result.steps[0].object:', step.object);
      console.log('result.steps[0].finishReason:', step.finishReason);
      console.log('result.steps[0].text:', step.text);
      console.log('result.steps[0].usage:', step.usage);
    }
    
    // Check if structured output is in a different location
    console.log('\n=== CHECKING ALTERNATIVE LOCATIONS ===');
    console.log('result.output:', result.output);
    console.log('typeof result._output:', typeof result._output);
    console.log('\n=== STRUCTURED OUTPUT VALIDATION (matching runner.js) ===');
    
    // Match the exact logic from runner.js
    const usage = result.usage;
    const totalUsage = result.totalUsage || usage;
    const providerMetadata = result.providerMetadata;
    const finishReason = result.finishReason;

    // Get reasoning from model's reasoning output (not from output schema)
    const modelReasoning = result.reasoningText || result.reasoning?.map(r => r.text).join('\n') || '';

    const inputTokens = totalUsage?.inputTokens ?? usage?.inputTokens ?? 0;
    const outputTokens = totalUsage?.outputTokens ?? usage?.outputTokens ?? 0;
    const reasoningTokens =
      totalUsage?.outputTokenDetails?.reasoningTokens ??
      usage?.outputTokenDetails?.reasoningTokens ??
      0;

    // Get cost from provider metadata only (no manual calculation)
    const cost =
      providerMetadata?.google?.usageMetadata?.totalCost ??
      providerMetadata?.google?.usageMetadata?.cost ??
      providerMetadata?.google?.cost ??
      providerMetadata?.openai?.cost ??
      providerMetadata?.anthropic?.cost ??
      null;

    // Extract answer from structured output (matching runner.js logic)
    let answer = '';
    let outputReasoning = '';
    
    console.log('finishReason:', finishReason);
    console.log('result.object exists:', !!result.object);
    
    if (finishReason === 'stop') {
      if (result.object) {
        // Structured output was successfully parsed
        answer = result.object.answer ?? '';
        outputReasoning = result.object.reasoning ?? '';
        
        console.log('✓ Structured output parsed successfully');
        console.log('result.object keys:', Object.keys(result.object));
        console.log('result.object.answer:', answer);
        console.log('result.object.reasoning:', outputReasoning);
        
        // Debug: Log if answer is missing or empty
        if (answer === undefined || answer === null) {
          console.error('✗ ERROR: answer is undefined or null');
          throw new Error(
            `Structured output missing "answer" field. Object keys: ${Object.keys(result.object).join(', ')}, ` +
            `result.text length: ${result.text?.length ?? 0}, finishReason: ${finishReason}`
          );
        }
      } else {
        console.warn('⚠ finishReason is "stop" but result.object is missing');
        console.warn('⚠ This may happen with Vercel API routing - structured output may not be parsed automatically');
        // Try to parse from text as fallback
        const text = result.text || '';
        console.log('Attempting to parse text as JSON:', text);
        try {
          // Try to parse as JSON
          const parsed = JSON.parse(text);
          answer = parsed.answer ?? '';
          outputReasoning = parsed.reasoning ?? '';
          
          console.log('✓ Successfully parsed JSON from text');
          console.log('Parsed object:', parsed);
          console.log('Parsed type:', typeof parsed);
          
          // Check if parsed value is an object (not a primitive)
          if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
            const error = new Error(
              `Structured output not supported with Vercel API routing. ` +
              `Model returned "${text}" instead of JSON object. ` +
              `Vercel API routing does not enforce structured output schemas. ` +
              `To use structured output, use model instances instead of strings in models.js`
            );
            error.resultData = {
              finishReason,
              object: result.object,
              text: result.text,
              textLength: result.text?.length ?? 0,
            };
            throw error;
          }
          
          if (answer === undefined || answer === null) {
            throw new Error(
              `Parsed JSON missing "answer" field. Parsed keys: ${Object.keys(parsed).join(', ')}, ` +
              `text length: ${text.length}`
            );
          }
        } catch (parseError) {
          // Text is not JSON - this means structured output isn't working with Vercel routing
          console.error('✗ Text is not valid JSON:', text);
          console.error('Parse error:', parseError.message);
          
          // Check if text is just a number or simple value (JSON.parse can parse numbers)
          let parsedValue;
          try {
            parsedValue = JSON.parse(text);
          } catch {
            parsedValue = null;
          }
          
          if (parsedValue !== null && typeof parsedValue !== 'object') {
            const error = new Error(
              `Structured output not supported with Vercel API routing. ` +
              `Model returned plain text "${text}" instead of JSON object. ` +
              `finishReason: ${finishReason}. ` +
              `Note: Vercel API routing does not enforce structured output schemas. ` +
              `To use structured output, use model instances (e.g., google('gemini-3-flash')) instead of strings.`
            );
            error.resultData = {
              finishReason,
              object: result.object,
              text: result.text,
              textLength: result.text?.length ?? 0,
            };
            throw error;
          }
          
          const error = new Error(
            `Structured output parsing failed. finishReason: ${finishReason}, ` +
            `text: "${text}", text length: ${text.length}, parse error: ${parseError.message}`
          );
          error.resultData = {
            finishReason,
            object: result.object,
            text: result.text,
            textLength: result.text?.length ?? 0,
          };
          throw error;
        }
      }
    } else {
      throw new Error(`Generation did not complete successfully. finishReason: ${finishReason}`);
    }
    
    // Validate that we have an answer before proceeding
    if (answer.trim() === '') {
      const error = new Error(
        `Structured output "answer" field is empty. ` +
        `answer value: "${answer}", answer type: ${typeof answer}, ` +
        `result.object keys: ${result.object ? Object.keys(result.object).join(', ') : 'null'}`
      );
      error.resultData = {
        finishReason,
        object: result.object,
        text: result.text,
        textLength: result.text?.length ?? 0,
      };
      throw error;
    }
    
    console.log('\n=== EXTRACTED VALUES (matching runner.js) ===');
    console.log('✓ Answer:', answer);
    console.log('✓ Model reasoning:', modelReasoning || '(none)');
    console.log('✓ Output schema reasoning:', outputReasoning || '(none)');
    console.log('✓ Final reasoning (model || schema):', modelReasoning || outputReasoning || '(none)');
    console.log('\n=== TOKEN USAGE ===');
    console.log('Input tokens:', inputTokens);
    console.log('Output tokens:', outputTokens);
    console.log('Reasoning tokens:', reasoningTokens);
    console.log('\n=== COST ===');
    console.log('Cost:', cost ?? 'null (not available from provider)');
    console.log('\n=== SUCCESS ===');
    console.log('All validations passed! Result would be saved to results.json');

  } catch (error) {
    console.error('Error during generation:', error);
    console.error('Error stack:', error.stack);
  }
}

testModel().catch(console.error);
