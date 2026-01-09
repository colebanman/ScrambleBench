import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import pLimit from 'p-limit';
import { z } from 'zod';
import { generateText, Output, gateway } from 'ai';
import models from './models.js';
import { config } from './config.js';
import JavascriptObfuscator from '../JavascriptObfuscator/index.js';

const OUTPUT_FILE = path.join(config.OUTPUT_DIRECTORY, 'results.json');
const ERROR_LOG_FILE = path.join(config.OUTPUT_DIRECTORY, 'errors.log');
const TIMEOUT_MS = config.TIMEOUT_SECONDS * 1000;
const SAVE_DEBOUNCE_MS = 5000; // Save at most every 5 seconds

const outputSchema = z.object({
  answer: z
    .string()
    .describe('The expected console output. If unable to solve, input "OMIT".'),
});

function readBenchmarks() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const content = fs.readFileSync(path.join(__dirname, 'benchmarks.json'), 'utf8');
  return JSON.parse(content);
}

async function ensureOutputDir() {
  await fs.promises.mkdir(config.OUTPUT_DIRECTORY, { recursive: true });
}

function loadCache() {
  if (!fs.existsSync(OUTPUT_FILE)) {
    return { lastUpdated: null, benchmarks: {} };
  }
  try {
    return JSON.parse(fs.readFileSync(OUTPUT_FILE, 'utf8'));
  } catch {
    return { lastUpdated: null, benchmarks: {} };
  }
}

function saveCache(cache) {
  cache.lastUpdated = new Date().toISOString();
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(cache, null, 2), 'utf8');
}

// Debounced cache save state
let savePending = false;
let saveTimer = null;
let currentCache = null;

function scheduleSave(cache) {
  currentCache = cache;
  savePending = true;
  if (!saveTimer) {
    saveTimer = setTimeout(() => {
      saveTimer = null;
      if (savePending && currentCache) {
        saveCache(currentCache);
        savePending = false;
      }
    }, SAVE_DEBOUNCE_MS);
  }
}

// Buffered error logging
let errorBuffer = [];

function formatErrorEntry({ modelName, benchmarkId, benchmarkName, obfuscatedCode, error, durationMs, resultData }) {
  const timestamp = new Date().toISOString();
  const errorMessage = error?.message || String(error);
  const errorStack = error?.stack || '';
  const errorDetails = {
    name: error?.name,
    code: error?.code,
    cause: error?.cause,
  };

  const logEntry = [
    '='.repeat(80),
    `ERROR LOG - ${timestamp}`,
    '='.repeat(80),
    `Model: ${modelName}`,
    `Benchmark ID: ${benchmarkId}`,
    `Benchmark Name: ${benchmarkName}`,
    `Duration: ${formatSeconds(durationMs)}s`,
    '',
    'Error Message:',
    errorMessage,
    '',
    'Error Stack:',
    errorStack || '(no stack trace available)',
    '',
    'Error Details:',
    JSON.stringify(errorDetails, null, 2),
    '',
  ];

  // Add result data if available (for debugging structured output issues)
  if (resultData) {
    logEntry.push(
      '',
      'Result Data (for debugging):',
      `finishReason: ${resultData.finishReason}`,
      `result.object exists: ${!!resultData.object}`,
      `result.object keys: ${resultData.object ? Object.keys(resultData.object).join(', ') : 'N/A'}`,
      `result.object: ${resultData.object ? JSON.stringify(resultData.object, null, 2) : 'N/A'}`,
      `result.text length: ${resultData.text?.length ?? 0}`,
      `result.text (first 500 chars): ${resultData.text ? resultData.text.substring(0, 500) : 'N/A'}`,
      ''
    );
  }

  logEntry.push(
    'Obfuscated Code (first 500 chars):',
    obfuscatedCode ? obfuscatedCode.substring(0, 500) + (obfuscatedCode.length > 500 ? '...' : '') : '(not available)',
    '',
    '',
  );

  return logEntry.join('\n');
}

function logError(data) {
  errorBuffer.push(formatErrorEntry(data));
  if (errorBuffer.length >= 5) {
    flushErrors();
  }
}

function flushErrors() {
  if (errorBuffer.length) {
    fs.appendFileSync(ERROR_LOG_FILE, errorBuffer.join(''), 'utf8');
    errorBuffer = [];
  }
}

function getModelName(modelOrString) {
  // Handle string models like "google/gemini-3-flash" (preferred - uses Vercel routing)
  if (typeof modelOrString === 'string') {
    const parts = modelOrString.split('/');
    return parts.length > 1 ? parts[1] : parts[0];
  }
  // Handle model instances with modelId property (fallback)
  return modelOrString?.modelId || modelOrString?.id || 'unknown-model';
}

async function fetchModelPricing() {
  try {
    const availableModels = await gateway.getAvailableModels();
    const pricingMap = new Map();
    for (const model of availableModels.models) {
      if (model.pricing) {
        pricingMap.set(model.id, {
          input: parseFloat(model.pricing.input),
          output: parseFloat(model.pricing.output)
        });
      }
    }
    return pricingMap;
  } catch (error) {
    console.warn('Failed to fetch dynamic pricing from gateway:', error.message);
    return new Map();
  }
}

function formatSeconds(ms) {
  return (ms / 1000).toFixed(2);
}

function logHeader(totalModels, totalTests, cachedCount) {
  const lines = [
    'ScrambleBench Runner',
    '====================',
    `Models: ${totalModels} | Tests: ${totalTests} | Max Concurrency: ${config.MAX_CONCURRENCY}`,
    `Cached results loaded: ${cachedCount}`,
    '',
  ];
  console.log(lines.join('\n'));
}

function logProgress({ status, model, benchmarkId, name, durationMs }) {
  const tag = status === 'pass' ? '[PASS]' : status === 'fail' ? '[FAIL]' : '[ERR ]';
  const paddedModel = model.padEnd(18, ' ');
  const paddedName = name.padEnd(24, ' ');
  console.log(`  ${tag} ${paddedModel} | #${benchmarkId.toString().padEnd(2, ' ')} ${paddedName} | ${formatSeconds(durationMs)}s`);
}

async function runWithTimeout(fn) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fn(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

function buildPrompt(systemPrompt, benchmarkName, obfuscatedCode) {
  return `${systemPrompt}

Task: Given obfuscated JavaScript, determine the console output of running the code.

Benchmark: ${benchmarkName}
Obfuscated Code:
${obfuscatedCode}

Respond using the structured output schema.`;
}

async function evaluateModel({ modelConfig, benchmark, obfuscatedCode, systemPrompt, pricingMap }) {
  const start = performance.now();
  const modelName = getModelName(modelConfig.model);

  const result = await runWithTimeout(async (abortSignal) =>
    generateText({
      model: modelConfig.model,
      abortSignal,
      output: Output.object({ schema: outputSchema }),
      system: systemPrompt,
      prompt: buildPrompt(systemPrompt, benchmark.name, obfuscatedCode),
      providerOptions: modelConfig.providerOptions,
    }),
  );

  const end = performance.now();
  const durationMs = end - start;

  // result.output contains the parsed data when using Output.object with generateText
  const { output, usage, providerMetadata, reasoningText } = result;

  const answer = String(output?.answer ?? "");
  // reasoningText contains the model's internal thinking (e.g. Gemini 3)
  // output.reasoning contains our schema's reasoning field
  const reasoning = reasoningText || output?.reasoning || "";

  // Extract cost from provider metadata or calculate manually if pricing exists
  let cost = 
    providerMetadata?.google?.usageMetadata?.totalCost ?? 
    providerMetadata?.openai?.cost ?? 
    null;

  if (cost === null && typeof modelConfig.model === 'string') {
    const pricing = pricingMap.get(modelConfig.model);
    if (pricing) {
      const inputCost = (usage?.inputTokens ?? 0) * pricing.input;
      const outputCost = (usage?.outputTokens ?? 0) * pricing.output;
      cost = inputCost + outputCost;
    }
  }

  return {
    model: modelName,
    result: answer,
    reasoning: reasoning,
    correct: answer === benchmark.expected,
    timeSeconds: Number(formatSeconds(durationMs)),
    tokens: {
      input: usage?.inputTokens ?? 0,
      output: usage?.outputTokens ?? 0,
      reasoning: usage?.outputTokenDetails?.reasoningTokens ?? 0,
    },
    cost,
    timestamp: new Date().toISOString(),
    durationMs,
  };
}

async function main() {
  await ensureOutputDir();
  const data = readBenchmarks();
  const systemPrompt = data.system_prompt || '';
  const benchmarks = data.tests || [];
  const cache = loadCache();

  // Fetch dynamic model pricing from gateway
  const pricingMap = await fetchModelPricing();

  const totalModels = models.length;
  const totalTests = benchmarks.length;

  const pendingTasks = [];
  let cachedCount = 0;

  for (const benchmark of benchmarks) {
    if (!cache.benchmarks[benchmark.id]) {
      cache.benchmarks[benchmark.id] = {
        name: benchmark.name,
        originalCode: benchmark.code,
        obfuscatedCode: null,
        expected: benchmark.expected,
        models: {},
      };
    }

    for (const modelConfig of models) {
      const modelName = getModelName(modelConfig.model);
      const exists = cache.benchmarks[benchmark.id].models?.[modelName];
      if (exists) {
        cachedCount += 1;
        continue;
      }
      pendingTasks.push({ benchmark, modelConfig });
    }
  }

  logHeader(totalModels, totalTests, cachedCount);

  if (pendingTasks.length === 0) {
    console.log('All model + benchmark combinations are already cached. Nothing to run.');
    return;
  }

  // Prepare one obfuscation per benchmark for this run
  const obfuscations = new Map();
  for (const benchmark of benchmarks) {
    const obfuscator = new JavascriptObfuscator(benchmark.code);
    const obfuscated = obfuscator.obfuscate();
    obfuscations.set(benchmark.id, obfuscated);
    cache.benchmarks[benchmark.id].obfuscatedCode = obfuscated;
  }

  const limit = pLimit(config.MAX_CONCURRENCY);
  let completed = 0;
  let inFlight = 0;
  const totalPending = pendingTasks.length;

  await Promise.all(
    pendingTasks.map(({ benchmark, modelConfig }) =>
      limit(async () => {
        inFlight++;
        const modelName = getModelName(modelConfig.model);
        const taskStart = performance.now();
        try {
          const obfuscatedCode = obfuscations.get(benchmark.id);
          const evaluation = await evaluateModel({
            modelConfig,
            benchmark,
            obfuscatedCode,
            systemPrompt,
            pricingMap,
          });

          if (!cache.benchmarks[benchmark.id].models) {
            cache.benchmarks[benchmark.id].models = {};
          }
          cache.benchmarks[benchmark.id].models[modelName] = {
            result: evaluation.result,
            reasoning: evaluation.reasoning,
            correct: evaluation.correct,
            timeSeconds: evaluation.timeSeconds,
            tokens: evaluation.tokens,
            cost: evaluation.cost,
            timestamp: evaluation.timestamp,
          };

          scheduleSave(cache);

          logProgress({
            status: evaluation.correct ? 'pass' : 'fail',
            model: modelName,
            benchmarkId: benchmark.id,
            name: benchmark.name,
            durationMs: evaluation.durationMs,
          });
        } catch (err) {
          const durationMs = performance.now() - taskStart;
          const obfuscatedCode = obfuscations.get(benchmark.id);
          
          logProgress({
            status: 'error',
            model: modelName,
            benchmarkId: benchmark.id,
            name: benchmark.name,
            durationMs,
          });
          
          // Extract result data from error if available (for structured output debugging)
          const resultData = err.resultData || null;
          
          // Write verbose error to error log file instead of results
          logError({
            modelName,
            benchmarkId: benchmark.id,
            benchmarkName: benchmark.name,
            obfuscatedCode,
            error: err,
            durationMs,
            resultData,
          });
          
          // Do NOT write to cache/results file for errors
        } finally {
          ++completed;
          --inFlight;
          const barWidth = 20;
          const progressRatio = completed / totalPending;
          const filled = Math.round(barWidth * progressRatio);
          const bar = `[${'#'.repeat(filled)}${'-'.repeat(barWidth - filled)}]`;
          console.log(`Progress: ${bar} ${completed}/${totalPending}`);
        }
      }),
    ),
  );

  // Flush any pending saves and errors
  if (savePending && currentCache) {
    saveCache(currentCache);
    savePending = false;
  }
  flushErrors();

  console.log('\nDone. Results saved to', OUTPUT_FILE);
}

// Ensure save on exit
process.on('exit', () => {
  if (savePending && currentCache) {
    try {
      saveCache(currentCache);
    } catch (err) {
      // Ignore errors during exit
    }
  }
  flushErrors();
});

process.on('SIGINT', () => {
  if (currentCache) {
    try {
      saveCache(currentCache);
    } catch (err) {
      // Ignore errors during exit
    }
  }
  flushErrors();
  process.exit(130);
});

main().catch((err) => {
  console.error('Runner failed:', err);
  // Ensure we save before exiting on error
  if (savePending && currentCache) {
    try {
      saveCache(currentCache);
    } catch (saveErr) {
      // Ignore save errors during error handling
    }
  }
  flushErrors();
  process.exit(1);
});
