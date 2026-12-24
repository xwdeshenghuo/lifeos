import './styles.css';
import {
  ActivitySessionService,
  ModuleRegistry,
  NextStepPlanner,
  systemClock,
  systemIds,
  type ActivitySnapshot,
  type EnergyLevel,
  type PlanCandidate,
  type PlanResult
} from '@lifeos/kernel';
import {
  BundleService,
  DexieDocumentStore,
  LocalStorageDocumentStore
} from '@lifeos/data';
import { FsrsAdapter } from '@lifeos/srs-fsrs';
import {
  INDONESIAN_MODULE_ID,
  createIndonesianModule,
  type IndonesianModuleRuntime,
  type ReviewActivityView,
  type ReviewTaskView
} from '@lifeos/module-indonesian';
import type {
  LessonSessionView,
  LessonTaskView,
  TaskResponse
} from '@lifeos/learning';
import type { LessonContentView, Lab, LabFrame } from '@lifeos/learning';
import type { ListeningView } from '@lifeos/learning';
import { ListeningPlayer } from './listening-player.js';
import { playLessonAudio, stopLessonAudio } from './lesson-audio.js';

const APP_VERSION = '0.3.0';

type Screen = 'home' | 'session' | 'data';
type SessionKind = 'lesson' | 'review' | 'listen' | 'speak';
type CommonTask = LessonTaskView | (ReviewTaskView & { gate: boolean });
type CommonFeedback = {
  correct: boolean;
  why: string;
  hint?: string;
  accepted: string[];
};

interface SessionState {
  snapshot: ActivitySnapshot;
  kind: SessionKind;
  lessonView?: LessonSessionView;
  reviewView?: ReviewActivityView;
  listeningView?: ListeningView;
}

interface AppState {
  screen: Screen;
  energy: EnergyLevel;
  plan: PlanResult | null;
  session: SessionState | null;
  stats: {
    completed: number;
    totalLessons: number;
    listeningCompleted: number;
    listeningTotal: number;
    speakingCompleted: number;
    speakingTotal: number;
    evidence: number;
    memory: number;
    due: number;
    activeSessions: number;
  };
  taskId: string | null;
  taskInput: string;
  buildTokens: string[];
  buildSelected: number[];
  hintShown: boolean;
  hintUsed: boolean;
  showAudioText: boolean;
  showListenText: boolean;
  taskStartedAt: number;
  labValues: Record<string, number>;
  error: string;
  notice: string;
  importMessage: string;
  importMode: 'merge' | 'replace';
  storageMode: string;
  busy: boolean;
}

let ctx: {
  runtime: IndonesianModuleRuntime;
  sessions: ActivitySessionService;
  planner: NextStepPlanner;
  bundle: BundleService;
  store: DexieDocumentStore | LocalStorageDocumentStore;
} | null = null;

let listenPlayer: ListeningPlayer | null = null;

const state: AppState = {
  screen: 'home',
  energy: 'low',
  plan: null,
  session: null,
  stats: {
    completed: 0,
    totalLessons: 0,
    listeningCompleted: 0,
    listeningTotal: 0,
    speakingCompleted: 0,
    speakingTotal: 0,
    evidence: 0,
    memory: 0,
    due: 0,
    activeSessions: 0
  },
  taskId: null,
  taskInput: '',
  buildTokens: [],
  buildSelected: [],
  hintShown: false,
  hintUsed: false,
  showAudioText: false,
  showListenText: false,
  taskStartedAt: 0,
  labValues: {},
  error: '',
  notice: '',
  importMessage: '',
  importMode: 'merge',
  storageMode: '正在打开本地数据…',
  busy: false
};

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Life OS root element was not found');

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function todayLabel(): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'short'
  }).format(new Date());
}

function formatMinutes(minutes: number): string {
  return minutes > 0 ? `${minutes} 分钟` : '一小会儿';
}

async function openStore(): Promise<{
  store: DexieDocumentStore | LocalStorageDocumentStore;
  mode: string;
}> {
  try {
    const store = await DexieDocumentStore.open('lifeos');
    return { store, mode: 'IndexedDB（Dexie）' };
  } catch {
    return {
      store: new LocalStorageDocumentStore(window.localStorage),
      mode: 'localStorage 兜底'
    };
  }
}

async function boot(): Promise<void> {
  const { store, mode } = await openStore();
  const clock = systemClock;
  const ids = systemIds;
  const srs = await FsrsAdapter.create();
  const runtime = createIndonesianModule({ store, clock, ids, srs });
  const modules = new ModuleRegistry();
  modules.register(runtime.module);
  const sessions = new ActivitySessionService(modules, store, clock, ids);
  const planner = new NextStepPlanner(modules, sessions, clock);
  const bundle = new BundleService(store, clock, modules, APP_VERSION);

  ctx = { runtime, sessions, planner, bundle, store };
  listenPlayer = new ListeningPlayer({
    onAdvance: () => advanceAudio(),
    onChange: () => {
      if (state.screen === 'session' && (state.session?.kind === 'listen' || state.session?.kind === 'speak')) {
        render();
      }
    }
  });
  state.storageMode = mode;
  await refreshHome();
  render();
}

async function loadStats(): Promise<void> {
  if (!ctx) return;
  const [progress, listeningProgress, speakingProgress, evidence, memory, due, active] = await Promise.all([
    ctx.runtime.progress.list(),
    ctx.runtime.listeningProgress.list(),
    ctx.runtime.speakingProgress.list(),
    ctx.runtime.evidence.list(),
    ctx.runtime.memory.all(),
    ctx.runtime.reviewProvider.preview(systemClock.now(), 20),
    ctx.sessions.listActive(INDONESIAN_MODULE_ID)
  ]);
  state.stats = {
    completed: progress.length,
    totalLessons: ctx.runtime.catalog.listLessons().length,
    listeningCompleted: listeningProgress.filter((record) => record.completed).length,
    listeningTotal: ctx.runtime.listeningCourse.episodes.length,
    speakingCompleted: speakingProgress.filter((record) => record.completed).length,
    speakingTotal: ctx.runtime.speakingCourse.episodes.length,
    evidence: evidence.length,
    memory: memory.length,
    due: due.length,
    activeSessions: active.length
  };
}

async function refreshHome(): Promise<void> {
  if (!ctx) return;
  state.plan = await ctx.planner.plan({ energy: state.energy });
  await loadStats();
}

function sessionKindFor(activityType: PlanCandidate['activityType']): SessionKind {
  if (activityType === 'review') return 'review';
  if (activityType === 'listen') return 'listen';
  if (activityType === 'speak') return 'speak';
  return 'lesson';
}

function syncListeningPlayer(autoPlay?: boolean): void {
  if (!listenPlayer) return;
  const view =
    state.session?.kind === 'listen' || state.session?.kind === 'speak'
      ? state.session.listeningView
      : undefined;
  if (!view) return;
  if (view.completed || !view.cue) {
    listenPlayer.setCue(null, false);
    return;
  }
  listenPlayer.setCue(view.cue, autoPlay);
}

function openSession(snapshot: ActivitySnapshot, kind: SessionKind): void {
  if (!ctx) return;
  const session: SessionState = { snapshot, kind };
  if (kind === 'lesson') session.lessonView = ctx.runtime.lessonProvider.view(snapshot.data);
  else if (kind === 'review') session.reviewView = ctx.runtime.reviewProvider.view(snapshot.data);
  else if (kind === 'speak') session.listeningView = ctx.runtime.speakingProvider.view(snapshot.data);
  else session.listeningView = ctx.runtime.listeningProvider.view(snapshot.data);
  state.session = session;
  state.screen = 'session';
  state.error = '';
  state.notice = '';
  if (kind === 'listen' || kind === 'speak') {
    state.showListenText = false;
    syncListeningPlayer(true);
  }
  syncTaskUi(true);
}

function setSnapshot(snapshot: ActivitySnapshot): void {
  if (!ctx || !state.session) return;
  state.session.snapshot = snapshot;
  if (state.session.kind === 'lesson') {
    state.session.lessonView = ctx.runtime.lessonProvider.view(snapshot.data);
  } else if (state.session.kind === 'review') {
    state.session.reviewView = ctx.runtime.reviewProvider.view(snapshot.data);
  } else if (state.session.kind === 'speak') {
    state.session.listeningView = ctx.runtime.speakingProvider.view(snapshot.data);
    syncListeningPlayer();
  } else {
    state.session.listeningView = ctx.runtime.listeningProvider.view(snapshot.data);
    syncListeningPlayer();
  }
  syncTaskUi();
}

function currentTask(): CommonTask | null {
  if (!state.session) return null;
  if (state.session.kind === 'lesson') {
    return state.session.lessonView?.step?.task ?? null;
  }
  const task = state.session.reviewView?.current?.task;
  return task ? { ...task, gate: false } : null;
}

function currentFeedback(): CommonFeedback | null {
  if (!state.session) return null;
  if (state.session.kind === 'lesson') return state.session.lessonView?.feedback ?? null;
  return state.session.reviewView?.feedback ?? null;
}

function isCompleted(): boolean {
  if (!state.session) return false;
  if (state.session.kind === 'lesson') return state.session.lessonView?.completed ?? false;
  if (state.session.kind === 'listen' || state.session.kind === 'speak') {
    return state.session.listeningView?.completed ?? false;
  }
  return state.session.reviewView?.completed ?? false;
}

function syncTaskUi(force = false): void {
  const task = currentTask();
  const id = task?.id ?? null;
  if (!force && id === state.taskId) return;
  state.taskId = id;
  state.taskInput = '';
  state.buildTokens = task?.tokens ? [...task.tokens] : [];
  state.buildSelected = [];
  state.hintShown = false;
  state.hintUsed = false;
  state.showAudioText = false;
  state.taskStartedAt = Date.now();
  state.error = '';
}

async function startCandidate(candidate: PlanCandidate): Promise<void> {
  if (!ctx) return;
  if (candidate.sessionId) {
    const snapshot = await ctx.sessions.resume(candidate.sessionId);
    openSession(snapshot, sessionKindFor(candidate.activityType));
    return;
  }
  if (candidate.activityType === 'listen') {
    const input = candidate.input as { episodeId?: string } | undefined;
    const snapshot = await ctx.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'listen',
      input: input?.episodeId ? { episodeId: input.episodeId } : undefined
    });
    openSession(snapshot, 'listen');
    return;
  }
  if (candidate.activityType === 'speak') {
    const input = candidate.input as { episodeId?: string } | undefined;
    const snapshot = await ctx.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'speak',
      input: input?.episodeId ? { episodeId: input.episodeId } : undefined
    });
    openSession(snapshot, 'speak');
    return;
  }
  if (candidate.activityType === 'review') {
    const snapshot = await ctx.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'review',
      input: { limit: 5 }
    });
    openSession(snapshot, 'review');
    return;
  }
  if (candidate.activityType === 'lesson') {
    const input = candidate.input as { lessonId?: number } | undefined;
    if (!input || typeof input.lessonId !== 'number') throw new Error('计划缺少课程编号');
    const snapshot = await ctx.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'lesson',
      input: { lessonId: input.lessonId }
    });
    openSession(snapshot, 'lesson');
    return;
  }
  throw new Error(`暂不支持的活动：${candidate.activityType ?? candidate.kind}`);
}

async function submitTask(response: TaskResponse): Promise<void> {
  if (!ctx || !state.session) return;
  const session = state.session;
  const snapshot = session.kind === 'lesson'
    ? await ctx.sessions.dispatch(session.snapshot.id, {
        type: 'submit',
        response,
        options: {
          hintUsed: state.hintUsed,
          latencyMs: Math.max(0, Date.now() - state.taskStartedAt)
        }
      })
    : await ctx.sessions.dispatch(session.snapshot.id, { type: 'submit', response });
  setSnapshot(snapshot);
}

async function dispatchSession(action: { type: 'advance' | 'skip' | 'retry' }): Promise<void> {
  if (!ctx || !state.session) return;
  const snapshot = await ctx.sessions.dispatch(state.session.snapshot.id, action);
  setSnapshot(snapshot);
}

async function advanceAudio(): Promise<void> {
  if (!ctx || !state.session) return;
  if (state.session.kind !== 'listen' && state.session.kind !== 'speak') return;
  try {
    const snapshot = await ctx.sessions.dispatch(state.session.snapshot.id, { type: 'advance' });
    setSnapshot(snapshot);
  } catch (error) {
    state.error = error instanceof Error ? error.message : String(error);
    render();
  }
}

async function replayAudioEpisode(): Promise<void> {
  if (!ctx || !state.session) return;
  const episodeId = state.session.listeningView?.episodeId;
  if (!episodeId) return;
  const kind = state.session.kind;
  const activityType = kind === 'speak' ? 'speak' : 'listen';
  const snapshot = await ctx.sessions.start({
    moduleId: INDONESIAN_MODULE_ID,
    activityType,
    input: { episodeId }
  });
  openSession(snapshot, kind === 'speak' ? 'speak' : 'listen');
}

async function pauseSession(): Promise<void> {
  state.session = null;
  state.screen = 'home';
  listenPlayer?.stop();
  stopLessonAudio();
  state.notice = '已经停在这里。想回来时，今天页会给你一个继续的入口。';
  await refreshHome();
}

async function discardSession(): Promise<void> {
  if (!ctx || !state.session) return;
  if (!window.confirm('丢弃本次学习？不会扣除已经完成的内容，也不会制造任务债。')) return;
  await ctx.sessions.discard(state.session.snapshot.id);
  state.session = null;
  state.screen = 'home';
  listenPlayer?.stop();
  stopLessonAudio();
  state.notice = '本次已经丢弃，没有产生债务。';
  await refreshHome();
}

async function goHome(): Promise<void> {
  if (state.screen === 'session' && state.session?.snapshot.status === 'active') {
    await pauseSession();
    return;
  }
  state.session = null;
  state.screen = 'home';
  listenPlayer?.stop();
  stopLessonAudio();
  state.notice = '';
  await refreshHome();
}

async function goData(): Promise<void> {
  if (state.screen === 'session' && state.session?.snapshot.status === 'active') {
    await pauseSession();
  }
  state.screen = 'data';
  state.notice = '';
  await loadStats();
}

async function run(action: () => Promise<void>): Promise<void> {
  if (state.busy) return;
  state.busy = true;
  state.error = '';
  try {
    await action();
  } catch (error) {
    state.error = error instanceof Error ? error.message : String(error);
  } finally {
    state.busy = false;
    render();
  }
}

function speak(text: string, voice: 'female' | 'male' = 'female'): void {
  if (!text.trim()) return;
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  if (playLessonAudio(text, voice)) return;
  if (!('speechSynthesis' in window)) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'id-ID';
  utterance.rate = 0.92;
  const browserVoice = window.speechSynthesis
    .getVoices()
    .find((candidate) => candidate.lang.toLowerCase().startsWith('id'));
  if (browserVoice) utterance.voice = browserVoice;
  window.speechSynthesis.speak(utterance);
}

function speakButton(text: string, label = '听', voice: 'female' | 'male' = 'female'): string {
  return `<button class="speak-btn" type="button" data-action="speak" data-text="${esc(text)}" data-voice="${voice}" aria-label="朗读：${esc(text)}">${label}</button>`;
}

function typeLabel(type: CommonTask['type']): string {
  switch (type) {
    case 'listen':
      return '听';
    case 'choose':
      return '选';
    case 'build':
      return '组句';
    case 'respond':
      return '回应';
    case 'type':
    default:
      return '写';
  }
}

function candidateLabel(candidate: PlanCandidate): string {
  if (candidate.kind === 'listen') return candidate.sessionId ? '继续听' : '开始听';
  if (candidate.kind === 'speak') return candidate.sessionId ? '继续开口' : '开始开口';
  if (candidate.sessionId) return '继续这一小步';
  if (candidate.kind === 'review') return '开始复习';
  if (candidate.kind === 'lesson') return '开始这一课';
  return '开始';
}

function renderHeader(): string {
  return `
    <header class="topbar">
      <button class="brand" type="button" data-action="go-home" aria-label="回到今天">
        <span class="brand-mark">Life OS</span>
        <span class="brand-sub">低精力个人生命操作系统</span>
      </button>
      <nav class="nav" aria-label="主导航">
        <button class="nav-btn ${state.screen === 'home' ? 'is-active' : ''}" type="button" data-action="go-home">今天</button>
        <button class="nav-btn ${state.screen === 'data' ? 'is-active' : ''}" type="button" data-action="go-data">数据</button>
      </nav>
    </header>
  `;
}

function renderHome(): string {
  const plan = state.plan;
  const primary = plan?.primary ?? null;
  const alternatives = plan?.alternatives ?? [];
  const energyOptions: Array<{ value: EnergyLevel; label: string }> = [
    { value: 'low', label: '低精力' },
    { value: 'medium', label: '还可以' },
    { value: 'high', label: '有余力' }
  ];
  const planBody = primary
    ? `
      <div class="plan-card" data-testid="plan-card">
        <div class="plan-kicker">${primary.kind === 'listen' ? '今天先听' : primary.kind === 'speak' ? '想开口时' : '给你的建议'}</div>
        <h2 class="plan-title">${esc(primary.title)}</h2>
        <p class="plan-reason">${esc(primary.reason)}</p>
        <div class="plan-meta">
          <span>约 ${esc(formatMinutes(primary.minutes))}</span>
          <span>力气 ${primary.effort}/5</span>
          ${primary.kind === 'listen' || primary.kind === 'speak' ? '<span>不用看屏幕</span>' : ''}
          ${primary.kind === 'speak' ? '<span>不评分</span>' : ''}
          ${primary.sessionId ? '<span>上次停在这里</span>' : ''}
        </div>
        <button class="primary-action" type="button" data-action="start-candidate" data-candidate="primary" data-testid="start-primary">
          ${esc(candidateLabel(primary))}
        </button>
      </div>
    `
    : `
      <div class="plan-card plan-card--empty" data-testid="plan-card">
        <div class="plan-kicker">现在</div>
        <h2 class="plan-title">没有必须完成的事</h2>
        <p class="plan-reason">${esc(plan?.message ?? '休息也不是落后。')}</p>
        <button class="secondary-action" type="button" data-action="rest">好，先这样</button>
      </div>
    `;
  const alternativeHtml = alternatives.length > 0
    ? `
      <div class="alternatives">
        <p class="section-label">其他可选 · 不做也没关系</p>
        ${alternatives
          .map(
            (candidate, index) => `
              <button class="alternative" type="button" data-action="start-candidate" data-candidate-index="${index}">
                <span>${esc(candidate.title)}</span>
                <small>${esc(formatMinutes(candidate.minutes))}</small>
              </button>
            `
          )
          .join('')}
      </div>
    `
    : '';
  return `
    <main class="home">
      ${state.notice ? `<div class="notice" role="status">${esc(state.notice)}</div>` : ''}
      ${state.error ? `<div class="error-banner" role="alert">${esc(state.error)}</div>` : ''}
      <section class="hero">
        <p class="eyebrow">今天 · ${esc(todayLabel())}</p>
        <h1>戴上耳机，听一小段</h1>
        <p class="hero-copy">不用看，不用回答。躺着、闭眼也可以。想停就停，位置会留在原处，不会变成任务债。</p>
      </section>
      <section class="energy-picker" aria-label="现在的力气">
        <span class="section-label">现在有多少力气</span>
        <div class="segmented">
          ${energyOptions
            .map(
              (option) => `
                <button class="segmented-btn ${state.energy === option.value ? 'is-active' : ''}" type="button" data-action="energy" data-energy="${option.value}">
                  ${option.label}
                </button>
              `
            )
            .join('')}
        </div>
      </section>
      ${planBody}
      ${alternativeHtml}
      <section class="stats-grid" aria-label="进度">
        <div class="stat"><strong>${state.stats.listeningCompleted}/${state.stats.listeningTotal}</strong><span>听完（可以重复）</span></div>
        <div class="stat"><strong>${state.stats.completed}/${state.stats.totalLessons}</strong><span>可选读写课程</span></div>
        <div class="stat"><strong>${state.stats.due}</strong><span>可选到期词句</span></div>
      </section>
      <p class="footnote">不记连续天数，不追任务债。休息不是失败。</p>
    </main>
  `;
}

function renderDialogue(content: LessonContentView): string {
  return content.dialogue
    .map(
      (line) => `
        <div class="dialogue-line">
          <div class="dialogue-speaker">${esc(line.speaker)} <span>${esc(line.role)}</span></div>
          <div class="dialogue-idn">${esc(line.idn)} ${speakButton(line.idn, '听', line.voice)}</div>
          <div class="dialogue-zh">${esc(line.zh)}</div>
        </div>
      `
    )
    .join('');
}

function renderReference(content: LessonContentView): string {
  const vocab = content.vocab
    .map(
      (item) => `
        <div class="vocab-row">
          <div class="vocab-main"><strong>${esc(item.idn)}</strong> ${speakButton(item.idn)}<span>${esc(item.zh)}</span></div>
          ${item.note ? `<small>${esc(item.note)}</small>` : ''}
        </div>
      `
    )
    .join('');
  const patterns = content.patterns
    .map(
      (pattern) => `
        <div class="pattern-card">
          <div class="pattern-label">${esc(pattern.label)}</div>
          <div class="pattern-line"><code>${esc(pattern.pattern)}</code></div>
          <div class="pattern-zh">${esc(pattern.zh)}</div>
          <p>${esc(pattern.explain)}</p>
          ${pattern.examples
            .map(
              (example) => `
                <div class="pattern-example">
                  <span>${esc(example.idn)} ${speakButton(example.idn)}</span>
                  <small>${esc(example.zh)}</small>
                </div>
              `
            )
            .join('')}
        </div>
      `
    )
    .join('');
  return `
    <details class="extra">
      <summary>词汇和句型（需要时再打开）</summary>
      <div class="extra-body">
        <section class="extra-section">
          <h3>这一课的词</h3>
          <div class="vocab-list">${vocab}</div>
        </section>
        <section class="extra-section">
          <h3>可以套用的句型</h3>
          <div class="pattern-list">${patterns}</div>
        </section>
      </div>
    </details>
  `;
}

function renderExtraNotes(content: LessonContentView): string {
  const sections: string[] = [];
  if (content.wordFamily) {
    const family = content.wordFamily;
    sections.push(`
      <section class="extra-section">
        <h3>词族 · ${esc(family.root)} <span>${esc(family.rootZh)}</span></h3>
        <p>${esc(family.intro)}</p>
        ${family.forms
          .map(
            (form) => `
              <div class="family-form">
                <div><strong>${esc(form.form)}</strong> ${speakButton(form.form)}<span>${esc(form.zh)}</span></div>
                <small>${esc(form.process)}</small>
                <p>${esc(form.example)} ${speakButton(form.example)} <span>${esc(form.exampleZh)}</span></p>
              </div>
            `
          )
          .join('')}
      </section>
    `);
  }
  if (content.variants && content.variants.length > 0) {
    sections.push(`
      <section class="extra-section">
        <h3>换个说法</h3>
        ${content.variants
          .map(
            (variant) => `
              <div class="variant-row">
                <div><strong>${esc(variant.label)}</strong> <span>${esc(variant.zh)}</span></div>
                <p>${esc(variant.text)} ${speakButton(variant.text)}</p>
                <small>${esc(variant.note)}</small>
              </div>
            `
          )
          .join('')}
      </section>
    `);
  }
  if (content.streetNote) {
    const note = content.streetNote;
    sections.push(`
      <section class="extra-section">
        <h3>街头笔记</h3>
        <p class="street-spoken">${esc(note.spoken)} ${speakButton(note.spoken)}</p>
        <p>${esc(note.zh)}</p>
        <small>${esc(note.use)}</small>
      </section>
    `);
  }
  if (content.culture) {
    sections.push(`
      <section class="extra-section">
        <h3>在地道里</h3>
        <p>${esc(content.culture)}</p>
      </section>
    `);
  }
  if (content.pronunciation) {
    const pronunciation = content.pronunciation;
    sections.push(`
      <section class="extra-section">
        <h3>${esc(pronunciation.title)}</h3>
        <p>${esc(pronunciation.intro)}</p>
        ${pronunciation.points
          .map(
            (point) => `
              <div class="variant-row">
                <div><strong>${esc(point.spell)}</strong> <span>${esc(point.sound)}</span></div>
                <p>${esc(point.example)} ${speakButton(point.example)} <span>${esc(point.zh)}</span></p>
                <small>${esc(point.note)}</small>
              </div>
            `
          )
          .join('')}
        <small>${esc(pronunciation.eNote)}</small>
      </section>
    `);
  }
  if (sections.length === 0) return '';
  return `
    <details class="extra">
      <summary>词族、变体和街头笔记</summary>
      <div class="extra-body">${sections.join('')}</div>
    </details>
  `;
}

function readLabSelection(frame: LabFrame): string[] {
  return frame.slots.map((slot) => {
    if (slot.fixed !== undefined) return slot.fixed;
    const key = `${frame.id}:${slot.key}`;
    const index = state.labValues[key] ?? 0;
    const options = slot.options ?? [];
    return options[index]?.idn ?? options[0]?.idn ?? '';
  });
}

function readLabTranslation(frame: LabFrame): string {
  let output = frame.zhTemplate;
  for (const slot of frame.slots) {
    if (!slot.options) continue;
    const options = slot.options;
    const key = `${frame.id}:${slot.key}`;
    const index = state.labValues[key] ?? 0;
    output = output.replace(`{${slot.key}}`, options[index]?.zh ?? '');
  }
  return output;
}

function renderLab(lab: Lab): string {
  const frames = (lab.frames ?? [])
    .map((frame) => {
      const sentence = readLabSelection(frame).join(' ');
      const translation = readLabTranslation(frame);
      const slots = frame.slots
        .map((slot) => {
          if (slot.fixed !== undefined) {
            return `<span class="lab-fixed">${esc(slot.fixed)}</span>`;
          }
          const key = `${frame.id}:${slot.key}`;
          const selected = state.labValues[key] ?? 0;
          const options = slot.options ?? [];
          return `
            <span class="lab-group">
              <span class="lab-label">${esc(slot.label)}</span>
              ${options
                .map(
                  (option, index) => `
                    <button class="lab-option ${selected === index ? 'is-selected' : ''}" type="button" data-action="lab-option" data-frame="${esc(frame.id)}" data-slot="${esc(slot.key)}" data-index="${index}">
                      ${esc(option.idn)}
                    </button>
                  `
                )
                .join('')}
            </span>
          `;
        })
        .join('<span class="lab-plus">+</span>');
      return `
        <div class="lab-frame">
          <div class="lab-slots">${slots}</div>
          <div class="lab-result">
            <span class="lab-result-idn">${esc(sentence)} ${speakButton(sentence)}</span>
            <span class="lab-result-zh">${esc(translation)}</span>
          </div>
        </div>
      `;
    })
    .join('');
  return `
    <div class="reading-block">
      <div class="block-heading">
        <p class="eyebrow">${esc(lab.kind === 'slots' ? '拼一拼' : '实验室')}</p>
        <h2>${esc(lab.title)}</h2>
        <p>${esc(lab.note ?? '')}</p>
      </div>
      ${frames}
    </div>
  `;
}

function renderReadStep(view: LessonSessionView): string {
  const content = view.content;
  const step = view.step?.id;
  if (step === 'arrive') {
    return `
      <div class="reading-block">
        <div class="block-heading">
          <p class="eyebrow">${esc(view.place)} · ${esc(view.placeZh)}</p>
          <h2>${esc(view.title)}</h2>
          <p class="title-zh">${esc(view.titleZh)}</p>
          <p class="subtitle">${esc(content.subtitle)}</p>
        </div>
        <div class="hook">
          <div class="hook-idn">${esc(content.hook.idn)} ${speakButton(content.hook.idn)}</div>
          <div class="hook-zh">${esc(content.hook.zh)}</div>
        </div>
        <div class="can-do">
          <p class="section-label">这一课，你会能</p>
          <ul>${content.canDo.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
        </div>
        <div class="dialogue">
          <p class="section-label">先听一遍，不用全懂</p>
          ${renderDialogue(content)}
        </div>
        ${renderReference(content)}
      </div>
    `;
  }
  if (step === 'bongkar') {
    const bongkar = content.bongkar;
    return `
      <div class="reading-block">
        <div class="block-heading">
          <p class="eyebrow">拆开看</p>
          <h2>这句话是怎么长的</h2>
        </div>
        <div class="sentence-card">
          <div class="sentence-idn">${esc(bongkar.sentence)} ${speakButton(bongkar.sentence)}</div>
          <div class="sentence-zh">${esc(bongkar.zh)}</div>
        </div>
        <div class="blocks">
          ${bongkar.blocks
            .map(
              (block) => `
                <div class="word-block">
                  <strong>${esc(block.text)}</strong>
                  <span>${esc(block.roleZh)}</span>
                </div>
              `
            )
            .join('')}
        </div>
        <p class="explain">${esc(bongkar.why)}</p>
        ${renderExtraNotes(content)}
      </div>
    `;
  }
  if (step === 'lab') {
    return renderLab(content.lab);
  }
  return '';
}

function renderChoices(task: CommonTask, feedback: CommonFeedback | null): string {
  return `
    <div class="choices">
      ${(task.choices ?? [])
        .map(
          (choice: { text: string; zh?: string; audio?: string }, index: number) => `
            <button class="choice-btn" type="button" data-action="choice" data-choice-index="${index}" ${feedback ? 'disabled' : ''}>
              <span>${esc(choice.text)}</span>
              ${choice.zh ? `<small>${esc(choice.zh)}</small>` : ''}
            </button>
          `
        )
        .join('')}
    </div>
  `;
}

function renderBuild(task: CommonTask, feedback: CommonFeedback | null): string {
  const selected = state.buildSelected.map((index) => state.buildTokens[index]).filter(Boolean);
  const pool = state.buildTokens
    .map((token, index) => ({ token, index }))
    .filter((item) => !state.buildSelected.includes(item.index));
  return `
    <div class="build-area">
      <div class="build-selected">
        ${selected.length > 0
          ? selected
              .map(
                (token, position) => `
                  <button class="token token--selected" type="button" data-action="build-remove" data-selected-position="${position}" ${feedback ? 'disabled' : ''}>
                    ${esc(token)} <span aria-hidden="true">×</span>
                  </button>
                `
              )
              .join('')
          : '<span class="build-placeholder">点下面的词块，按顺序排成一句话。</span>'}
      </div>
      <div class="build-pool">
        ${pool
          .map(
            (item) => `
              <button class="token" type="button" data-action="build-add" data-token-index="${item.index}" ${feedback ? 'disabled' : ''}>
                ${esc(item.token)}
              </button>
            `
          )
          .join('')}
      </div>
      <button class="text-btn" type="button" data-action="build-clear" ${feedback ? 'disabled' : ''}>清空重排</button>
      <button class="primary-action primary-action--small" type="button" data-action="submit" ${feedback || selected.length === 0 ? 'disabled' : ''}>
        提交
      </button>
    </div>
  `;
}

function renderTask(task: CommonTask, feedback: CommonFeedback | null, canSkip: boolean): string {
  const isChoice = task.type === 'choose' || task.type === 'listen';
  const isBuild = task.type === 'build';
  const audio = task.audio
    ? `
      <div class="audio-row">
        ${speakButton(task.audio, '播放', task.voice)}
        <button class="text-btn" type="button" data-action="toggle-audio-text">${state.showAudioText ? '收起文本' : '看文本'}</button>
        ${state.showAudioText ? `<span class="audio-text">${esc(task.audio)}</span>` : ''}
      </div>
    `
    : '';
  const input = !isChoice && !isBuild
    ? `
      <div class="answer-row">
        <input
          class="answer-input"
          data-task-input
          type="text"
          autocomplete="off"
          autocapitalize="sentences"
          spellcheck="false"
          placeholder="${task.numeric ? '写数字或价格…' : '用印尼语写下来…'}"
          value="${esc(state.taskInput)}"
          ${feedback ? 'disabled' : ''}
        />
        <button class="primary-action primary-action--small" type="button" data-action="submit" ${feedback || !state.taskInput.trim() ? 'disabled' : ''}>
          提交
        </button>
      </div>
    `
    : '';
  const body = isChoice
    ? renderChoices(task, feedback)
    : isBuild
      ? renderBuild(task, feedback)
      : input;
  const hint = task.hint
    ? state.hintShown
      ? `<div class="hint-box"><strong>提示</strong><p>${esc(task.hint)}</p></div>`
      : `<button class="text-btn" type="button" data-action="hint">给我一点提示</button>`
    : '';
  return `
    <div class="task-card" data-task-id="${esc(task.id)}">
      <div class="task-meta">
        <span class="task-type">${typeLabel(task.type)}</span>
        ${task.gate ? '<span class="task-gate">出门条</span>' : ''}
        ${task.scenario ? `<span class="task-scenario">${esc(task.scenario)}</span>` : ''}
      </div>
      <h2 class="task-prompt">${esc(task.prompt)}</h2>
      ${audio}
      ${body}
      ${hint}
      ${feedback ? renderFeedback(feedback, task.gate) : ''}
      ${!feedback && canSkip
        ? '<div class="task-skip-row"><button class="text-btn" type="button" data-action="skip">先跳过这题</button></div>'
        : ''}
    </div>
  `;
}

function renderFeedback(feedback: CommonFeedback, gate: boolean): string {
  if (feedback.correct) {
    return `
      <div class="feedback feedback--correct" data-testid="feedback" data-correct="true">
        <strong>对了</strong>
        <p>${esc(feedback.why)}</p>
        <p class="accepted">可以这样说：${feedback.accepted.slice(0, 4).map((answer) => esc(answer)).join(' / ')}</p>
        <button class="primary-action primary-action--small" type="button" data-action="advance">继续</button>
      </div>
    `;
  }
  return `
    <div class="feedback feedback--wrong" data-testid="feedback" data-correct="false">
      <strong>还差一点</strong>
      <p>${esc(feedback.why)}</p>
      ${feedback.hint ? `<p class="accepted">提示：${esc(feedback.hint)}</p>` : ''}
      <div class="feedback-actions">
        <button class="secondary-action secondary-action--small" type="button" data-action="retry">再试一次</button>
        ${!gate ? '<button class="text-btn" type="button" data-action="advance">先这样，继续</button>' : ''}
      </div>
    </div>
  `;
}

function renderListening(): string {
  const session = state.session;
  if (!session?.listeningView) return '';
  const view = session.listeningView;
  const cue = view.cue;
  const player = listenPlayer?.getState();
  const episodeNumber = view.episodeIndex + 1;
  const playerError = player?.error ?? '';
  const isSpeaking = session.kind === 'speak';

  if (view.completed || !cue) {
    return `
      <main class="session listening-session" data-testid="listen-complete" data-kind="${session.kind}">
        ${state.error ? `<div class="error-banner" role="alert">${esc(state.error)}</div>` : ''}
        <div class="listen-complete">
          <p class="eyebrow">第 ${episodeNumber} ${isSpeaking ? '组' : '听'} · ${esc(view.titleZh)}</p>
          <h1>${isSpeaking ? '今天开口到这里' : '今天听到了这里'}</h1>
          <p>${isSpeaking ? '没有评分，也没有对错。想再说一遍就再来，不想说就去休息。' : '不需要答题，也不需要打卡。想再听一遍就再听，不想听就去休息。'}</p>
          <div class="listen-complete-actions">
            <button class="primary-action" type="button" data-action="listen-replay-episode">${isSpeaking ? '再开口一遍' : '再听一遍'}</button>
            <button class="secondary-action" type="button" data-action="go-home">回到今天</button>
          </div>
        </div>
      </main>
    `;
  }

  const textBlock = state.showListenText
    ? `
      <div class="listen-text" data-testid="listen-text">
        ${cue.speaker ? `<div class="listen-speaker">${esc(cue.speaker)}</div>` : ''}
        <p class="${cue.lang === 'zh' ? 'listen-zh' : 'listen-idn'}">${esc(cue.text)}</p>
        ${cue.lang === 'id' && cue.zh ? `<p class="listen-zh">${esc(cue.zh)}</p>` : ''}
      </div>
    `
    : `<p class="listen-hint">文字收着。${isSpeaking ? '先听，再照着说；想核对时再点开。' : '听不清就重听，想核对时再点开。'}</p>`;

  return `
    <main class="session listening-session" data-testid="listen-screen" data-kind="${session.kind}">
      ${state.error ? `<div class="error-banner" role="alert">${esc(state.error)}</div>` : ''}
      ${playerError ? `<div class="error-banner" role="alert">${esc(playerError)}</div>` : ''}
      <div class="session-top">
        <button class="back-btn" type="button" data-action="pause">先到这里</button>
        <span class="session-kind">${isSpeaking ? '可选开口' : view.optional ? '应急听' : '躺着听'}</span>
      </div>
      <div class="listen-heading">
        <p class="eyebrow">第 ${episodeNumber} ${isSpeaking ? '组' : '听'} · 共 ${view.episodeTotal} ${isSpeaking ? '组' : '听'}</p>
        <h1>${esc(view.title)}</h1>
        <p class="title-zh">${esc(view.titleZh)}</p>
        <p class="listen-aim">${esc(view.aim)}</p>
      </div>
      <div class="listen-now">
        <div class="progress-row">
          <span>${esc(cue.sectionTitleZh)}</span>
          <span>第 ${cue.index + 1} / ${view.cueTotal} ${isSpeaking ? '步' : '段'}</span>
        </div>
        <div class="progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${view.cueTotal > 0 ? Math.round((view.playedCues / view.cueTotal) * 100) : 0}">
          <div class="progress-fill" style="width: ${view.cueTotal > 0 ? Math.round((view.playedCues / view.cueTotal) * 100) : 0}%"></div>
        </div>
        <p class="listen-live">${player?.autoPlay ? '正在播放' : '已暂停'}。${isSpeaking ? '听到提示后，在停顿里开口；不评分。' : '不用看，不用回答。'}</p>
      </div>
      <div class="listen-controls">
        <button class="primary-action listen-toggle" type="button" data-action="listen-toggle" data-testid="listen-play">
          ${player?.autoPlay ? '暂停' : '播放'}
        </button>
        <button class="secondary-action" type="button" data-action="listen-replay">重听这段</button>
        <button class="secondary-action" type="button" data-action="listen-next" data-testid="listen-next">下一段</button>
      </div>
      <div class="listen-text-toggle">
        <button class="text-btn" type="button" data-action="listen-text-toggle">${state.showListenText ? '收起文字' : '看文字'}</button>
      </div>
      ${textBlock}
      <p class="listen-note">${isSpeaking ? '可以在停顿里说，也可以只听。想停就停，位置会留在这一步。' : '不用回答，不用记住。想停就停，位置会留在这一段。'}</p>
      <div class="session-footer">
        <button class="text-btn" type="button" data-action="discard">丢弃本次</button>
      </div>
    </main>
  `;
}

function renderSession(): string {
  if (!state.session) return '';
  const session = state.session;
  if (session.kind === 'listen' || session.kind === 'speak') return renderListening();
  if (isCompleted()) {
    const title = session.kind === 'lesson' ? session.lessonView?.titleZh ?? '这一课' : '到期复习';
    return `
      <main class="session">
        <div class="completion" data-testid="completion">
          <p class="eyebrow">${session.kind === 'lesson' ? '这一课结束了' : '复习结束了'}</p>
          <h1>${esc(title)} 完成</h1>
          <p>今天到这里就很好。进度已经保存；你可以休息，也可以以后再回来。</p>
          <button class="primary-action" type="button" data-action="go-home">回到今天</button>
        </div>
      </main>
    `;
  }
  const lessonView = session.kind === 'lesson' ? session.lessonView : undefined;
  const reviewView = session.kind === 'review' ? session.reviewView : undefined;
  const task = currentTask();
  const feedback = currentFeedback();
  const stageLabel = session.kind === 'lesson' ? lessonView?.stageLabel ?? '学习' : '到期复习';
  const progressPercent = session.kind === 'lesson'
    ? lessonView?.progressPercent ?? 0
    : reviewView
      ? Math.round((reviewView.index / Math.max(1, reviewView.total)) * 100)
      : 0;
  const reviewProgress = reviewView
    ? `${reviewView.index}/${reviewView.total}`
    : '';
  const heading = session.kind === 'lesson'
    ? `
      <p class="eyebrow">${esc(lessonView?.place ?? '场景')} · ${esc(lessonView?.placeZh ?? '')}</p>
      <h1>${esc(lessonView?.title ?? '课程')} ${session.kind === 'lesson' ? speakButton(lessonView?.title ?? '', '听') : ''}</h1>
      <p class="title-zh">${esc(lessonView?.titleZh ?? '')}</p>
    `
    : `
      <p class="eyebrow">把学过的内容再捡起来</p>
      <h1>到期复习</h1>
      <p class="title-zh">只是回忆，不计连续天数。</p>
    `;
  const readStep = session.kind === 'lesson' && lessonView?.step
    ? lessonView.step.kind !== 'task'
      ? renderReadStep(lessonView)
      : ''
    : '';
  const canSkipTask = session.kind === 'lesson' && Boolean(lessonView?.canSkip) && !feedback;
  const taskBody = task ? renderTask(task, feedback, canSkipTask) : readStep;
  const advanceLabel = session.kind === 'lesson' && lessonView?.step?.id === 'lab'
    ? '进入耳朵'
    : session.kind === 'lesson' && lessonView?.step?.id === 'bongkar'
      ? '进入实验室'
      : session.kind === 'lesson' && lessonView?.step?.id === 'arrive'
        ? '继续拆句'
        : '继续';
  return `
    <main class="session">
      ${state.error ? `<div class="error-banner" role="alert">${esc(state.error)}</div>` : ''}
      <div class="session-top">
        <button class="back-btn" type="button" data-action="pause">先到这里</button>
        <span class="session-kind">${session.kind === 'lesson' ? '课程' : '复习'}</span>
      </div>
      <div class="session-heading">${heading}</div>
      <div class="progress-row">
        <span>${esc(stageLabel)}</span>
        <span>${session.kind === 'lesson' ? `${lessonView?.stepIndex ?? 0}/${lessonView?.stepCount ?? 0}` : reviewProgress}</span>
      </div>
      <div class="progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progressPercent}">
        <div class="progress-fill" style="width: ${progressPercent}%"></div>
      </div>
      ${taskBody}
      ${!task && readStep ? `<button class="primary-action" type="button" data-action="advance">${advanceLabel}</button>` : ''}
      ${task && !feedback && task.type !== 'choose' && task.type !== 'listen' && task.type !== 'build' ? '' : ''}
      <div class="session-footer">
        <button class="text-btn" type="button" data-action="discard">丢弃本次</button>
      </div>
    </main>
  `;
}

function renderData(): string {
  return `
    <main class="data-page">
      ${state.notice ? `<div class="notice" role="status">${esc(state.notice)}</div>` : ''}
      ${state.error ? `<div class="error-banner" role="alert">${esc(state.error)}</div>` : ''}
      <section class="hero hero--compact">
        <p class="eyebrow">数据</p>
        <h1>你的东西，放在你自己能看懂的地方</h1>
        <p class="hero-copy">学习数据保存在这台设备的浏览器里。导出是一份可读的 JSON，不绑定界面或数据库；以后换 UI、换算法，历史仍然能带走。</p>
      </section>
      <section class="data-card">
        <div class="data-row"><span>存储方式</span><strong>${esc(state.storageMode)}</strong></div>
        <div class="data-row"><span>听完的听</span><strong>${state.stats.listeningCompleted}/${state.stats.listeningTotal}</strong></div>
        <div class="data-row"><span>开口过的组（可选）</span><strong>${state.stats.speakingCompleted}/${state.stats.speakingTotal}</strong></div>
        <div class="data-row"><span>完成课程</span><strong>${state.stats.completed}/${state.stats.totalLessons}</strong></div>
        <div class="data-row"><span>学习证据</span><strong>${state.stats.evidence} 条</strong></div>
        <div class="data-row"><span>记忆投影</span><strong>${state.stats.memory} 项</strong></div>
        <div class="data-row"><span>未完成会话</span><strong>${state.stats.activeSessions} 个</strong></div>
      </section>
      <section class="data-actions">
        <h2>导出</h2>
        <p>导出一份完整备份。里面按模块分区保存，未知分区也会原样保留。</p>
        <button class="primary-action" type="button" data-action="export">导出 lifeos.bundle</button>
      </section>
      <section class="data-actions">
        <h2>导入</h2>
        <p>导入默认合并；只有明确选择“替换”时才会清空现有数据。替换前请先导出备份。</p>
        <div class="import-modes">
          <label><input type="radio" name="import-mode" data-action="import-mode" value="merge" ${state.importMode === 'merge' ? 'checked' : ''} /> 合并（推荐）</label>
          <label><input type="radio" name="import-mode" data-action="import-mode" value="replace" ${state.importMode === 'replace' ? 'checked' : ''} /> 替换（会清空现有数据）</label>
        </div>
        <input class="file-input" type="file" accept="application/json,.json" data-import-file />
        ${state.importMessage ? `<div class="import-message" role="status">${esc(state.importMessage)}</div>` : ''}
      </section>
      <p class="footnote"><a href="audio-samples/">试听三种语音方案样本</a></p>
      <p class="footnote">旧站 https://xwdeshenghuo.github.io/lifelong-learning/ 保持原状，不会被本站覆盖。</p>
    </main>
  `;
}

function render(): void {
  if (!app) return;
  app.dataset.screen = state.screen;
  const body = state.screen === 'home'
    ? renderHome()
    : state.screen === 'data'
      ? renderData()
      : renderSession();
  app.innerHTML = `${renderHeader()}${body}<footer class="page-footer">Life OS · 低精力优先 · 数据可携带</footer>`;
}

function readTextFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'));
    reader.readAsText(file);
  });
}

async function exportBundle(): Promise<void> {
  if (!ctx) return;
  const bundle = await ctx.bundle.exportBundle();
  const text = JSON.stringify(bundle, null, 2);
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `lifeos-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  state.importMessage = `已导出 ${bundle.partitions.length} 个分区、${bundle.partitions.reduce((total, partition) => total + partition.records.length, 0)} 条记录。`;
}

async function importFile(file: File): Promise<void> {
  if (!ctx) return;
  const raw = await readTextFile(file);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('文件不是合法的 JSON，可能不是 lifeos.bundle。');
  }
  if (
    state.importMode === 'replace' &&
    !window.confirm('替换会清空这台设备现有的全部 Life OS 数据，并且不能撤销。确定继续？')
  ) {
    return;
  }
  const report = await ctx.bundle.importBundle(parsed, { mode: state.importMode });
  state.importMessage = `导入完成（${report.mode}）：${report.imported} 条记录。${report.warnings.length > 0 ? `警告 ${report.warnings.length} 条：${report.warnings.join('；')}` : '没有警告。'}`;
  state.session = null;
  await refreshHome();
}

function bindEvents(): void {
  if (!app) return;
  app.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    if (!action) return;

    if (action === 'go-home') {
      void run(goHome);
      return;
    }
    if (action === 'go-data') {
      void run(goData);
      return;
    }
    if (action === 'energy') {
      const energy = target.dataset.energy as EnergyLevel | undefined;
      if (!energy || !['low', 'medium', 'high'].includes(energy)) return;
      state.energy = energy;
      void run(refreshHome);
      return;
    }
    if (action === 'start-candidate') {
      const candidate = target.dataset.candidate === 'primary'
        ? state.plan?.primary
        : state.plan?.alternatives[Number(target.dataset.candidateIndex ?? -1)];
      if (candidate) void run(() => startCandidate(candidate));
      return;
    }
    if (action === 'rest') {
      state.notice = '好，先这样。今天已经够了。';
      render();
      return;
    }
    if (action === 'listen-toggle') {
      if (listenPlayer?.getState().autoPlay) listenPlayer.pause();
      else listenPlayer?.play();
      return;
    }
    if (action === 'listen-replay') {
      listenPlayer?.replay();
      return;
    }
    if (action === 'listen-next') {
      void listenPlayer?.next();
      return;
    }
    if (action === 'listen-text-toggle') {
      state.showListenText = !state.showListenText;
      render();
      return;
    }
    if (action === 'listen-replay-episode') {
      void run(replayAudioEpisode);
      return;
    }
    if (action === 'pause') {
      void run(pauseSession);
      return;
    }
    if (action === 'discard') {
      void run(discardSession);
      return;
    }
    if (action === 'speak') {
      const voice = target.dataset.voice === 'male' ? 'male' : 'female';
      speak(target.dataset.text ?? '', voice);
      return;
    }
    if (action === 'hint') {
      state.hintShown = true;
      state.hintUsed = true;
      render();
      return;
    }
    if (action === 'toggle-audio-text') {
      state.showAudioText = !state.showAudioText;
      render();
      return;
    }
    if (action === 'lab-option') {
      const frame = target.dataset.frame;
      const slot = target.dataset.slot;
      const index = Number(target.dataset.index ?? 0);
      if (frame && slot) state.labValues[`${frame}:${slot}`] = index;
      render();
      return;
    }
    if (action === 'choice') {
      const task = currentTask();
      const choice = task?.choices?.[Number(target.dataset.choiceIndex ?? -1)];
      if (choice) void run(() => submitTask({ kind: 'choice', value: choice.text }));
      return;
    }
    if (action === 'build-add') {
      const index = Number(target.dataset.tokenIndex ?? -1);
      if (index >= 0 && !state.buildSelected.includes(index)) state.buildSelected.push(index);
      render();
      return;
    }
    if (action === 'build-remove') {
      const position = Number(target.dataset.selectedPosition ?? -1);
      if (position >= 0) state.buildSelected.splice(position, 1);
      render();
      return;
    }
    if (action === 'build-clear') {
      state.buildSelected = [];
      render();
      return;
    }
    if (action === 'submit') {
      const task = currentTask();
      if (!task) return;
      if (task.type === 'build') {
        if (state.buildSelected.length === 0) return;
        void run(() => submitTask({
          kind: 'tokens',
          value: state.buildSelected.map((index) => state.buildTokens[index] ?? '').filter(Boolean)
        }));
      } else {
        if (!state.taskInput.trim()) return;
        void run(() => submitTask({ kind: task.numeric ? 'number' : 'text', value: state.taskInput }));
      }
      return;
    }
    if (action === 'advance') {
      void run(() => dispatchSession({ type: 'advance' }));
      return;
    }
    if (action === 'retry') {
      void run(() => dispatchSession({ type: 'retry' }));
      return;
    }
    if (action === 'skip') {
      void run(() => dispatchSession({ type: 'skip' }));
      return;
    }
    if (action === 'export') {
      void run(exportBundle);
      return;
    }
  });

  app.addEventListener('input', (event) => {
    const target = event.target as HTMLInputElement | null;
    if (!target?.matches('[data-task-input]')) return;
    state.taskInput = target.value;
    const submit = target
      .closest('.answer-row')
      ?.querySelector<HTMLButtonElement>('[data-action="submit"]');
    if (submit) submit.disabled = target.value.trim().length === 0;
  });

  app.addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement | null;
    if (!target) return;
    if (target.matches('[data-action="import-mode"]')) {
      state.importMode = target.value === 'replace' ? 'replace' : 'merge';
      return;
    }
    if (target.matches('[data-import-file]')) {
      const file = target.files?.[0];
      if (file) void run(() => importFile(file));
    }
  });

  app.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement | null;
    if (event.key === 'Enter' && target?.matches('[data-task-input]')) {
      event.preventDefault();
      const task = currentTask();
      if (!task || !state.taskInput.trim()) return;
      void run(() => submitTask({
        kind: task.numeric ? 'number' : 'text',
        value: state.taskInput
      }));
    }
  });
}

bindEvents();
void boot().catch((error) => {
  if (!app) return;
  app.innerHTML = `
    <main class="boot-error">
      <p class="eyebrow">Life OS</p>
      <h1>本地数据暂时打不开</h1>
      <p>${esc(error instanceof Error ? error.message : String(error))}</p>
      <button class="primary-action" type="button" onclick="location.reload()">再试一次</button>
    </main>
  `;
});
