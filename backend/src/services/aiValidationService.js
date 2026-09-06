import { log } from '../utils/logger.js';

/**
 * AI Validation Service (Feature L)
 * Uses Claude Vision to verify if an image depicts a real civic issue,
 * checks for clarity/NSFW, and validates category match.
 */

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const API_URL = 'https://api.anthropic.com/v1/messages';

async function callClaudeVision(imageUrl, userCategory, userTitle) {
  if (!ANTHROPIC_API_KEY) {
    log('AI Validation failed: ANTHROPIC_API_KEY not set');
    throw new Error('AI service unavailable');
  }

  const prompt = `You are a civic issue moderator for the city of Delhi.
Analyze the provided image and evaluate it based on the following criteria:
1. Relevance: Does this image clearly depict a civic issue (e.g., pothole, garbage dump, broken streetlight, open sewer, etc.)?
2. Quality: Is the image clear enough to verify the issue? (Not too blurry, too dark, or a distant shot).
3. Category Match: The user categorized this as "${userCategory}". Does the image match this category? If not, what is the correct category from this list: [Potholes & Roads, Open Gutters, Garbage Dumps, Dead Streetlights, Footpath Encroachment, Pipeline Leaks, Stray Hazards, Other]?
4. NSFW: Does the image contain inappropriate or abusive content?

Return your response ONLY as a JSON object with the following keys:
- isRelevant: boolean
- isClear: boolean
- categoryMatch: boolean
- suggestedCategory: string (only if categoryMatch is false)
- suggestedTitle: string (a concise title for the issue, only if categoryMatch is false)
- isNsfw: boolean
- confidence: number (0 to 1)
- note: string (short explanation for your decision)
`;

  try {
    const response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'claude-3-haiku-20240307', // Fast and cheap for vision tasks
        max_tokens: 1024,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: 'image/jpeg',
                  data: await imageToBase64(imageUrl),
                },
              },
            ],
          },
        ],
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Claude API error: ${response.status} - ${errText}`);
    }

    const result = await response.json();
    const text = result.content[0].text;

    // Parse JSON from the response (Claude sometimes wraps in markdown)
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('Invalid JSON response from AI');

    return JSON.parse(jsonMatch[0]);
  } catch (err) {
    log('Claude Vision call failed', err.message);
    throw err;
  }
}

async function imageToBase64(url) {
  const response = await fetch(url);
  const buffer = await response.arrayBuffer();
  return Buffer.from(buffer).toString('base64');
}

export async function validateIssueContent(issue) {
  try {
    const result = await callClaudeVision(
      issue.imageUrl,
      issue.extra?.category,
      issue.title
    );

    return {
      isRelevant: result.isRelevant,
      isClear: result.isClear,
      isNsfw: result.isNsfw,
      autoCorrected: !result.categoryMatch,
      suggestedCategory: result.suggestedCategory,
      suggestedTitle: result.suggestedTitle,
      confidence: result.confidence,
      note: result.note,
    };
  } catch (err) {
    log('AI validation wrapper failed', err.message);
    return null; // Allow system to continue if AI is down
  }
}
