/* global document, window, location, FormData */
// 静态样稿只切换画面和预览输入，不连接本机学习空间。
const one = (selector) => document.querySelector(selector);
const all = (selector) => [...document.querySelectorAll(selector)];
const pages = all("[data-page]");
function showPage() {
  const page = pages.find((item) => "#" + item.id === location.hash) || pages[0];
  const home = page.id === "home";
  pages.forEach((item) => (item.hidden = item !== page));
  one("#date").hidden = !home;
  one("header").classList.toggle("dashboard", home);
  one(home ? "#work" : "#pageTitle").append(one(".actions"));
  for (const el of all("#back,#status,.tabs")) el.hidden = home;
  one("h1").textContent = home ? "今日学习" : "设计心理学";
  document.title = page.getAttribute("aria-label") + " · LearnFlow 设计预览";
  for (const a of all("nav a")) {
    const current =
      a.hash === "#" + page.id ||
      (a.closest("aside") && ["settings", "analysis"].includes(page.id) && a.hash === "#overview");
    if (current) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  const tab = one(".tabs [aria-current]");
  if (tab) tab.scrollIntoView({ inline: "nearest", block: "nearest" });
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", () => {
  showPage();
  one("h1").focus({ preventScroll: true });
});
showPage();

one("#mode").onclick = function () {
  const dark = document.documentElement.classList.toggle("dark");
  this.setAttribute("aria-pressed", String(dark));
  this.querySelector("use").setAttribute("href", dark ? "#i-sun" : "#i-moon");
  this.querySelector("span").textContent = dark ? "浅色外观" : "深色外观";
  this.setAttribute("aria-label", "切换" + this.querySelector("span").textContent);
};
one("#locate").onclick = () => one("#here").focus();

const form = one("#log form");
const output = one("#preview");
function mode(full) {
  one("#extra").hidden = !full;
  one("#expand").setAttribute("aria-expanded", String(full));
  one("#expand").textContent = full ? "切回快速记录" : "展开完整记录";
  one("#logTitle").textContent = full ? "完整记录" : "快速记录";
  one("#contentLabel").textContent = full ? "学习内容" : "完成内容";
  output.textContent = "";
}
one("#expand").onclick = () => mode(one("#extra").hidden);
for (const button of all("[data-open]")) {
  button.onclick = () => {
    const name = button.dataset.open;
    if (name !== "study") mode(name === "full");
    const dialog = one(name === "study" ? "#study" : "#log");
    dialog.showModal();
    dialog.scrollTop = 0;
  };
}
for (const button of all("[data-close]")) button.onclick = () => button.closest("dialog").close();
form.oninput = () => {
  const split = all("[name=task]:checked").length === 2;
  one("#allocation").hidden = !split;
  for (const input of all("#allocation input")) {
    input.disabled = !split;
    input.required = split;
    input.setCustomValidity("");
  }
  output.textContent = "";
};
form.onsubmit = (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const tasks = data.getAll("task");
  if (
    tasks.length === 2 &&
    Number(data.get("notes")) + Number(data.get("reading")) > Number(data.get("duration"))
  ) {
    const input = form.elements.notes;
    input.setCustomValidity("分配时长超过本次学习时长，请调整。");
    input.reportValidity();
    return;
  }
  const lines = ["预览 · 设计心理学 · " + data.get("duration") + " 分钟"];
  lines.push(
    ...tasks.map((task, i) =>
      tasks.length === 2 ? task + " · " + data.get(i ? "reading" : "notes") + " 分钟" : task,
    ),
  );
  for (const key of ["content", "memo", "result", "mastery", "question", "next"]) {
    const input = form.elements[key];
    if (!input.closest("[hidden]") && input.value)
      lines.push(
        input.labels[0].textContent.replace(input.defaultValue || "", "").trim() + "　" + input.value,
      );
  }
  output.textContent = lines.join("\n");
  output.scrollIntoView({ block: "nearest" });
};
