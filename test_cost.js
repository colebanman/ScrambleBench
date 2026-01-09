import 'dotenv/config';

import { gateway, generateText } from 'ai';  
  
// Fetch available models with pricing  
const availableModels = await gateway.getAvailableModels();  
  
// Find pricing for your model  
const modelInfo = availableModels.models.find(m => m.id === 'openai/gpt-4o');  
if (!modelInfo?.pricing) {  
  throw new Error('Pricing not available for this model');  
}  
  
// Use the fetched pricing  
const result = await generateText({  
  model: 'openai/gpt-4o',  
  prompt: 'Write a haiku about programming.',  
});  
  
// Calculate cost using fetched pricing  
const { inputTokens, outputTokens } = result.usage;  
const inputCost = inputTokens * parseFloat(modelInfo.pricing.input);  
const outputCost = outputTokens * parseFloat(modelInfo.pricing.output);  
const totalCost = inputCost + outputCost;  
  
console.log(`Total cost: $${totalCost.toFixed(6)}`);