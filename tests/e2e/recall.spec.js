// 仕様: チェックアウトの「想起の問い」（0〜5行。1行 = 問い + 答えの場所）と「復習日」（読了の1週間後・1か月後。各回に「済み」）。
// どちらも任意で、読了の条件に入らない。問いを書かない本の Markdown は、前と同じ。
const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");
const { test, expect } = require("@playwright/test");
const { openTool, importState, current } = require("./helpers");

const OLD = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/old-format-sample.json"), "utf8"));
const RECALL = "想起の問い", REVIEW = "復習日";

/* 点検読書で終える本。読了に足りない項目がない */
function base(over, meta) {
  return { id: "t-recall", meta: Object.assign({ title: "想起のテスト", author: "", publisher: "", published: "", isbn: "", booklist_no: "", started: "2027-01-10", finished: "" }, meta || {}), skip: {},
    v: Object.assign({ purpose: "テスト用の目的", budget: "1時間", judge: "点検読書で終える", kind: "理論書", s1: "a", s2: "b", s3: "c", s4: "d", s5: "e", s6: "f",
      unity: { what: "学問", claim: "学べ" }, terms: [{ w: "用語A", m: "", p: "", g: false }], meaning: "テスト用の意義", action: "テスト用のやること" }, over || {}) };
}
const Q = [{ q: "なぜ点検読書を先にするのか", loc: "第4章" }, { q: "規則2はなぜ短く書くのか", loc: "" }];

const item = (page, label) => page.locator("#sec-checkout .item").filter({ has: page.locator(".label .grow", { hasText: new RegExp("^" + label) }) });
const qRows = page => item(page, RECALL).locator("textarea[data-p^='recall.']");
const markdown = page => page.evaluate(() => window.__dokusho.toMarkdown(window.__dokusho.current()));
const visible = md => md.split("\n%%\n")[0];
/* js-yaml の版によって、日付は Date か文字列で返る。どちらでも YYYY-MM-DD にする */
const day = d => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d));
const frontMatter = md => yaml.load(/^---\n([\s\S]*?)\n---\n/.exec(md)[1]);
const at = page => page.evaluate(() => document.activeElement.dataset.p || document.activeElement.textContent);
/* その日の 10 時（東京）に時計を止める */
const fix = (page, d) => page.clock.setFixedTime(new Date(d + "T10:00:00+09:00"));

async function setup(page, book) {
  await openTool(page);
  await importState(page, book);
  await expect(page.locator("#app textarea[data-p='purpose']")).toHaveValue(book.v.purpose);
}

test("問いを足す・書く・消す。5行で「足す」が止まる。読了の条件には入らない", async ({ page }) => {
  await setup(page, base());
  const it = item(page, RECALL);
  await expect(it).toHaveCount(1);
  await expect(qRows(page)).toHaveCount(0);
  await expect(it.locator(".label")).toContainText("0/5");
  await expect(page.locator("#finish")).toContainText("読了にできる。");
  const add = it.getByRole("button", { name: "＋ 問い", exact: true });
  for (let i = 0; i < 5; i++) {
    await add.click();
    await expect(qRows(page)).toHaveCount(i + 1);
    await expect(qRows(page).nth(i)).toBeFocused();
    await page.keyboard.type("問い " + (i + 1));
  }
  await expect(it.locator(".label")).toContainText("5/5");
  await expect(add).toHaveCount(0);
  const full = it.getByRole("button", { name: "問いは5つまで", exact: true });
  await expect(full).toBeDisabled();
  await it.locator("input[data-p='recall.1.loc']").fill("12ページ");
  let b = await current(page);
  expect(b.v.recall.map(r => r.q)).toEqual(["問い 1", "問い 2", "問い 3", "問い 4", "問い 5"]);
  expect(b.v.recall[1].loc).toBe("12ページ");
  // 2行目を消す
  await it.locator("button[data-a='del'][data-p='recall'][data-i='1']").click();
  await expect(qRows(page)).toHaveCount(4);
  b = await current(page);
  expect(b.v.recall.map(r => r.q)).toEqual(["問い 1", "問い 3", "問い 4", "問い 5"]);
  await expect(it.getByRole("button", { name: "＋ 問い", exact: true })).toBeEnabled();
  // 問いがあっても、なくても、読了まで足りない項目は同じ（0）
  await expect(page.locator("#finish")).toContainText("読了にできる。");
  await expect(page.locator("#prog")).toContainText("読了まで 0");
});

test("Enter: 問いから答えの場所へ、最後の行の答えの場所で行を足す。5行目では足さない", async ({ page }) => {
  await setup(page, base({ recall: [{ q: "一", loc: "" }, { q: "二", loc: "" }] }));
  const it = item(page, RECALL);
  await it.locator("textarea[data-p='recall.0.q']").focus();
  await page.keyboard.press("Enter");
  expect(await at(page)).toBe("recall.0.loc");
  await page.keyboard.press("Enter");
  expect(await at(page)).toBe("recall.1.q");
  expect(await it.locator("textarea[data-p='recall.1.q']").inputValue(), "問いの欄に改行が入らない").toBe("二");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(qRows(page)).toHaveCount(3);
  expect(await at(page)).toBe("recall.2.q");
  for (const n of [3, 4]) { await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); await expect(qRows(page)).toHaveCount(n + 1); }
  expect(await at(page)).toBe("recall.4.q");
  await page.keyboard.press("Enter");
  expect(await at(page)).toBe("recall.4.loc");
  await page.keyboard.press("Enter");
  await expect(qRows(page)).toHaveCount(5);
  expect((await current(page)).v.recall.length).toBe(5);
});

test("「やらない」で問いと復習日が隠れ、中身は残る。押し直すと戻る", async ({ page }) => {
  await setup(page, base({ recall: Q }, { finished: "2027-01-10" }));
  const it = item(page, RECALL), btn = it.getByRole("button", { name: "やらない", exact: true });
  await expect(item(page, REVIEW)).toHaveCount(1);
  await btn.click();
  await expect(btn).toHaveAttribute("aria-pressed", "true");
  await expect(qRows(page)).toHaveCount(0);
  await expect(it.getByRole("button", { name: "＋ 問い", exact: true })).toHaveCount(0);
  await expect(item(page, REVIEW)).toHaveCount(0);
  const md = await markdown(page);
  expect(md).toContain("\n- " + RECALL + ": やらない\n");
  expect(visible(md)).not.toContain(Q[0].q);
  expect(visible(md)).not.toContain(REVIEW);
  expect(frontMatter(md)).not.toHaveProperty("review");
  expect((await current(page)).v.recall).toEqual(Q);
  await btn.click();
  await expect(btn).toHaveAttribute("aria-pressed", "false");
  await expect(qRows(page)).toHaveCount(2);
  await expect(qRows(page).first()).toHaveValue(Q[0].q);
  await expect(item(page, REVIEW)).toHaveCount(1);
});

test("復習日は問いを書くと出る。読了で +7日・+1か月、「済み」は押した日が残り、読了を取り消しても残る", async ({ page }) => {
  await fix(page, "2027-01-31");
  await setup(page, base());
  await expect(item(page, REVIEW)).toHaveCount(0);
  await item(page, RECALL).getByRole("button", { name: "＋ 問い", exact: true }).click();
  await expect(item(page, REVIEW)).toHaveCount(0);
  await page.keyboard.type("なぜ");
  const rv = item(page, REVIEW);
  await expect(rv).toHaveCount(1);
  await expect(rv).toContainText("読了にすると、1週間後と1か月後の復習日がここに出る。");
  await page.locator("button[data-a='finish']").click();
  await expect(rv).toContainText("1週間後");
  await expect(rv).toContainText("2027-02-07");
  await expect(rv).toContainText("1か月後");
  await expect(rv).toContainText("2027-02-28");
  // 1週間後の「済み」を、2月8日に押す
  await fix(page, "2027-02-08");
  const week = rv.getByRole("button", { name: "1週間後の復習を済みにする" });
  await week.click();
  await expect(week).toHaveAttribute("aria-pressed", "true");
  await expect(rv).toContainText("2027-02-08 に済み");
  expect((await current(page)).v.review).toEqual({ week: "2027-02-08" });
  // 読了を取り消すと、予定日は消え、済みの印は残る
  await page.locator("button[data-a='unfinish']").click();
  await expect(rv).not.toContainText("2027-02-07");
  await expect(rv).not.toContainText("2027-02-28");
  await expect(rv).toContainText("2027-02-08 に済み");
  await expect(rv.getByRole("button", { name: "1か月後の復習を済みにする" })).toHaveCount(0);
  expect((await current(page)).v.review.week).toBe("2027-02-08");
  // 再読み込みしても残る
  await page.reload();
  await expect(item(page, REVIEW)).toContainText("2027-02-08 に済み");
  // もう一度押すと消える
  await item(page, REVIEW).getByRole("button", { name: "1週間後の復習を済みにする" }).click();
  await expect(item(page, REVIEW)).not.toContainText("に済み");
  expect((await current(page)).v.review.week || "").toBe("");
});

test("1か月後は月末で丸める（1/31→2/28、閏年は 2/29、3/31→4/30、12/31→1/31）", async ({ page }) => {
  await openTool(page);
  for (const [fin, w, m] of [["2027-01-31", "2027-02-07", "2027-02-28"], ["2028-01-31", "2028-02-07", "2028-02-29"], ["2027-03-31", "2027-04-07", "2027-04-30"], ["2027-12-31", "2028-01-07", "2028-01-31"], ["2027-01-15", "2027-01-22", "2027-02-15"]]) {
    await importState(page, Object.assign(base({ recall: Q }, { finished: fin }), { id: "t-clamp-" + fin }));
    const md = await markdown(page);
    expect(frontMatter(md).review.map(day), fin).toEqual([w, m]);
    await expect(item(page, REVIEW)).toContainText(w);
    await expect(item(page, REVIEW)).toContainText(m);
  }
});

test("保存した Markdown: front matter に review と、済んだ回だけ review_done_*。本文に問いと復習日。読み込むと元に戻る", async ({ page }) => {
  const book = base({ recall: Q, review: { month: "2027-02-20" } }, { finished: "2027-01-10" });
  await setup(page, book);
  await page.evaluate(() => { window.__opened = []; window.__dokusho.openUri = u => window.__opened.push(u); });
  await page.locator('button[data-a="save"]').click();
  const md = new URL((await page.evaluate(() => window.__opened))[0]).searchParams.get("content");
  const fm = frontMatter(md);
  expect(fm.review.map(day)).toEqual(["2027-01-17", "2027-02-10"]);
  expect(fm).not.toHaveProperty("review_done_week");
  expect(day(fm.review_done_month)).toBe("2027-02-20");
  expect(md).toContain("\nfinished: 2027-01-10\nreview: [2027-01-17, 2027-02-10]\nreview_done_month: 2027-02-20\n---\n");
  expect(md).toContain("- やること: テスト用のやること\n- " + RECALL + ":\n  - " + Q[0].q + " ［" + Q[0].loc + "］\n  - " + Q[1].q + "\n- " + REVIEW + ":\n  - 1週間後: 2027-01-17\n  - 1か月後: 2027-02-10（済み 2027-02-20）\n");
  // 読み込み直すと、同じ本になる（中身を変えてから読み込む）
  await item(page, RECALL).locator("textarea[data-p='recall.0.q']").fill("書き換えた問い");
  page.once("dialog", d => d.accept());
  await page.click("#btnImport");
  await page.locator("#formImport textarea").fill(md);
  await page.locator("#formImport").getByRole("button", { name: "読み込む" }).click();
  await expect(item(page, RECALL).locator("textarea[data-p='recall.0.q']")).toHaveValue(Q[0].q);
  const back = await current(page);
  expect(back.v.recall).toEqual(Q);
  expect(back.v.review).toEqual({ month: "2027-02-20" });
});

test("問いを書かない本の Markdown は、欄がない本と同じ（空の行だけの本も同じ）", async ({ page }) => {
  await openTool(page);
  let n = 0;
  const vis = async b => { b.id = "t-plain-" + n++; await importState(page, b); return visible(await markdown(page)); };
  const plain = await vis(base({}, { finished: "2027-01-10" }));
  expect(plain).not.toContain(RECALL);
  expect(plain).not.toContain(REVIEW);
  expect(plain).not.toMatch(/^review/m);
  expect(plain).toContain("- やること: テスト用のやること\n- 用語集に入れる語: \n");
  for (const over of [{ recall: [] }, { recall: [{ q: "", loc: "" }, { q: " ", loc: "3章" }] }, { recall: [], review: { week: "2027-01-12" } }])
    expect(await vis(base(over, { finished: "2027-01-10" })), JSON.stringify(over)).toBe(plain);
  await expect(item(page, REVIEW)).toHaveCount(0);
});

test("前の版の読書メモ（recall も review もない）がそのまま開け、2回読み込んでも同じ", async ({ page }) => {
  await openTool(page);
  const old = JSON.parse(JSON.stringify(OLD)); old.id = "old-recall";
  await importState(page, old);
  await expect(item(page, RECALL)).toHaveCount(1);
  await expect(qRows(page)).toHaveCount(0);
  await expect(item(page, REVIEW)).toHaveCount(0);
  const once = await current(page);
  expect(visible(await markdown(page))).not.toContain(RECALL);
  await importState(page, once);
  expect(await current(page)).toEqual(once);
});

test("問いの欄に名前があり、同じ名前がない。390px で横にはみ出さない", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, base({ recall: [1, 2, 3, 4, 5].map(i => ({ q: "とても長い問いの文がここに入ってもはみ出さないことを確かめる " + i, loc: "第" + i + "章 120ページ" })), review: { week: "2027-01-12" } }, { finished: "2027-01-10" }));
  const names = await item(page, RECALL).locator("input, textarea").evaluateAll(els => els.map(el => (el.getAttribute("aria-label") || "").trim()));
  expect(names.length).toBe(10);
  expect(names.filter(n => !n)).toEqual([]);
  expect(new Set(names).size).toBe(names.length);
  expect(names).toContain("想起の問い 1");
  expect(names).toContain("想起の問い 1 の答えの場所");
  await item(page, REVIEW).scrollIntoViewIfNeeded();
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, "横にはみ出した幅（px）").toBeLessThanOrEqual(0);
});
