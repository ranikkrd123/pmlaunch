// What Gemini must return. The same shapes are sent to the API as a JSON schema and used to check the answer.
import { z } from 'zod';

export const CATEGORIES = {
  grammar: 'Grammar', sentence_formation: 'Sentence formation', vocabulary: 'Vocabulary', fluency: 'Fluency',
  pronunciation: 'Pronunciation', task_relevance: 'Task relevance', delivery: 'Speaking delivery',
};
export const LEVELS = ['beginner', 'intermediate', 'advanced'];
export const RATINGS = ['strong', 'good', 'developing', 'needs_work', 'insufficient_evidence'];
const MISTAKES = ['grammar', 'sentence_formation', 'vocabulary', 'pronunciation'];

const text = (max) => z.string().transform((s) => s.trim().slice(0, max));
const SUMMARY = 'Speaks to the learner directly: "You introduced yourself ...". Never he, she, his, her or the name.';
const list = (item, max) => z.array(item).transform((a) => a.slice(0, max));
const area = z.object({ rating: z.enum(RATINGS), comment: text(1500) });
const weakAreas = list(z.object({ category: z.enum(Object.keys(CATEGORIES)), weakness: text(500), recommendation: text(1000), practice: text(1000) }), 8);
const mistakes = (categories) => list(z.object({
  category: z.enum(categories), original: text(1000), corrected: text(1000), explanation: text(1000),
  source: z.int().describe('Number of the transcript line that contains the original words'),
}), 60);

export const videoShape = z.object({
  speech: z.enum(['clear', 'partly_clear', 'unclear', 'none']).describe('How well the speech can be understood. none = nobody speaks'),
  primaryLanguage: text(60),
  segments: list(z.object({
    video: z.int().describe('Number of the video, starting with 1'), startSeconds: z.number(), endSeconds: z.number(), language: text(60),
    text: text(4000).describe('Exact words in the language that was spoken'), unclear: z.boolean(),
  }), 600),
  summary: text(2000).describe(SUMMARY),
  areas: z.object({ grammar: area, sentence_formation: area, vocabulary: area, fluency: area, pronunciation: area, task_relevance: area, delivery: area }),
  mistakes: mistakes(MISTAKES),
  betterWords: list(z.object({ used: text(200), better: text(200), why: text(500), example: text(500) }), 15),
  task: z.object({ rating: z.enum(['on_task', 'partly_on_task', 'off_task', 'insufficient_evidence']), points: list(z.object({ requirement: text(500), covered: z.enum(['yes', 'partly', 'no']), note: text(500) }), 20) }),
  strengths: list(text(500), 8),
  weakAreas,
  sampleAnswer: text(5000).describe('Only what the learner said, corrected. For every question without an answer, a sentence with the gap [your own answer]. Never invent a strength, role, number or other fact.'),
});

export const sessionShape = z.object({
  summary: text(2000).describe(SUMMARY),
  areas: z.object({ grammar: area, sentence_formation: area, vocabulary: area, fluency: area }),
  mistakes: mistakes(['grammar', 'sentence_formation', 'vocabulary']),
  strengths: list(text(500), 8),
  weakAreas,
  nextTopicKey: text(40),
  recommendedLevel: z.enum(LEVELS),
  levelReason: text(500),
});

// ---- checks that a schema cannot express ----
const plain = (s) => s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
/** Keeps a correction only when the words really are in the transcript, and points it to the right line. */
export function groundMistakes(list_, lines) {
  const said = lines.map((l) => ({ seq: l.seq, text: ` ${plain(l.text)} ` }));
  return list_.flatMap((m) => {
    const words = plain(m.original);
    if (!words || !m.corrected || (m.category !== 'pronunciation' && plain(m.corrected) === words)) return []; // commas and capitals cannot be heard
    const has = (l) => l?.text.includes(` ${words} `);
    const line = said.find((l) => l.seq === m.source && has(l)) ?? said.find(has);
    return line ? [{ ...m, source: line.seq }] : [];
  });
}
