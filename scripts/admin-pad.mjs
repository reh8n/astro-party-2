// Drive the 3D admin menu from a stubbed PS controller (window.__pad, see the check scripts): hold OPTIONS, move down
// to the item with this label, then ✕ to pick it, or (with value) ◀ until it shows that value and ○ to close.
const set = (page, button, down) => page.evaluate(([b, d]) => { window.__pad.buttons[b] = { pressed: d, touched: d, value: d ? 1 : 0 }; }, [button, down]);
const hold = async (page, button, ms = 120) => { await set(page, button, true); await page.waitForTimeout(ms); await set(page, button, false); await page.waitForTimeout(200); };
const current = page => page.locator(".admin-item.on b").innerText();

export async function adminMenu(page, label, { value } = {}) {
  await hold(page, 9, 800);
  await page.locator(".admin-menu").waitFor({ timeout: 10000 });
  for (let i = 0; i < 16 && await current(page) !== label; i++) await hold(page, 13);
  if (await current(page) !== label) throw new Error(`Admin menu has no "${label}"`);
  if (value === undefined) await hold(page, 0);
  else {
    const shows = async () => (await page.locator(".admin-item.on span").innerText()).includes(`◀ ${value} ▶`);
    for (let i = 0; i < 10 && !await shows(); i++) await hold(page, 14);
    if (!await shows()) throw new Error(`"${label}" never showed ${value}`);
  }
  if (await page.locator(".admin-menu").count()) await hold(page, 1);
  await page.locator(".admin-menu").waitFor({ state: "detached", timeout: 5000 });
}
