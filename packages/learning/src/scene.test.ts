import { describe, expect, it } from 'vitest';
import { fixedClock } from '@lifeos/kernel';
import type { LanguageEngine } from './language.js';
import { SceneEngine, type SceneSpec } from './scene.js';

const language: LanguageEngine = {
  id: 'test',
  language: 'id',
  normalize: (text) => text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(),
  normalizeNumeric: (text) => ({ 'lima ribu': '5000', '5000': '5000' })[text.trim()] ?? null,
  tokenize: (text) => text.split(/\s+/).filter(Boolean)
};

const spec: SceneSpec = {
  id: 'warung',
  title: 'Warung',
  titleZh: '小卖部',
  vendor: { name: 'Bu Sri', idn: 'Bu Sri', zh: '斯里阿姨' },
  items: [
    { id: 'air', idn: 'air', zh: '水', x: 0.5, y: 0.4, price: 5000 },
    { id: 'roti', idn: 'roti', zh: '面包', x: 0.2, y: 0.7, price: 3000 }
  ],
  tasks: [
    {
      id: 'buy-water',
      title: '买水',
      brief: '在柜台前完成三步',
      itemIds: ['v-air'],
      steps: [
        { id: 'select-water', kind: 'select-item', prompt: '选出水', itemId: 'air', why: 'air 是水' },
        { id: 'say-water', kind: 'say', prompt: '说你要水', accepted: ['Saya mau air.'], why: 'mau 表示想' },
        { id: 'pay-water', kind: 'number', prompt: '水多少钱？', expected: 5000, why: 'lima ribu' }
      ]
    }
  ]
};

describe('dialogue/scene task engine', () => {
  const engine = new SceneEngine(spec, language, fixedClock('2026-01-01T00:00:00.000Z'));

  it('runs spatial selection, sentence production and numeric steps', () => {
    let state = engine.createState();
    expect(engine.totalSteps).toBe(3);
    expect(engine.view(state).objects.map((item) => item.id)).toEqual(['air', 'roti']);
    expect(() => engine.advance(state)).toThrow('Answer the step first');

    const wrong = engine.submit(state, { kind: 'select', itemId: 'roti' });
    expect(wrong.correct).toBe(false);
    expect(wrong.evidence).toMatchObject({ skill: 'scene', itemIds: ['v-air'], outcome: 'incorrect' });
    expect(() => engine.advance(wrong.state)).toThrow('must be correct');
    state = engine.retry(wrong.state);

    const selected = engine.submit(state, { kind: 'select', itemId: 'air' });
    expect(selected.correct).toBe(true);
    expect(selected.view.objects.find((item) => item.id === 'air')?.selected).toBe(true);
    state = engine.advance(selected.state);

    const spoken = engine.submit(state, { kind: 'text', value: 'saya mau air' });
    expect(spoken.correct).toBe(true);
    state = engine.advance(spoken.state);

    const paid = engine.submit(state, { kind: 'text', value: 'lima ribu' });
    expect(paid.correct).toBe(true);
    expect(() => engine.retry(paid.state)).toThrow('correct answer');
    state = engine.advance(paid.state);

    expect(state.phase).toBe('completed');
    expect(engine.view(state).completed).toBe(true);
    expect(engine.view(state).step).toBeNull();
  });

  it('does not leak a target item id in the semantic step view', () => {
    const state = engine.createState();
    const view = engine.view(state);
    expect(view.step?.kind).toBe('select-item');
    expect(JSON.stringify(view.step)).not.toContain('"itemId"');
  });
});
