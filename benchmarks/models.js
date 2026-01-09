// Add or adjust models as needed. 
// Models can be strings like "google/gemini-3-flash" or model instances.
// Model name is derived from model.modelId for instances, or parsed from string.
export default [
  {
    model: 'openai/gpt-5-nano'
  },
  {
    model: 'xai/grok-code-fast-1',
    // xAI is OpenAI-compatible and doesn't have specific thinking options
  },
  {
    model: 'anthropic/claude-sonnet-4.5',
    providerOptions: {
      anthropic: {
        thinking: {
          type: 'enabled',
          budgetTokens: 5000, // High thinking budget
        },
      },
    },
  },
  {
    model: 'minimax/minimax-m2.1',
    providerOptions: {
      minimax: {
        thinking: {
          type: 'enabled',
          budgetTokens: 4000, // High thinking budget
        },
      },
    },
  },
  // {
  //   model: 'openai/gpt-5.2',
  //   providerOptions: {
  //     openai: {
  //       reasoningEffort: 'high', // Options: 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh'
  //       reasoningSummary: 'detailed', // Options: 'auto' | 'detailed'
  //     },
  //   },
  // },
  {
    model: 'openai/gpt-5.1-codex-mini',
    providerOptions: {
      openai: {
        reasoningEffort: 'high', // Options: 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh'
        reasoningSummary: 'detailed', // Options: 'auto' | 'detailed'
      },
    },
  },
  {
    model: 'openai/gpt-oss-20b',
    providerOptions: {
      openai: {
        reasoningEffort: 'high', // Options: 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh'
        reasoningSummary: 'detailed', // Options: 'auto' | 'detailed'
      },
    },
  },
  {
    model: 'google/gemini-3-flash', // String format supported
    providerOptions: {
      google: {
        thinkingConfig: {
          includeThoughts: true,
          thinkingLevel: 'high',
        },
      },
    },
  },
];
