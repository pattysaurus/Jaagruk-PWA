import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const BadWords = require('bad-words');
import { log } from '../utils/logger.js';

/**
 * Abusive Language Filter Service (Feature E)
 * Filters profanity in both English and Hindi (Devanagari and Transliterated).
 */

// Handle the various ways bad-words can be exported across different Node/Package versions
const FilterConstructor = BadWords.default || BadWords.Filter || BadWords;
const filter = new FilterConstructor();

// Curated list of common Hindi slurs/abusive words (mix of Devanagari and Romanized)
// This is a starting point and can be expanded.
const HINDI_BAD_WORDS = [
  'चूत', 'गांड', 'बकचोदी', 'साला', 'हरामी', 'कुत्ता', 'बेवकूफ', 'मदरचोद', 'बहनचोद',
  'choot', 'gaand', 'bakchodi', 'sala', 'harami', 'kutta', 'bewakoof', 'madarchod', 'behenchod'
];

// Add Hindi words to the existing bad-words filter
HINDI_BAD_WORDS.forEach(word => filter.addWords(word));

/**
 * Analyzes text for abusive content.
 * @param {string} text - The text to analyze (title or description)
 * @returns {Promise<{ filteredText: string, isToxic: boolean, toxicityScore: number }>}
 */
export async function filterText(text) {
  if (!text || typeof text !== 'string') {
    return { filteredText: text, isToxic: false, toxicityScore: 0 };
  }

  const cleanedText = text.trim();
  const hasProfanity = filter.isProfane(cleanedText);
  const filtered = filter.clean(cleanedText);

  // Calculate a simple toxicity score based on the number of flagged words
  // Formula: (count of bad words / total words) * 100
  const words = cleanedText.split(/\s+/);
  let badWordCount = 0;
  const flaggedWords = [];

  // Since .clean() replaces words with *, we can compare the original and cleaned
  const cleanedWords = filtered.split(/\s+/);
  cleanedWords.forEach((word, index) => {
    if (word !== words[index]) {
      badWordCount++;
      flaggedWords.push(words[index]);
    }
  });

  const toxicityScore = words.length > 0
    ? (badWordCount / words.length) * 100
    : 0;

  // Hard reject threshold: if > 20% of the text is abusive, mark as toxic
  const isToxic = toxicityScore > 20;

  return {
    filteredText: filtered,
    isToxic,
    toxicityScore: Math.round(toxicityScore),
    flaggedWords,
  };
}
