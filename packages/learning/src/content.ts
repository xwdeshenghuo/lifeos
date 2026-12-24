import { z } from 'zod';

export const CONTENT_SCHEMA_VERSION = 1;

export const voiceSchema = z.enum(['female', 'male']);
export type Voice = z.infer<typeof voiceSchema>;

export const evidenceKindSchema = z.enum([
  'recognition',
  'listening',
  'production',
  'spelling',
  'transfer',
  'scene'
]);
export type EvidenceKind = z.infer<typeof evidenceKindSchema>;

export const roleSchema = z.enum([
  'subject',
  'verb',
  'object',
  'place',
  'time',
  'question',
  'negative',
  'prep',
  'quantity',
  'measure',
  'modifier',
  'other'
]);
export type Role = z.infer<typeof roleSchema>;

const phraseSchema = z
  .strictObject({
    idn: z.string(),
    zh: z.string(),
    scene: z.string().optional()
  })
  .strict();
export type Phrase = z.infer<typeof phraseSchema>;

const vocabItemSchema = z
  .strictObject({
    id: z.string().min(1),
    idn: z.string().min(1),
    zh: z.string().min(1),
    kind: z.enum(['word', 'phrase']),
    group: z.enum(['number', 'time', 'place', 'action', 'person', 'thing']).optional(),
    pron: z.string().optional(),
    note: z.string().optional(),
    contexts: z.array(phraseSchema).min(1),
    tags: z.array(z.enum(['formal', 'colloquial', 'core', 'review'])).optional(),
    anchor: z.string().optional()
  })
  .strict();
export type VocabItem = z.infer<typeof vocabItemSchema>;

const labOptionSchema = z.strictObject({ idn: z.string(), zh: z.string() }).strict();
export type LabOption = z.infer<typeof labOptionSchema>;

const labSlotSchema = z
  .strictObject({
    key: z.string().min(1),
    label: z.string().min(1),
    options: z.array(labOptionSchema).optional(),
    fixed: z.string().optional(),
    initial: z.number().optional()
  })
  .strict();
export type LabSlot = z.infer<typeof labSlotSchema>;

const labFrameSchema = z
  .strictObject({
    id: z.string().min(1),
    slots: z.array(labSlotSchema).min(1),
    zhTemplate: z.string().min(1),
    note: z.string().optional()
  })
  .strict();
export type LabFrame = z.infer<typeof labFrameSchema>;

const labSchema = z
  .strictObject({
    kind: z.enum(['slots', 'numbers']),
    title: z.string().min(1),
    note: z.string().optional(),
    frames: z.array(labFrameSchema).optional(),
    clock: z.boolean().optional()
  })
  .strict();
export type Lab = z.infer<typeof labSchema>;

const patternItemSchema = z
  .strictObject({
    id: z.string().min(1),
    label: z.string().min(1),
    pattern: z.string().min(1),
    zh: z.string().min(1),
    explain: z.string().min(1),
    examples: z.array(phraseSchema).min(1),
    slots: z.array(labSlotSchema).optional()
  })
  .strict();
export type PatternItem = z.infer<typeof patternItemSchema>;

const blockSchema = z
  .strictObject({
    text: z.string().min(1),
    role: roleSchema,
    roleZh: z.string().min(1)
  })
  .strict();
export type Block = z.infer<typeof blockSchema>;

const bongkarSchema = z
  .strictObject({
    sentence: z.string().min(1),
    zh: z.string().min(1),
    blocks: z.array(blockSchema).min(1),
    why: z.string().min(1)
  })
  .strict();
export type Bongkar = z.infer<typeof bongkarSchema>;

const taskChoiceSchema = z
  .strictObject({
    text: z.string().min(1),
    zh: z.string().optional(),
    audio: z.string().optional()
  })
  .strict();
export type TaskChoice = z.infer<typeof taskChoiceSchema>;

const taskBaseSchema = z.strictObject({
  id: z.string().min(1),
  type: z.enum(['choose', 'listen', 'type', 'build', 'respond']),
  itemIds: z.array(z.string()),
  evidence: evidenceKindSchema,
  prompt: z.string().min(1),
  scenario: z.string().optional(),
  choices: z.array(taskChoiceSchema).optional(),
  answer: z.array(z.string().min(1)).min(1),
  tokens: z.array(z.string().min(1)).optional(),
  distractors: z.array(z.string()).optional(),
  audio: z.string().optional(),
  voice: voiceSchema.optional(),
  hint: z.string().optional(),
  why: z.string().min(1),
  gate: z.boolean().optional(),
  numeric: z.boolean().optional()
});

export const taskSchema = taskBaseSchema
  .superRefine((task, ctx) => {
    if (task.type === 'build' && (!task.tokens || task.tokens.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['tokens'],
        message: 'build tasks need tokens'
      });
    }
    if ((task.type === 'choose' || task.type === 'listen') && (!task.choices || task.choices.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['choices'],
        message: 'choice/listening tasks need choices'
      });
    }
    if (task.gate && (task.type === 'choose' || task.type === 'listen' || task.choices?.length)) {
      ctx.addIssue({
        code: 'custom',
        path: ['gate'],
        message: 'exit-gate tasks must be production tasks without choices'
      });
    }
    if (task.gate && task.evidence !== 'production' && task.evidence !== 'transfer') {
      ctx.addIssue({
        code: 'custom',
        path: ['evidence'],
        message: 'exit-gate tasks must collect production or transfer evidence'
      });
    }
  })
  .strict();
export type Task = z.infer<typeof taskSchema>;

const wordFamilyFormSchema = z
  .strictObject({
    form: z.string().min(1),
    zh: z.string().min(1),
    process: z.string().min(1),
    example: z.string().min(1),
    exampleZh: z.string().min(1),
    tag: z.string().optional()
  })
  .strict();
export type WordFamilyForm = z.infer<typeof wordFamilyFormSchema>;

const wordFamilySchema = z
  .strictObject({
    root: z.string().min(1),
    rootZh: z.string().min(1),
    intro: z.string().min(1),
    forms: z.array(wordFamilyFormSchema).min(1)
  })
  .strict();
export type WordFamily = z.infer<typeof wordFamilySchema>;

const pronunciationPointSchema = z
  .strictObject({
    spell: z.string().min(1),
    sound: z.string().min(1),
    example: z.string().min(1),
    zh: z.string().min(1),
    note: z.string().min(1)
  })
  .strict();
export type PronunciationPoint = z.infer<typeof pronunciationPointSchema>;

const pronunciationSchema = z
  .strictObject({
    title: z.string().min(1),
    intro: z.string().min(1),
    points: z.array(pronunciationPointSchema).min(1),
    eNote: z.string().min(1)
  })
  .strict();
export type Pronunciation = z.infer<typeof pronunciationSchema>;

const dialogueLineSchema = z
  .strictObject({
    speaker: z.string().min(1),
    role: z.string().min(1),
    voice: voiceSchema,
    idn: z.string().min(1),
    zh: z.string().min(1)
  })
  .strict();
export type DialogueLine = z.infer<typeof dialogueLineSchema>;

const variantSchema = z
  .strictObject({
    label: z.string().min(1),
    text: z.string().min(1),
    zh: z.string().min(1),
    note: z.string().min(1)
  })
  .strict();
export type Variant = z.infer<typeof variantSchema>;

const streetNoteSchema = z
  .strictObject({
    spoken: z.string().min(1),
    zh: z.string().min(1),
    use: z.string().min(1)
  })
  .strict();
export type StreetNote = z.infer<typeof streetNoteSchema>;

export const lessonSchema = z
  .strictObject({
    id: z.number().int().positive(),
    slug: z.string().min(1),
    anchor: z.string().min(1),
    place: z.string().min(1),
    placeZh: z.string().min(1),
    title: z.string().min(1),
    titleZh: z.string().min(1),
    subtitle: z.string().min(1),
    minutes: z.number().int().positive(),
    canDo: z.array(z.string().min(1)).min(1),
    hook: phraseSchema,
    dialogue: z.array(dialogueLineSchema).min(1),
    vocab: z.array(vocabItemSchema).min(1),
    patterns: z.array(patternItemSchema).min(1),
    bongkar: bongkarSchema,
    lab: labSchema,
    ear: z.array(taskSchema).min(1),
    produce: z.array(taskSchema).min(1),
    transfer: z.array(taskSchema),
    exit: z.array(taskSchema).min(2),
    wordFamily: wordFamilySchema.nullable().optional(),
    variants: z.array(variantSchema).optional(),
    streetNote: streetNoteSchema.optional(),
    culture: z.string().optional(),
    pronunciation: pronunciationSchema.optional()
  })
  .strict();
export type Lesson = z.infer<typeof lessonSchema>;

export const coursePackSchema = z
  .strictObject({
    id: z.string().min(1),
    language: z.string().min(1),
    version: z.string().min(1),
    schemaVersion: z.number().int().positive(),
    lessons: z.array(lessonSchema).min(1)
  })
  .strict();
export type CoursePack = z.infer<typeof coursePackSchema>;

// Scene authoring contracts for the first real-life interaction module.
export const marketItemSchema = z
  .strictObject({
    id: z.string().min(1),
    idn: z.string().min(1),
    zh: z.string().min(1),
    unit: z.string().min(1),
    unitZh: z.string().min(1),
    price: z.number().nonnegative(),
    floorPrice: z.number().nonnegative().optional(),
    bargainable: z.boolean(),
    x: z.number(),
    y: z.number(),
    emojiHint: z.string().optional()
  })
  .strict();
export type MarketItem = z.infer<typeof marketItemSchema>;

export const marketTaskSchema = z
  .strictObject({
    id: z.string().min(1),
    title: z.string().min(1),
    brief: z.string().min(1),
    itemIds: z.array(z.string().min(1)).min(1),
    budget: z.number().nonnegative(),
    targetTotal: z.number().nonnegative(),
    steps: z.array(z.string().min(1)).min(1)
  })
  .strict();
export type MarketTask = z.infer<typeof marketTaskSchema>;

export const marketSceneSchema = z
  .strictObject({
    vendor: z.strictObject({
      name: z.string().min(1),
      idn: z.string().min(1),
      zh: z.string().min(1)
    }),
    items: z.array(marketItemSchema).min(1),
    tasks: z.array(marketTaskSchema).min(1),
    lines: z.record(
      z.string(),
      z.strictObject({
        idn: z.string().min(1),
        zh: z.string().min(1),
        voice: voiceSchema.optional()
      })
    )
  })
  .strict();
export type MarketScene = z.infer<typeof marketSceneSchema>;

export function parseLesson(input: unknown): Lesson {
  return lessonSchema.parse(input);
}

export function parseCoursePack(input: unknown): CoursePack {
  return coursePackSchema.parse(input);
}
