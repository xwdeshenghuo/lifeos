import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';

const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
const context = browser.contexts()[0];
const page = await context.newPage();
await page.goto('https://github.com/settings/tokens/new', {
  waitUntil: 'domcontentloaded',
  timeout: 60000
});
await page.locator('#oauth_access_description').fill('lifeos pages deploy (temporary)');
await page.locator('input[value=public_repo]').check();
await page.locator('input[value=workflow]').check();
await page.getByRole('button', { name: 'Generate token', exact: true }).click();
await page.waitForTimeout(2500);
const body = await page.locator('body').innerText();
const match = body.match(/ghp_[A-Za-z0-9]+/);
if (!match) {
  console.log('TOKEN_NOT_FOUND url=' + page.url() + ' title=' + (await page.title()));
  console.log(body.replace(/gh[pousr]_[A-Za-z0-9]+/g, '[REDACTED]').slice(0, 1200));
  process.exit(1);
}
const token = match[0];
const verify = await fetch('https://api.github.com/user', {
  headers: {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'lifeos-deploy'
  }
});
const user = await verify.json();
if (!verify.ok || user.login !== 'xwdeshenghuo') {
  console.log('TOKEN_VERIFY_FAILED status=' + verify.status + ' login=' + user.login);
  process.exit(1);
}
const tokenPath = 'C:\\Users\\wxr99\\AppData\\Local\\Temp\\lifeos-gh-token.txt';
writeFileSync(tokenPath, token, { encoding: 'utf8' });
console.log('TOKEN_READY length=' + token.length + ' login=' + user.login + ' path=' + tokenPath);
process.exit(0);
