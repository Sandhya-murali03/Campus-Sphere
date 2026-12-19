import { GoogleGenAI } from '@google/genai';

const apiKey = process.env['GEMINI_API_KEY'];

export const isGeminiConfigured = () => Boolean(apiKey && apiKey.trim().length > 0);

const ai = new GoogleGenAI({
  apiKey: apiKey || '',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

export interface MenuCandidate {
  id: number;
  name: string;
  restaurantName: string;
  price: number;
  discountedPrice: number | null;
  offerLabel: string | null;
  dietaryType: string;
  categoryName: string;
  rating: string;
  prepTimeMins: number;
  description: string;
}

export async function askBudgetBiteAI(params: {
  query: string;
  budget: number;
  dietaryType?: string;
  items: MenuCandidate[];
}): Promise<{ summary: string; recommendedIds: number[]; rationale: Array<{ id: number; reason: string }> }> {
  if (!isGeminiConfigured()) {
    throw new Error('Gemini API key is not configured on the server.');
  }

  const catalogLines = params.items.slice(0, 40).map((i) => ({
    id: i.id,
    name: i.name,
    restaurant: i.restaurantName,
    effectivePrice: i.discountedPrice ?? i.price,
    originalPrice: i.price,
    offer: i.offerLabel,
    dietaryType: i.dietaryType,
    category: i.categoryName,
    rating: i.rating,
    prepMins: i.prepTimeMins,
  }));

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    system_instruction:
      'You are BudgetBite, a concise food recommendation engine for Indian college campuses. ONLY recommend items whose exact id appears in the provided menu catalog JSON. Never invent prices, discounts, restaurants, or availability. Explain clearly why each pick fits the student budget and craving.',
    input: JSON.stringify({
      studentRequest: params.query,
      maxBudgetINR: params.budget,
      dietaryPreference: params.dietaryType || 'any',
      menuCatalog: catalogLines,
    }),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          recommendations: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'integer' },
                reason: { type: 'string' },
              },
              required: ['id', 'reason'],
            },
          },
        },
        required: ['summary', 'recommendations'],
      },
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('BudgetBite AI returned an empty response.');
  }

  const parsed = JSON.parse(text) as {
    summary: string;
    recommendations: Array<{ id: number; reason: string }>;
  };

  const validIds = new Set(params.items.map((i) => i.id));
  const filtered = (parsed.recommendations || []).filter((r) => validIds.has(r.id));

  return {
    summary: parsed.summary,
    recommendedIds: filtered.map((r) => r.id),
    rationale: filtered,
  };
}
