import { chromium, type Page } from 'playwright-core';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { INDONESIAN_COURSE_PACK } from '@lifeos/module-indonesian';
import type { Task } from '@lifeos/learning';

const BASE_URL = process.env.LIFEOS_URL ?? 'http://127.0.0.1:4173/';
const CHROME =
  process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ARTIFACTS = path.resolve(process.cwd(), 'artifacts', 'browser');

const tasks = new Map<string, Task>();
for (const lesson of INDONESIAN_COURSE_PACK.lessons) {
  for (const task of [...lesson.ear, ...lesson.produce, ...lesson.transfer, ...lesson.exit]) {
    tasks.set(task.id, task);
  }
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[.,!?]/g, '').trim();
}

function buildTokens(task: Task): string[] {
  const words = normalize(task.answer[0]).split(/\s+/).filter(Boolean);
  const remaining = (task.tokens ?? []).map((token) => ({ raw: token, norm: normalize(token) }));
  return words.map((word) => {
    const index = remaining.findIndex((token) => token.norm === word);
    if (index < 0) throw new Error(`Build task ${task.id} cannot place word: ${word}`);
    const [token] = remaining.splice(index, 1);
    return token.raw;
  });
}

async function waitForScreen(page: Page, screen: string): Promise<void> {
  await page.waitForFunction(
    (expected) => document.querySelector('#app')?.getAttribute('data-screen') === expected,
    screen
  );
}

async function assertNoOverflow(page: Page, label: string): Promise<void> {
  const result = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  }));
  if (result.scrollWidth > result.innerWidth + 1) {
    throw new Error(`Horizontal overflow (${label}): ${result.scrollWidth} > ${result.innerWidth}`);
  }
}

async function primaryTitle(page: Page): Promise<string> {
  await page.waitForSelector('[data-testid="plan-card"]');
  return (await page.locator('.plan-title').innerText()).trim();
}

async function firstStat(page: Page): Promise<string> {
  return (await page.locator('.stats-grid .stat').first().innerText()).trim();
}

async function submitCorrect(page: Page, task: Task): Promise<void> {
  await page.waitForSelector(`.task-card[data-task-id="${task.id}"]`);
  if (task.type === 'choose' || task.type === 'listen') {
    const correctIndex = (task.choices ?? []).findIndex((choice) => choice.text === task.answer[0]);
    if (correctIndex < 0) throw new Error(`Task ${task.id} has no matching choice`);
    await page.locator('.choice-btn').nth(correctIndex).click();
  } else if (task.type === 'build') {
    for (const token of buildTokens(task)) {
      const pool = page.locator('.build-pool .token');
      const count = await pool.count();
      let clicked = false;
      for (let index = 0; index < count; index += 1) {
        if (normalize(await pool.nth(index).innerText()) === normalize(token)) {
          await pool.nth(index).click();
          clicked = true;
          break;
        }
      }
      if (!clicked) throw new Error(`Task ${task.id} cannot click token: ${token}`);
    }
    await page.locator('.build-area [data-action="submit"]').click();
  } else {
    await page.locator('[data-task-input]').fill(task.answer[0]);
    await page.locator('[data-action="submit"]').click();
  }

  await page.waitForSelector('[data-testid="feedback"]');
  const correct = await page.locator('[data-testid="feedback"]').getAttribute('data-correct');
  if (correct !== 'true') {
    const body = await page.locator('.task-card').innerText();
    throw new Error(`Task ${task.id} did not accept ${JSON.stringify(task.answer[0])}:\n${body}`);
  }
  await page.locator('[data-testid="feedback"] [data-action="advance"]').click();
  await page.waitForSelector('[data-testid="feedback"]', { state: 'detached' });
  await page.waitForFunction(
    () => document.querySelector('.task-card') || document.querySelector('.completion')
  );
}

async function completeReadSteps(page: Page): Promise<void> {
  await page.waitForSelector('button[data-action="advance"]');
  await page.locator('button[data-action="advance"]').click();
  await page.waitForSelector('button[data-action="advance"]:has-text("进入实验室")');
  await page.locator('button[data-action="advance"]').click();
  await page.waitForSelector('button[data-action="advance"]:has-text("进入耳朵")');
  const labOptions = page.locator('.lab-option');
  if ((await labOptions.count()) > 1) await labOptions.nth(1).click();
  await page.locator('button[data-action="advance"]').click();
  await page.waitForSelector('.task-card');
}

async function skipListeningToEnd(page: Page): Promise<void> {
  for (let guard = 0; guard < 50; guard += 1) {
    if ((await page.locator('[data-testid="listen-complete"]').count()) > 0) return;
    const current = await page.locator('.listen-now .progress-row span').nth(1).innerText();
    await page.locator('[data-testid="listen-next"]').click();
    await page.waitForFunction(
      (previous) => {
        if (document.querySelector('[data-testid="listen-complete"]')) return true;
        const spans = document.querySelectorAll('.listen-now .progress-row span');
        return spans[1]?.textContent?.trim() !== previous;
      },
      current
    );
  }
  throw new Error('Listening episode did not complete');
}

async function pauseListeningIfPlaying(page: Page): Promise<void> {
  const label = (await page.locator('[data-testid="listen-play"]').innerText()).trim();
  if (label === '暂停') {
    await page.locator('[data-testid="listen-play"]').click();
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="listen-play"]')?.textContent?.trim() === '播放'
    );
  }
}

async function main(): Promise<void> {
  await mkdir(ARTIFACTS, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--mute-audio']
  });
  try {
    const errors: string[] = [];
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('dialog', (dialog) => void dialog.accept());
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console: ${message.text()}`);
    });
    let audioRequests = 0;
    page.on('request', (request) => {
      if (request.url().includes('/audio/listening/')) audioRequests += 1;
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForScreen(page, 'home');
    await page.waitForSelector('[data-testid="start-primary"]');
    await assertNoOverflow(page, 'home');
    await page.screenshot({ path: path.join(ARTIFACTS, 'home-mobile.png'), fullPage: true });
    const firstTitle = await primaryTitle(page);
    if (!firstTitle.includes('第 1 听')) throw new Error(`Expected list 1, got: ${firstTitle}`);

    await page.locator('[data-testid="start-primary"]').click();
    await waitForScreen(page, 'session');
    await page.waitForSelector('[data-testid="listen-screen"]');
    if ((await page.locator('.task-card').count()) > 0) throw new Error('Listening shows a task card');
    if ((await page.locator('[data-task-input]').count()) > 0) throw new Error('Listening shows a typing input');
    if ((await page.locator('[data-testid="listen-text"]').count()) > 0) throw new Error('Listening text should start hidden');
    await assertNoOverflow(page, 'listening');
    await page.screenshot({ path: path.join(ARTIFACTS, 'listening-mobile.png'), fullPage: true });

    await page.waitForFunction(
      () => {
        const spans = document.querySelectorAll('.listen-now .progress-row span');
        return Boolean(spans[1]?.textContent && !spans[1].textContent.includes('第 1 /'));
      },
      undefined,
      { timeout: 30000 }
    );
    if (audioRequests === 0) throw new Error('No listening audio requests were made');

    await page.locator('[data-testid="listen-play"]').click();
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="listen-play"]')?.textContent?.trim() === '播放'
    );
    await page.locator('[data-testid="listen-play"]').click();
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="listen-play"]')?.textContent?.trim() === '暂停'
    );

    await page.locator('[data-action="listen-text-toggle"]').click();
    await page.waitForSelector('[data-testid="listen-text"]');
    await page.locator('[data-action="listen-text-toggle"]').click();
    await page.waitForSelector('[data-testid="listen-text"]', { state: 'detached' });

    await pauseListeningIfPlaying(page);
    await skipListeningToEnd(page);
    await page.waitForSelector('[data-testid="listen-complete"]');
    await assertNoOverflow(page, 'listening completion');
    await page.screenshot({ path: path.join(ARTIFACTS, 'listening-complete-mobile.png'), fullPage: true });

    await page.locator('[data-action="listen-replay-episode"]').click();
    await page.waitForSelector('[data-testid="listen-screen"]');
    await page.locator('[data-action="discard"]').click();
    await waitForScreen(page, 'home');
    await page.waitForSelector('[data-testid="plan-card"]');
    const secondTitle = await primaryTitle(page);
    if (!secondTitle.includes('第 2 听')) throw new Error(`Expected list 2 after completion, got: ${secondTitle}`);
    const statAfterFirst = await firstStat(page);
    if (!statAfterFirst.includes('1/11')) throw new Error(`Expected 1/11 listening progress, got: ${statAfterFirst}`);

    await page.locator('[data-testid="start-primary"]').click();
    await waitForScreen(page, 'session');
    await page.waitForSelector('[data-testid="listen-screen"]');
    await page.locator('[data-testid="listen-next"]').click();
    await page.waitForFunction(() => {
      const spans = document.querySelectorAll('.listen-now .progress-row span');
      return spans[1]?.textContent?.includes('第 2 /');
    });
    await page.locator('[data-action="pause"]').click();
    await waitForScreen(page, 'home');
    const resumeTitle = await primaryTitle(page);
    if (!resumeTitle.includes('继续听')) throw new Error(`Expected listen resume, got: ${resumeTitle}`);

    await page.reload({ waitUntil: 'networkidle' });
    await waitForScreen(page, 'home');
    await page.waitForSelector('[data-testid="plan-card"]');
    const reloadTitle = await primaryTitle(page);
    if (!reloadTitle.includes('继续听')) throw new Error(`Expected resume after reload, got: ${reloadTitle}`);

    await page.locator('[data-testid="start-primary"]').click();
    await waitForScreen(page, 'session');
    await page.waitForSelector('[data-testid="listen-screen"]');
    const resumedPosition = await page.locator('.listen-now .progress-row span').nth(1).innerText();
    if (!resumedPosition.includes('第 2 /')) {
      throw new Error(`Expected cue 2 after resume, got: ${resumedPosition}`);
    }
    await pauseListeningIfPlaying(page);
    await skipListeningToEnd(page);
    await page.waitForSelector('[data-testid="listen-complete"]');
    await page.locator('[data-testid="listen-complete"] [data-action="go-home"]').click();
    await waitForScreen(page, 'home');
    await page.waitForSelector('[data-testid="plan-card"]');
    const thirdTitle = await primaryTitle(page);
    if (!thirdTitle.includes('第 3 听')) throw new Error(`Expected list 3, got: ${thirdTitle}`);
    const statAfterSecond = await firstStat(page);
    if (!statAfterSecond.includes('2/11')) throw new Error(`Expected 2/11 listening progress, got: ${statAfterSecond}`);

    // After two listening episodes an optional speaking path appears. It has no
    // tasks, no typing, no microphone, and no score.
    const speakingOption = page.locator('.alternative', { hasText: '可选开口' });
    if ((await speakingOption.count()) !== 1) {
      throw new Error('Expected one optional speaking alternative after two listening episodes');
    }
    await speakingOption.click();
    await waitForScreen(page, 'session');
    await page.waitForSelector('[data-testid="listen-screen"][data-kind="speak"]');
    if ((await page.locator('.task-card').count()) > 0) throw new Error('Speaking shows a task card');
    if ((await page.locator('[data-task-input]').count()) > 0) throw new Error('Speaking shows a typing input');
    if ((await page.locator('[data-testid="listen-text"]').count()) > 0) throw new Error('Speaking text should start hidden');
    await pauseListeningIfPlaying(page);
    await skipListeningToEnd(page);
    await page.waitForSelector('[data-testid="listen-complete"][data-kind="speak"]');
    const speakComplete = await page.locator('[data-testid="listen-complete"]').innerText();
    if (!speakComplete.includes('今天开口到这里')) throw new Error('Speaking completion copy is missing');
    await assertNoOverflow(page, 'speaking completion');
    await page.screenshot({ path: path.join(ARTIFACTS, 'speaking-complete-mobile.png'), fullPage: true });
    await page.locator('[data-action="listen-replay-episode"]').click();
    await page.waitForSelector('[data-testid="listen-screen"][data-kind="speak"]');
    await page.locator('[data-action="discard"]').click();
    await waitForScreen(page, 'home');
    await page.waitForSelector('[data-testid="plan-card"]');
    const afterSpeakingTitle = await primaryTitle(page);
    if (!afterSpeakingTitle.includes('第 3 听')) {
      throw new Error(`Listening should stay primary after optional speaking, got: ${afterSpeakingTitle}`);
    }

    // The old task lessons are still reachable, but only as an explicit optional path.
    await page.locator('.alternative', { hasText: '可选读写' }).first().click();
    await waitForScreen(page, 'session');
    await page.waitForSelector('.session-kind');
    await completeReadSteps(page);
    for (let guard = 0; guard < 100; guard += 1) {
      if ((await page.locator('.completion').count()) > 0) break;
      const card = page.locator('.task-card');
      await card.waitFor({ state: 'visible' });
      const taskId = await card.getAttribute('data-task-id');
      const task = taskId ? tasks.get(taskId) : undefined;
      if (!task) throw new Error(`Unknown optional lesson task: ${taskId}`);
      await submitCorrect(page, task);
    }
    await page.locator('.completion').waitFor({ state: 'visible' });
    await page.locator('.completion [data-action="go-home"]').click();
    await waitForScreen(page, 'home');
    await page.waitForSelector('[data-testid="plan-card"]');
    const afterLessonTitle = await primaryTitle(page);
    if (!afterLessonTitle.includes('第 3 听')) throw new Error(`Listening should stay primary, got: ${afterLessonTitle}`);

    await page.locator('.nav-btn', { hasText: '数据' }).click();
    await waitForScreen(page, 'data');
    await page.waitForSelector('[data-action="export"]');
    await assertNoOverflow(page, 'data');
    const listeningRow = await page.locator('.data-row').filter({ hasText: '听完的听' }).innerText();
    if (!listeningRow.includes('2/11')) throw new Error(`Expected 2/11 listening data, got: ${listeningRow}`);
    const lessonRow = await page.locator('.data-row').filter({ hasText: '完成课程' }).innerText();
    if (!lessonRow.includes('1/10')) throw new Error(`Expected 1/10 optional lesson data, got: ${lessonRow}`);
    const speakingRow = await page.locator('.data-row').filter({ hasText: '开口过的组' }).innerText();
    if (!speakingRow.includes('1/3')) throw new Error(`Expected 1/3 speaking data, got: ${speakingRow}`);
    await page.screenshot({ path: path.join(ARTIFACTS, 'data-mobile.png'), fullPage: true });

    const exportPath = path.join(ARTIFACTS, 'lifeos-export.json');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('[data-action="export"]').click()
    ]);
    await download.saveAs(exportPath);
    const bundle = JSON.parse(await readFile(exportPath, 'utf8')) as {
      format: string;
      formatVersion: number;
      partitions: Array<{ id: string; records: unknown[] }>;
    };
    if (bundle.format !== 'lifeos.bundle' || bundle.formatVersion !== 1) {
      throw new Error('Exported file is not a lifeos.bundle v1');
    }
    const listeningPartition = bundle.partitions.find(
      (partition) => partition.id === 'module.indonesian.listening'
    );
    const lessonPartition = bundle.partitions.find(
      (partition) => partition.id === 'module.indonesian.progress'
    );
    const speakingPartition = bundle.partitions.find(
      (partition) => partition.id === 'module.indonesian.speaking'
    );
    if (!listeningPartition || listeningPartition.records.length !== 2) {
      throw new Error('Exported bundle does not contain two listening progress records');
    }
    if (!lessonPartition || lessonPartition.records.length !== 1) {
      throw new Error('Exported bundle does not contain the optional lesson progress record');
    }
    if (!speakingPartition || speakingPartition.records.length !== 1) {
      throw new Error('Exported bundle does not contain the optional speaking progress record');
    }

    const freshContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true
    });
    const freshPage = await freshContext.newPage();
    freshPage.setDefaultTimeout(20000);
    freshPage.on('dialog', (dialog) => void dialog.accept());
    freshPage.on('pageerror', (error) => errors.push(`import pageerror: ${error.message}`));
    freshPage.on('console', (message) => {
      if (message.type() === 'error') errors.push(`import console: ${message.text()}`);
    });
    await freshPage.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForScreen(freshPage, 'home');
    const freshTitle = await primaryTitle(freshPage);
    if (!freshTitle.includes('第 1 听')) throw new Error(`Fresh context should start at list 1, got: ${freshTitle}`);
    await freshPage.locator('.nav-btn', { hasText: '数据' }).click();
    await waitForScreen(freshPage, 'data');
    await freshPage.locator('[data-import-file]').setInputFiles(exportPath);
    await freshPage.waitForSelector('.import-message');
    const importMessage = await freshPage.locator('.import-message').innerText();
    if (!importMessage.includes('导入完成')) throw new Error(`Import failed: ${importMessage}`);
    const freshListeningStat = await freshPage.locator('.data-row').filter({ hasText: '听完的听' }).innerText();
    if (!freshListeningStat.includes('2/11')) throw new Error(`Import did not restore listening data: ${freshListeningStat}`);
    const freshLessonStat = await freshPage.locator('.data-row').filter({ hasText: '完成课程' }).innerText();
    if (!freshLessonStat.includes('1/10')) throw new Error(`Import did not restore lesson data: ${freshLessonStat}`);
    const freshSpeakingStat = await freshPage.locator('.data-row').filter({ hasText: '开口过的组' }).innerText();
    if (!freshSpeakingStat.includes('1/3')) throw new Error(`Import did not restore speaking data: ${freshSpeakingStat}`);
    await freshPage.locator('.nav-btn', { hasText: '今天' }).click();
    await waitForScreen(freshPage, 'home');
    await freshPage.waitForSelector('[data-testid="plan-card"]');
    const restoredTitle = await primaryTitle(freshPage);
    if (!restoredTitle.includes('第 3 听')) throw new Error(`Restored data should continue at list 3, got: ${restoredTitle}`);
    await assertNoOverflow(freshPage, 'restored home');
    await freshPage.screenshot({ path: path.join(ARTIFACTS, 'restored-mobile.png'), fullPage: true });

    if (errors.length > 0) throw new Error(`Browser errors:\n${errors.join('\n')}`);
    console.log('Browser smoke passed: audio-first listening, auto-continue, pause/reload/resume, optional speaking, optional literacy, export/import.');
    console.log(`Artifacts: ${ARTIFACTS}`);
  } finally {
    await browser.close();
  }
}

await main();
