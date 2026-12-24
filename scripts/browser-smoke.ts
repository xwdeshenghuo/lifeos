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

async function chooseOption(page: Page, task: Task, index: number): Promise<void> {
  await page.locator('.choice-btn').nth(index).click();
  await page.waitForSelector('[data-testid="feedback"]');
}

async function submitCorrect(page: Page, task: Task, forceWrong = false): Promise<void> {
  await page.waitForSelector(`.task-card[data-task-id="${task.id}"]`);
  if (task.type === 'choose' || task.type === 'listen') {
    const correctIndex = (task.choices ?? []).findIndex((choice) => choice.text === task.answer[0]);
    if (correctIndex < 0) throw new Error(`Task ${task.id} has no matching choice`);
    const index = forceWrong ? (correctIndex === 0 ? 1 : 0) : correctIndex;
    await chooseOption(page, task, index);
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
  if (forceWrong) return;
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

async function completeReview(page: Page): Promise<void> {
  await page.locator('[data-testid="start-primary"]').click();
  await waitForScreen(page, 'session');
  for (let guard = 0; guard < 100; guard += 1) {
    if ((await page.locator('.completion').count()) > 0) break;
    const card = page.locator('.task-card');
    await card.waitFor({ state: 'visible' });
    const taskId = await card.getAttribute('data-task-id');
    const task = taskId ? tasks.get(taskId) : undefined;
    if (!task) throw new Error(`Unknown review task: ${taskId}`);
    await submitCorrect(page, task);
  }
  await page.locator('.completion').waitFor({ state: 'visible' });
  await page.locator('.completion [data-action="go-home"]').click();
  await waitForScreen(page, 'home');
}

async function main(): Promise<void> {
  await mkdir(ARTIFACTS, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true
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
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });

  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await waitForScreen(page, 'home');
  await page.waitForSelector('[data-testid="start-primary"]');
  await assertNoOverflow(page, 'home');
  await page.screenshot({ path: path.join(ARTIFACTS, 'home-mobile.png'), fullPage: true });
  const firstTitle = await primaryTitle(page);
  if (!firstTitle.includes('第 1 课')) throw new Error(`Expected lesson 1, got: ${firstTitle}`);

  for (let lessonIndex = 0; lessonIndex < 10; lessonIndex += 1) {
    let title = await primaryTitle(page);
    if (title.includes('复习')) {
      await completeReview(page);
      title = await primaryTitle(page);
    }
    if (!title.includes(`第 ${lessonIndex + 1} 课`)) {
      throw new Error(`Expected lesson ${lessonIndex + 1}, got: ${title}`);
    }
    await page.locator('[data-testid="start-primary"]').click();
    await waitForScreen(page, 'session');
    if (lessonIndex === 0) {
      await page.screenshot({ path: path.join(ARTIFACTS, 'arrive-mobile.png'), fullPage: true });
    }
    await assertNoOverflow(page, `lesson ${lessonIndex + 1} read`);
    await completeReadSteps(page);

    let wrongTested = false;
    for (let guard = 0; guard < 100; guard += 1) {
      if ((await page.locator('.completion').count()) > 0) break;
      const card = page.locator('.task-card');
      await card.waitFor({ state: 'visible' });
      const taskId = await card.getAttribute('data-task-id');
      const task = taskId ? tasks.get(taskId) : undefined;
      if (!task) throw new Error(`Unknown task: ${taskId}`);
      await assertNoOverflow(page, task.id);
      if (task.id === 'l1-ear-1' && !wrongTested) {
        await submitCorrect(page, task, true);
        await page.locator('[data-testid="feedback"] [data-action="retry"]').click();
        await page.waitForSelector('[data-testid="feedback"]', { state: 'detached' });
        wrongTested = true;
        await assertNoOverflow(page, 'wrong feedback');
      }
      await submitCorrect(page, task);
      if (task.id === 'l1-ear-1') {
        await page.locator('.task-card[data-task-id="l1-ear-2"]').waitFor({ state: 'visible' });
        await page.locator('[data-action="pause"]').click();
        await waitForScreen(page, 'home');
        await page.reload({ waitUntil: 'networkidle' });
        await waitForScreen(page, 'home');
        await page.waitForSelector('[data-testid="plan-card"]');
        const resumedTitle = await primaryTitle(page);
        if (!resumedTitle.includes('继续')) throw new Error(`Expected resume plan, got: ${resumedTitle}`);
        await page.locator('[data-testid="start-primary"]').click();
        await waitForScreen(page, 'session');
        await page.waitForSelector('.task-card[data-task-id="l1-ear-2"]');
        await page.locator('[data-action="skip"]').click();
        await page.waitForSelector('.task-card[data-task-id="l1-ear-3"]');
      }
    }

    await page.locator('.completion').waitFor({ state: 'visible' });
    await assertNoOverflow(page, `lesson ${lessonIndex + 1} completion`);
    if (lessonIndex === 0) {
      await page.screenshot({ path: path.join(ARTIFACTS, 'completion-mobile.png'), fullPage: true });
    }
    await page.locator('.completion [data-action="go-home"]').click();
    await waitForScreen(page, 'home');
    await page.waitForSelector('[data-testid="plan-card"]');
  }

  let finalTitle = await primaryTitle(page);
  while (finalTitle.includes('复习')) {
    await completeReview(page);
    finalTitle = await primaryTitle(page);
  }
  if (!finalTitle.includes('没有必须完成的事')) {
    throw new Error(`Expected rest after 10 lessons, got: ${finalTitle}`);
  }
  const statText = await page.locator('.stats-grid .stat').first().innerText();
  if (!statText.includes('10/10')) throw new Error(`Expected 10/10 progress, got: ${statText}`);

  await page.locator('.nav-btn', { hasText: '数据' }).click();
  await waitForScreen(page, 'data');
  await page.waitForSelector('[data-action="export"]');
  await assertNoOverflow(page, 'data');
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
  const progressPartition = bundle.partitions.find(
    (partition) => partition.id === 'module.indonesian.progress'
  );
  const evidencePartition = bundle.partitions.find(
    (partition) => partition.id === 'module.indonesian.evidence'
  );
  if (!progressPartition || progressPartition.records.length !== 10) {
    throw new Error('Exported bundle does not contain 10 progress records');
  }
  if (!evidencePartition || evidencePartition.records.length === 0) {
    throw new Error('Exported bundle has no evidence records');
  }

  const freshContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true
  });
  const freshPage = await freshContext.newPage();
  freshPage.setDefaultTimeout(20000);
  freshPage.on('pageerror', (error) => errors.push(`import pageerror: ${error.message}`));
  freshPage.on('console', (message) => {
    if (message.type() === 'error') errors.push(`import console: ${message.text()}`);
  });
  await freshPage.goto(BASE_URL, { waitUntil: 'networkidle' });
  await waitForScreen(freshPage, 'home');
  const freshTitle = await primaryTitle(freshPage);
  if (!freshTitle.includes('第 1 课')) throw new Error(`Fresh context should start at lesson 1, got: ${freshTitle}`);
  await freshPage.locator('.nav-btn', { hasText: '数据' }).click();
  await waitForScreen(freshPage, 'data');
  await freshPage.locator('[data-import-file]').setInputFiles(exportPath);
  await freshPage.waitForSelector('.import-message');
  const importMessage = await freshPage.locator('.import-message').innerText();
  if (!importMessage.includes('导入完成')) throw new Error(`Import failed: ${importMessage}`);
  const freshStat = await freshPage.locator('.data-row').filter({ hasText: '完成课程' }).innerText();
  if (!freshStat.includes('10/10')) throw new Error(`Import did not restore progress: ${freshStat}`);
  await freshPage.locator('.nav-btn', { hasText: '今天' }).click();
  await waitForScreen(freshPage, 'home');
  await freshPage.waitForSelector('[data-testid="plan-card"]');
  const restoredTitle = await primaryTitle(freshPage);
  if (!restoredTitle.includes('没有必须完成的事')) {
    throw new Error(`Restored data should be complete, got: ${restoredTitle}`);
  }
  await assertNoOverflow(freshPage, 'restored home');
  await freshPage.screenshot({ path: path.join(ARTIFACTS, 'restored-mobile.png'), fullPage: true });

  if (errors.length > 0) throw new Error(`Browser errors:\n${errors.join('\n')}`);
  console.log('Browser smoke passed: 10 lessons completed, pause/reload/resume verified, export/import restored.');
  console.log(`Artifacts: ${ARTIFACTS}`);
  } finally {
    await browser.close();
  }
}

await main();
