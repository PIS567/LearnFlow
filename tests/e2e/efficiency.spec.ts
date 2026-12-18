import { test, expect, type Page } from "@playwright/test";
import { sampleRoute, validateBackup } from "@learnflow/schemas";
import { readFile } from "node:fs/promises";
const labels = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function importFixture(page: Page) {
  await page.goto("/route-import");
  await labels(page, "载入示例").click();
  await labels(page, "验证并预览").click();
  await expect(page.getByRole("heading", { name: "导入预览" })).toBeVisible();
  await labels(page, "确认导入路线").click();
  await expect(
    page.getByRole("heading", { name: "英语口语练习" }),
  ).toBeVisible();
}
test("connects offline planning, recorded learning, calendar, and frozen review", async ({
  page,
  context,
  browser,
}) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await page.clock.install({ time: new Date(2026, 11, 18, 15) });
  await importFixture(page);
  await page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("link", { name: "目标" })
    .click();
  await labels(page, "新建目标").click();
  await page.getByLabel("目标名称").fill("四周练习口语");
  await page
    .getByRole("combobox", { name: "周期", exact: true })
    .selectOption("MONTH");
  await page.getByLabel("开始日期").fill("2026-12-01");
  await page.getByLabel("截止日期").fill("2026-12-31");
  await labels(page, "保存目标").click();
  await page.getByLabel("学习项目").selectOption({ label: "英语口语练习" });
  await labels(page, "保存关联").click();
  await expect(page.getByRole("link", { name: "英语口语练习" })).toBeVisible();
  await page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("link", { name: "首页" })
    .click();
  const plan = page.getByRole("region", { name: "每日学习计划" });
  await plan.getByRole("button", { name: "查看系统推荐" }).click();
  await expect(plan.getByRole("checkbox", { name: /听范例/ })).toBeChecked();
  await expect(plan.getByText(/目标 四周练习口语/)).toBeVisible();
  await expect(plan.getByRole("checkbox", { name: /录制两分钟/ })).toHaveCount(
    0,
  );
  await plan.getByRole("button", { name: "确认所选推荐" }).click();
  await expect(
    plan.getByRole("heading", { name: "听范例并记录常用短语" }),
  ).toBeVisible();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await plan.getByRole("button", { name: "编辑安排" }).click();
  await page.getByLabel("预计分钟数").fill("30");
  await page.getByLabel("设为必做").check();
  await labels(page, "保存安排").click();
  await expect(plan.getByText(/必做.*预计 30 分钟/)).toBeVisible();
  await labels(page, "补记本项").click();
  await page.getByLabel("完成内容").fill("离线完成口语练习");
  await page
    .getByLabel(/学习时长|用时/)
    .first()
    .fill("15");
  await labels(page, "保存记录").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(plan.getByText(/预计 30 分钟 · 实际 15 分钟/)).toBeVisible();
  await plan.getByRole("button", { name: "完成本次" }).click();
  await expect(plan.getByText(/已完成.*预计 30 分钟/)).toBeVisible();
  await plan.getByRole("link", { name: "学习日历" }).click();
  await expect(
    page.getByRole("link", { name: "离线完成口语练习" }),
  ).toBeVisible();
  await page.goto("/analysis");
  await expect(page.getByText(/总学习时间 15 分钟/)).toBeVisible();
  await page
    .getByRole("combobox", { name: "项目", exact: true })
    .selectOption({ label: "英语口语练习" });
  await page.getByRole("link", { name: "2026-12-18 · 15 分钟" }).click();
  await expect(page).toHaveURL(/calendar\?.*project=/);
  await expect(
    page.getByRole("link", { name: "离线完成口语练习" }),
  ).toBeVisible();
  await page.goBack();
  await page.getByRole("link", { name: "撰写复盘" }).click();
  await labels(page, "新建复盘").click();
  await page.getByLabel("复盘类型").selectOption("day");
  await page.getByLabel("主要收获").fill("还可以继续练习");
  await labels(page, "保存复盘").click();
  await expect(page.getByText(/实际学习 15 分钟/)).toBeVisible();
  await labels(page, "编辑复盘文字").click();
  await page.getByLabel("主要收获").fill("调整练习安排");
  await labels(page, "保存复盘").click();
  await expect(page.getByText("调整练习安排", { exact: true })).toBeVisible();
  await expect(page.getByText(/实际学习 15 分钟/)).toBeVisible();
  await labels(page, "数据管理").click();
  const pending = page.waitForEvent("download");
  await labels(page, "导出 JSON 备份").click();
  const raw = await readFile(await (await pending).path(), "utf8");
  const backup = validateBackup(JSON.parse(raw));
  expect(backup.data.goalProjects[0].goalId).toBe(backup.data.goals[0].id);
  expect(backup.data.reflections[0].snapshot).toMatchObject({
    seconds: 900,
    planned: 30,
    done: 1,
  });
  expect(backup.data.planItems[0]).toMatchObject({
    status: "DONE",
    minutes: 30,
    required: true,
  });
  const destination = await browser.newPage();
  try {
    await destination.goto("/reviews");
    await labels(destination, "数据管理").click();
    await destination.getByLabel("选择 JSON 备份").setInputFiles({
      name: "efficiency.json",
      mimeType: "application/json",
      buffer: Buffer.from(raw),
    });
    await labels(destination, "确认恢复").click();
    await labels(destination, "刷新查看").click();
    await destination.getByText(/每日复盘 · /).click();
    await expect(destination.getByText(/实际学习 15 分钟/)).toBeVisible();
    await expect(
      destination.getByText("调整练习安排", { exact: true }),
    ).toBeVisible();
  } finally {
    await destination.close();
  }
});
test("validates and edits file import before writing, prevents duplicate, and downloads Chinese CSV", async ({
  page,
}) => {
  await page.goto("/route-import");
  await page.getByLabel("选择 JSON 文件").setInputFiles({
    name: "口语.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(sampleRoute)),
  });
  await expect(page.getByLabel("粘贴学习路线 JSON")).toHaveValue(
    /英语口语练习/,
  );
  await labels(page, "验证并预览").click();
  const edited = page.getByLabel("修订路线 JSON");
  await expect(edited).toBeVisible();
  await edited.fill(
    (await edited.inputValue()).replace("英语口语练习", "每日口语练习"),
  );
  await expect(labels(page, "确认导入路线")).toBeDisabled();
  await labels(page, "重新验证修订").click();
  await labels(page, "确认导入路线").click();
  await expect(
    page.getByRole("heading", { name: "每日口语练习" }),
  ).toBeVisible();
  await page.goto("/route-import");
  await labels(page, "载入示例").click();
  await labels(page, "验证并预览").click();
  await expect(
    page.getByText("此路线已导入。", { exact: false }),
  ).toBeVisible();
  await expect(labels(page, "确认导入路线")).toBeDisabled();
  await labels(page, "数据管理").click();
  await page.getByText("导出 CSV", { exact: true }).click();
  await page.getByLabel("数据范围").selectOption("projects");
  const download = page.waitForEvent("download");
  await labels(page, "下载 CSV").click();
  const downloaded = await download;
  const csv = await readFile((await downloaded.path())!, "utf8");
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  expect(csv).toContain("每日口语练习");
  expect(csv).toContain('"创建时刻 UTC"');
});

test("keeps weekly budget after removing a rest override and persists recurring executions", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 18, 15) });
  await importFixture(page);
  await labels(page, "添加任务").click();
  await page.getByLabel("任务名称").fill("复听练习");
  await page.getByLabel("执行方式").selectOption("RECURRING");
  await labels(page, "保存任务").click();
  await page
    .getByRole("article", { name: "复听练习" })
    .getByRole("link", { name: "管理周期" })
    .click();
  await labels(page, "设置规则").click();
  await page.getByLabel("每周期目标次数").fill("1");
  await labels(page, "保存周期规则").click();
  await labels(page, "记录一次执行").click();
  await expect(page.getByText(/已执行 1 次.*目标 1 次/)).toBeVisible();
  await labels(page, "记录一次执行").click();
  await expect(page.getByText(/已执行 2 次.*超额 1 次/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/已执行 2 次.*超额 1 次/)).toBeVisible();
  await page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("link", { name: "首页" })
    .click();
  await labels(page, "时间预算").click();
  await page.getByLabel("周五预算（分钟）").fill("45");
  await labels(page, "保存周预算模板").click();
  await expect(page.getByText("生效预算 45 分钟")).toBeVisible();
  await page.getByLabel("单日预算（分钟）").fill("0");
  await labels(page, "保存单日覆盖").click();
  await expect(page.getByText("生效预算 0 分钟")).toBeVisible();
  await labels(page, "恢复周模板").click();
  await expect(page.getByText("生效预算 45 分钟")).toBeVisible();
  await expect(page.getByLabel("周五预算（分钟）")).toHaveValue("45");
});
