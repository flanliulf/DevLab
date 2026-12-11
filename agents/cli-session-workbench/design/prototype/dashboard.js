"use strict";
// 仅演示。所有账号、窗口、项目、Diff 与终端记录均保存在当前页面内存。
Object.assign(paths, {
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  pulse: "M2 12h5l3-9 4 18 3-9h5",
  diff: "M5 4h14v16H5zM9 9h6m-3-3v6m-3 4h6",
  stacks: "M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4",
  next: "M5 5l9 7-9 7zM18 5v14",
  chart: "M4 19V9m7 10V4m7 15v-7M2 21h20",
});
const dbtn = (a, t, c = "", extra = "") => b("desk-" + a, t, c, extra);
const envName = (h) => (h === "mac" ? "家里 Mac" : h === "win" ? "办公室 PC" : "WSL · Ubuntu");
const acctName = (k) => accounts[k].slice(0, 2).join(" · ");
const iconOf = (k) => (accounts[k][0] === "Claude" ? "spark" : "terminal");
const supported = (k) => Object.hasOwn(accounts, k);
const getSub = (k) => S.subs[k];
const keyOf = (k, h) => h + "-" + k;
const sid = () => (phone() ? "mac" : S.role);
const disabled = (yes) => (yes ? "disabled" : "");
const getJob = (id) => S.items.find((t) => t.id === Number(id));
const job = () => getJob(S.focus);
function initDesk() {
  delete accounts.altClaude;
  delete accounts.altCodex;
  S.view = { "#history": "history", "#accounts": "ledger" }[location.hash] || "home";
  S.scope = "local";
  S.filter = "all";
  S.proj = "all";
  S.focus = 2;
  S.panel = "run";
  S.defaults = {};
  S.integrations = {};
  S.muted = {};
  S.detached = {};
  S.revoked = {};
  S.usageFilter = "all";
  S.period = "week";
  S.subs = {
    open: {
      short: 37,
      week: 24,
      reset: "17:30",
      weekEnd: "12 月 12 日",
      stamp: "14:08",
      plan: "Plus",
      color: "green",
    },
    team: {
      short: 18,
      week: 100,
      reset: "16:40",
      weekEnd: "12 月 12 日",
      stamp: "14:11",
      plan: "Business",
      color: "green",
    },
    work: {
      short: 62,
      week: 41,
      reset: "18:00",
      weekEnd: "12 月 10 日",
      stamp: "14:12",
      plan: "Team",
      color: "orange",
    },
    personal: {
      short: null,
      week: null,
      reset: "未知",
      weekEnd: "未知",
      stamp: "12 月 4 日",
      plan: "Pro",
      color: "orange",
    },
  };
  for (const h of Object.keys(hosts)) S.defaults[h] = { Claude: "work", Codex: "open" };
  S.items[1].root = "~/Worktrees/DevLab/migrate";
  const extra = mk(
    7,
    "修复登录回调",
    "mac",
    "work",
    "fix/callback",
    "工作台",
    [
      ["me", "核对回调地址，再跑登录回归。"],
      ["bot", "已更新回调地址。正在运行登录测试。"],
    ],
    "running",
  );
  Object.assign(extra, {
    bound: true,
    req: "run-704",
    root: "~/Worktrees/DevLab/callback",
    command: "pnpm test auth",
  });
  S.items.push(extra);
  Object.assign(getJob(5), {
    result: "failed",
    bound: true,
    unread: true,
    command: "pnpm test LoginPage",
    root: "~/Forks/DevLab",
  });
  Object.assign(getJob(6), { result: "done", unread: true, bound: true });
  getJob(5).events.push(["event", "登录页断言失败 · exit 1"]);
  getJob(6).events.push(["event", "发布清单核验完成 · exit 0"]);
  for (const t of S.items) {
    const n = { 1: 18420, 2: 9310, 3: 1040, 4: 0, 5: 4120, 6: 3260, 7: 12860 }[t.id];
    t.usage = n;
    t.profile = t.id === 2 ? "代码审阅" : "常规开发";
    t.rev = 1;
  }
}
function deskBlock(k, h) {
  if (!supported(k)) return "请手动选择已核验的账号。";
  if (S.detached[keyOf(k, h)]) return "本机配置已解绑，请先重新登记。";
  if (S.muted[keyOf(k, h)]) return "账号已暂停用于新请求，请先恢复。";
  if (S.revoked[keyOf(k, h)]) return "身份已失效，请重新核验。";
  if (getSub(k).week === 100) return "周额度已用尽 · " + getSub(k).weekEnd + " 重置。";
  if (getSub(k).short === 100) return "5 小时额度已用尽，请等待重置。";
  return "";
}
function bars(k) {
  let a = getSub(k);
  return [
    [a.short, "5 小时"],
    [a.week, "7 天"],
  ]
    .map(
      ([n, l]) =>
        `<div class="limit"><small>${l}</small><div class="track ${n == null ? "emptyBar" : ""}"><span style="width:${n || 0}%;background:${n === 100 ? "#be5262" : a.color === "green" ? "#208371" : "#ce7449"}"></span></div><strong>${n == null ? "未知" : n + "%"}</strong></div>`,
    )
    .join("");
}
const cicon = (k) => `<span class="provider ${getSub(k).color}">${i(iconOf(k))}</span>`;
const isDefault = (k) => S.defaults[sid()][accounts[k][0]] === k;
function accountList() {
  return `<div class="subgrid">${Object.keys(S.subs)
    .map((k) => {
      const q = getSub(k),
        reason = deskBlock(k, sid());
      return dbtn(
        "account:" + k,
        `<div class="line"><strong class="row">${cicon(k)}${acctName(k)}</strong>${isDefault(k) ? badge("新建默认", "link") : "<small>" + q.plan + "</small>"}</div>${bars(k)}<div class="line"><small class="${reason ? "bad" : q.short == null ? "warn" : ""}">${reason ? (q.week === 100 && !S.muted[keyOf(k, sid())] && !S.detached[keyOf(k, sid())] ? "周额度用尽 · " + q.weekEnd + "重置" : reason) : q.short == null ? (phone() ? "无有效读数 · 待原机刷新" : "无有效读数 · 可手动刷新") : "短窗 " + q.reset + " 重置 · " + q.stamp + " 采样"}</small><span>›</span></div>`,
        "subscription",
      );
    })
    .join("")}</div>`;
}
function allJobs() {
  return S.items.filter(
    (t) =>
      (S.vault || (!phone() && t.h === S.role)) &&
      (phone() || S.scope === "all" || t.h === S.role) &&
      (S.proj === "all" || S.proj === t.project),
  );
}
function phase(t) {
  if (!online(t)) return ["已离线", "subtle", 6];
  if (t.status === "approval") return ["待审批", "warn", 0];
  if (t.issue || t.status === "unknown") return ["需核对", "warn", 1];
  if (t.status === "running") return ["运行中", "link", 4];
  if (t.status === "external") return ["仅可读", "subtle", 7];
  if (t.result === "failed") return ["测试失败", "bad", t.unread ? 2 : 5];
  if (t.result === "stopped") return ["已中断", "subtle", 5];
  if (t.unread) return ["待验收", "good", 3];
  return [t.result === "stopped" ? "已中断" : t.result === "done" ? "已查阅" : mode(t), color(t), 5];
}
const attention = (t) => phase(t)[2] < 4;
const jobAccount = (t) => (t.status === "external" ? accounts[t.a][0] + " · 未知" : acctName(t.a));
function jobRow(t) {
  let [s, c] = phase(t);
  return dbtn(
    "select:" + t.id,
    `<div class="rowTitle"><b>${esc(t.title)}</b><small>${t.project === "fork" ? "DevLab · fork" : group(t)}　${i("branch")} ${esc(t.branch)}</small></div><div class="jobWho"><span>${jobAccount(t)}</span><small>${platform(t.h)}</small></div>${dot(s, c)}`,
    "jobRow " + (t.id === S.focus ? "chosen" : ""),
    'aria-pressed="' + (t.id === S.focus) + '"',
  );
}
function deskMenu() {
  const counts = allJobs().filter(attention).length;
  return `<div class="deskMenu"><div class="row wordmark">${logo} 回栈 <small>ADE</small></div>
 <div class="deskTabs">${[
   ["home", "grid", "开发总览"],
   ["inbox", "pulse", "待处理"],
   ["ledger", "user", "订阅账号"],
   ["usage", "chart", "用量明细"],
   ["archive", "db", "跨机历史"],
 ]
   .map(([key, g, t]) =>
     dbtn(key, i(g) + t + (key === "inbox" ? "<em>" + counts + "</em>" : ""), key === S.view ? "here" : ""),
   )
   .join("")}</div>
 <div class="dprojects"><small>项目筛选</small>${[
   ["all", "全部项目"],
   ["dev", "DevLab"],
   ["fork", "DevLab · fork"],
   ["git", "Atlas"],
 ]
   .map(([k, n]) =>
     dbtn("project:" + k, i(k === "all" ? "stacks" : "folder") + n, k === S.proj ? "here" : ""),
   )
   .join("")}</div>
 <div class="dfoot">${b("devices", i("pc") + "执行环境")}${S.vault ? b("storage", i("db") + "历史库在线") : dbtn("online", i("db") + "连接历史库", "warn")}<small>${i("lock")} 仅演示 · 不发网络请求</small></div></div>`;
}
function runView(t) {
  let [s, c] = phase(t);
  const can = !phone() && online(t);
  let info =
    t.status === "approval"
      ? "官方 CLI 请求运行校验，只允许本次操作。"
      : t.status === "running"
        ? "进程仍在执行。可暂存下轮提示，完成后再确认。"
        : t.result === "failed"
          ? "测试失败，先看日志或检查对应变更。"
          : t.result === "done"
            ? "已完成检查，可查看结果与变更。"
            : t.events.at(-1)?.[1] || "等待提示";
  const terminal =
    t.status === "approval"
      ? "$ " + t.command + "\n等待确认 · 尚未执行"
      : t.status === "running"
        ? "$ " + (t.command || "npm test") + "\n▸ 正在执行 · " + t.req
        : t.result === "failed"
          ? "$ pnpm test LoginPage\nFAIL  登录按钮未找到 · exit 1"
          : t.result === "done"
            ? "$ " + (t.command || "check release") + "\n检查已结束 · 查看会话结果"
            : t.events.at(-1)[1];
  const action = !can
    ? ""
    : t.status === "approval"
      ? dbtn("review", "查看审批", "primary")
      : t.status === "running"
        ? dbtn("finish", "模拟完成", "primary") + dbtn("stop", "停止", "ghost")
        : t.unread
          ? dbtn("ack", "标记已查阅", "ghost")
          : "";
  return `<div class="line">${badge(s, c)}<small>${esc(t.profile || "常规开发")} · ${t.native}</small></div><p class="dmsg">${esc(info)}</p><pre class="console">${esc(terminal)}</pre>
 <div class="dactions">${action}${dbtn("chat", "打开会话", "ghost")}${b("field-snapshot:" + t.id, "只读快照", "ghost")}</div>
 ${can && t.status !== "external" ? `<div class="dactions secondary">${dbtn("draft", t.draft ? "编辑草稿" : "暂存下一轮")}${dbtn("handoff", "跨 CLI 交接")}${dbtn("split", "对照会话")}</div>` : ""}`;
}
function changes(t) {
  if (![2, 5, 7].includes(t.id))
    return (
      '<p class="dmsg">这条会话尚无可验证的变更快照。可以回到原会话查看工具输出。</p>' +
      dbtn("chat", "打开会话", "ghost")
    );
  const [file, before, after] = {
    2: ["db/migrate.sql", "quota VARCHAR(32)", "quota INTEGER"],
    5: ["ui/Login.tsx", "登录", "继续登录"],
    7: ["auth/callback.ts", "return url", "return safeRedirect(url)"],
  }[t.id];
  const extra = t.scopeAll
    ? '<p class="alert">另有 README.md 的本地修改，未归因于本轮，未加入反馈。</p>'
    : "";
  return `<div class="line"><b class="mono">${file}</b>${dbtn("diffScope", t.scopeAll ? "只看本轮" : "整个工作树", "link")}</div><p class="small">基线 6a87bd1 → 快照 v${t.rev} · ${t.scopeAll ? "2 个文件" : "1 个文件"}</p><div class="diffBox"><div>− 17　${esc(before)}</div><div>+ 17　${esc(after)}</div></div>${extra}
 ${t.notes?.map((v) => '<p class="commentText">L17 · ' + esc(v.text) + " · v" + v.rev + "</p>").join("") || ""}
 ${phone() || !online(t) ? "" : `<div class="dactions">${dbtn("note", "行批注", "ghost")}${dbtn("bundle", "汇总到草稿", "primary", disabled(!t.notes?.length))}${dbtn("stale", "模拟文件变化", "link")}</div>`}`;
}
function service(t) {
  if (t.id !== 7 && t.id !== 5)
    return '<p class="dmsg">此任务没有配置预览服务。选择「修复登录回调」或「试验登录页改版」体验端口与页面取证。</p>';
  return `<div class="line"><b>Web · 本地预览</b>${badge(t.port ? "运行中" : "已停止", t.port ? "good" : "")}</div><pre class="console">$ pnpm dev --port ${t.port || 5173}\n${t.port ? "ready · localhost:" + t.port : "等待用户确认，未运行"}</pre>
 ${t.port ? '<div class="miniSite"><small>localhost:' + t.port + " / login</small><strong>登录开发环境</strong><span>继续登录</span></div>" : ""}
 <div class="dactions">${phone() || !online(t) ? "" : t.port ? dbtn("capture", "引用按钮到草稿", "primary") + dbtn("halt", "停止服务", "ghost") : dbtn("launch", "预览启动命令", "primary")}</div>`;
}
function delivery(t) {
  const dirty = [2, 5, 7].includes(t.id);
  const status =
    t.status === "approval"
      ? "待审批 · 测试未执行"
      : t.status === "running"
        ? "执行中，暂无退出码"
        : t.result === "failed"
          ? "失败 · exit 1"
          : t.result === "done"
            ? "完成 · exit 0"
            : t.result === "stopped"
              ? "已中断 · 退出码未确认"
              : "无可验证的测试结果";
  const blocked = t.port || ["running", "approval", "unknown", "external"].includes(t.status);
  return (
    '<div class="column"><b>' +
    status +
    '</b><div class="terminal">' +
    (dirty ? "变更快照 v" + t.rev + " · 另有未归因修改" : "没有已关联的变更快照") +
    "<br>记录范围　" +
    (t.id === 5 ? "已截断，仅可读失败摘要" : t.id === 6 ? "发布清单已保存" : "待核对") +
    "<br>产物　" +
    (t.id === 6 ? "release-check.md" : "无已归档文件") +
    "</div>" +
    (t.id === 6
      ? "<details><summary>打开 release-check.md</summary><pre>版本说明　已核对\n发布动作　未执行</pre></details>"
      : "") +
    "<details><summary>检查工作区占用</summary>" + facts([
      ["工作树", path(t)],
      ["本地改动", dirty ? "工作树含未归因的修改" : "待用 Git 核对"],
      ["工作台启动的服务", t.port ? "开发服务 · " + t.port : "无已登记实例"],
      ["外部程序", t.status === "external" ? "外部终端持有输入权" : "范围外进程保持原状"],
    ]) + "</details>" +
    "<small>收起只改变总览。" +
    (blocked ? "请先处理运行、审批、服务或外部占用。" : "不删除工作树、分支或历史。") +
    "</small>" +
    (phone() ? "" : dbtn("fold", t.folded ? "恢复显示" : "收起工作区", "ghost", disabled(!!blocked))) +
    (dirty ? '<p class="alert">存在本地修改，禁止自动清理。</p>' : "") +
    "</div>"
  );
}
function inspect(t) {
  if (!t) return '<div class="empty">选择任务后可查看运行、变更与服务。</div>';
  return `<div class="inspector"><div class="line"><h2>${esc(t.title)}</h2>${iconBtn("desk-locate", "info", "核对执行目标")}</div><small>${envName(t.h)} · ${jobAccount(t)} · ${esc(t.branch)}</small><p class="mono pathText">${esc(path(t))}</p>
 <div class="insTabs">${[
   ["run", "运行现场"],
   ["changes", "代码变更"],
   ["services", "开发服务"],
   ["deliver", "验收"],
 ]
   .map(([k, n]) => dbtn("panel:" + k, n, S.panel === k ? "active" : ""))
   .join("")}</div>
 ${S.panel === "run" ? runView(t) : S.panel === "changes" ? changes(t) : S.panel === "deliver" ? delivery(t) : service(t)}</div>`;
}
function board() {
  const rows = allJobs().sort((a, b) => phase(a)[2] - phase(b)[2]);
  const inbox = S.view === "inbox";
  const filtered = rows.filter((t) =>
    inbox
      ? attention(t)
      : S.filter === "hidden"
        ? t.folded
        : !t.folded &&
          (S.filter === "all" ||
            (S.filter === "urgent" && attention(t)) ||
            (S.filter === "approval" && online(t) && t.status === "approval") ||
            (S.filter === "result" && online(t) && t.unread) ||
            (S.filter === "running" && online(t) && t.status === "running") ||
            (S.filter === "draft" && t.draft)),
  );
  if (!filtered.some((t) => t.id === S.focus)) S.focus = filtered[0]?.id;
  return `<div class="board"><div class="jobs"><div class="line boardTitle"><h2>${inbox ? "等我处理" : "工作区"} <small>${filtered.length}</small></h2>
 <div class="row">${
   !inbox
     ? select(
         "deskFilter",
         [
           ["all", "全部状态"],
           ["urgent", "待处理"],
           ["running", "运行中"],
           ["approval", "待审批"],
           ["result", "结果待查阅"],
           ["draft", "有草稿"],
           ["hidden", "已收起"],
         ],
         S.filter,
         "筛选状态",
       )
     : ""
 }${dbtn("next", i("next") + "下一项", "ghost", disabled(!rows.some(attention)))}</div></div>
 ${filtered.map(jobRow).join("") || '<div class="empty">当前范围没有匹配的任务。' + dbtn("clear", "查看全部", "link") + "</div>"}</div>${inspect(job())}</div>`;
}

function ledger() {
  return `<div class="ledger">${Object.keys(S.subs)
    .map((k) => {
      const q = getSub(k),
        r = deskBlock(k, sid()),
        jobs = allJobs().filter((t) => t.a === k && t.status !== "external");
      return `<section><div class="line"><h2 class="row">${cicon(k)}${acctName(k)} ${isDefault(k) ? badge("新建默认", "link") : ""}</h2>${dbtn("account:" + k, phone() ? "详情" : "管理", "ghost")}</div>
 <p class="small">${accounts[k][2]} · ${q.plan} · ${S.detached[keyOf(k, sid())] ? "已解绑" : "本机配置 " + k}</p>
 ${bars(k)}<p class="${r ? "warn" : "subtle"}">${r || "短窗重置 " + q.reset + "　·　周窗重置 " + q.weekEnd}</p><div class="jobchips">${jobs.map((t) => dbtn("find:" + t.id, esc(t.title))).join("") || "<small>没有已核实的关联任务</small>"}</div></section>`;
    })
    .join("")}</div>`;
}
function usage() {
  const group = allJobs().filter(
    (t) =>
      (S.period === "week" || t.id !== 1) &&
      (S.usageFilter === "all" || (t.a === S.usageFilter && t.source !== "普通终端")),
  );
  const sum = group.reduce((v, t) => v + (t.usage || 0), 0);
  return `<section class="usage"><div class="line"><h2>已观测用量 · ${sum ? sum.toLocaleString("en-US") + " tokens" : "暂无读数"}</h2><div class="row">${select(
    "period",
    [
      ["week", "近 7 天"],
      ["today", "今天"],
    ],
    S.period,
    "用量时间",
  )}${select("usageFilter", [["all", "所有账号"], ...Object.keys(S.subs).map((k) => [k, acctName(k)])], S.usageFilter, "按账号查用量")}</div></div>
 <p class="subtle">${S.period === "today" ? "今天" : "近 7 天"}样本 · 只统计有记录的输入与输出，缓存命中包含在输入内。订阅账单和窗口独立计算。</p>
 ${
   group
     .sort((a, b) => b.usage - a.usage)
     .map((t) =>
       dbtn(
         "trace:" + t.id,
         `<div class="rowTitle"><b>${esc(t.title)}</b><small>${groupName(t)} · ${t.source === "普通终端" ? "历史账号未知" : jobAccount(t)}</small></div><div class="track"><span style="width:${sum ? (100 * (t.usage || 0)) / sum : 0}%"></span></div><b class="mono">${t.usage ? t.usage.toLocaleString("en-US") : "未知"}　›</b>`,
         "usageLine",
       ),
     )
     .join("") || '<p class="empty">此范围尚无用量事件。</p>'
 }</section>`;
}
const groupName = (t) => group(t) + (t.project === "fork" ? " · fork" : "");
function drawDesk() {
  const previous = $(".deskBody")?.scrollTop || 0;
  app.classList.add("ade");
  const title = { home: "开发总览", ledger: "订阅账号", usage: "用量明细", inbox: "待处理" }[S.view];
  const local = S.scope === "local" && !phone();
  const host = sid();
  app.innerHTML = `${deskMenu()}<main class="deskBody"><div class="dheader"><div><div class="row"><h1>${title}</h1>${phone() ? badge("手机只读", "link") : dot(online({ h: host }) ? "本机在线" : "模拟设备已离线", online({ h: host }) ? "good" : "warn")}</div>
 <small>${phone() ? "已配对设备" : envName(host) + " / " + hosts[host][1]}　·　${S.vault ? "已连接家庭 NAS" : "仅本机 · 归档待同步"}</small></div>
 <div class="row">${dbtn("search", i("search") + " 快速查找 " + "<kbd>⌘ K</kbd>", "ghost")}${!phone() ? dbtn("create", i("plus") + "新建工作区", "primary") : ""}</div></div>
 <div class="dsub"><div class="row">${!phone() ? dbtn("scope:local", "仅本机", local ? "active" : "") + dbtn("scope:all", "所有设备", !local ? "active" : "", disabled(!S.vault)) : ""}${select("deskProject", [["all", "全部项目"], ...projects], S.proj, "项目快速筛选")}</div>
 ${dbtn("archive", i("db") + " 跨机历史 →", "link")}</div>
 ${!S.vault ? '<div class="alert line">历史库不可达，本机可继续工作。' + dbtn("online", "恢复连接", "ghost") + "</div>" : ""}
 ${!online({ h: host }) && !phone() ? '<div class="alert">当前模拟环境已停止。可查看上次快照，不能新建或操作。' + (S.wslOff && host === "wsl" ? b("wake", "启动 WSL", "link") : b("power", "模拟 PC 上线", "link")) + "</div>" : ""}
 ${S.view === "home" ? activitySummary(allJobs()) : ""}
 ${S.view === "home" ? `<div class="line subTitle"><h2>订阅额度 <small>已用比例</small></h2>${dbtn("ledger", "管理账号 →", "link")}</div>${accountList()}` : ""}
 ${S.view === "ledger" ? '<p class="dmsg">新建默认只影响本机后续启动。选择账号查看采样依据、关联任务和授权状态。</p>' + (!phone() ? dbtn("register", "登记本机订阅", "ghost") : "") + ledger() : S.view === "usage" ? usage() : board()}
 </main>`;
  if (S.oldView === S.view) $(".deskBody").scrollTop = previous;
  S.oldView = S.view;
}
function subModal(k) {
  const a = getSub(k),
    h = sid(),
    key = keyOf(k, h),
    reason = deskBlock(k, h),
    who = accounts[k][0];
  let eq = k === "work" || k === "open";
  const act = S.items.filter((t) => t.h === h && t.a === k && ["running", "approval"].includes(t.status));
  const desc = S.detached[key]
    ? "未绑定"
    : S.revoked[key]
      ? "需要重新登录"
      : S.muted[key]
        ? "已暂停"
        : "身份已核验";
  show(
    acctName(k) + " · " + a.plan,
    `<div class="line"><b>${accounts[k][2]} / ${envName(h)}</b>${badge(desc, desc === "身份已核验" ? "good" : "warn")}</div><div class="terminal">${who === "Claude" ? "CLAUDE_CONFIG_DIR" : "CODEX_HOME"} · ${k}\n${act.length} 个正在运行或待审批的实例 · ${isDefault(k) ? "新建默认" : "手动选择"}</div>${bars(k)}
 <p>5 小时重置　${a.reset}<br>7 天重置　${a.weekEnd}<br>采样时间　${a.stamp} · 模拟北京时间</p>
 ${eq ? `<details><summary>2 台电脑 · 显示 1 份额度</summary><p>家里 Mac　${a.stamp}　${a.short}%（采用）<br>办公室 PC　13:42　${a.short - 4}%（旧值）</p></details>` : ""}
 ${reason ? '<p class="alert">' + reason + "</p>" : ""}
 ${
   !phone() && online({ h })
     ? S.detached[key]
       ? dbtn("verify:" + k, "模拟官方登录并重新登记", "primary")
       : `<div class="dactions">${dbtn("default:" + k, isDefault(k) ? "新建默认" : "设为新建默认", "primary", disabled(!!reason || isDefault(k)))}${dbtn("new:" + k, "用此账号新建", "ghost", disabled(!!reason))}</div>
 <div class="dactions">${b("field-refreshInfo:" + k, "刷新额度", "ghost", disabled(!!S.revoked[key]))}${dbtn("mute:" + k, S.muted[key] ? "恢复使用" : "暂停新请求", "ghost")}${dbtn(S.revoked[key] ? "verify:" + k : "expire:" + k, S.revoked[key] ? "模拟重新核验" : "模拟登录失效", "link")}</div>
 <p class="small">暂停不会结束已有进程。运行或待审批时不可解绑。解绑仅移除登记。</p>${dbtn("remove:" + k, "解除本机绑定", "bad", disabled(!!act.length))}`
     : ""
 }`,
  );
}
function startJob(k, from) {
  const h = sid(),
    p = S.proj === "all" ? "dev" : S.proj,
    cli = accounts[k || S.defaults[h].Claude || "work"][0];
  S.transfer = from?.id;
  show(
    from ? "预览交接 · 新原生会话" : "新建工作区",
    `<label>项目${select("dProject", projects, from?.project || p, "项目")}</label>
 <div class="fieldPair"><label>执行环境${select(
   "dHost",
   Object.keys(hosts).map((k) => [k, envName(k)]),
   from?.h || h,
   "执行环境",
 )}</label>
 <label>官方 CLI${select(
   "dCli",
   [
     ["Claude", "Claude Code"],
     ["Codex", "Codex"],
   ],
   cli,
   "官方 CLI",
 )}</label></div>
 <label>本轮订阅账号<select id="dAcct"></select></label>
 <div class="fieldPair"><label>工作目录${select(
   "dIso",
   [
     ["tree", "新建工作树"],
     ["base", "当前副本"],
     ["existing", "复用工作树"],
   ],
   "tree",
   "工作目录",
 )}</label>
 <label>运行预设${select(
   "dPreset",
   [
     ["常规开发", "常规开发"],
     ["代码审阅", "代码审阅"],
     ["只读分析", "只读分析"],
   ],
   from ? "只读分析" : "常规开发",
   "运行预设",
 )}</label></div>
 <div class="fieldPair"><label>模型偏好${select(
   "dModel",
   [
     ["沿用 CLI", "沿用 CLI"],
     ["高能力模型", "高能力模型"],
     ["轻量模型", "轻量模型"],
   ],
   "沿用 CLI",
   "模型偏好",
 )}</label><label>推理偏好${select(
   "dReason",
   [
     ["默认", "默认"],
     ["高", "高"],
     ["标准", "标准"],
   ],
   "默认",
   "推理偏好",
 )}</label></div>
 <label id="dBranchLabel">分支<input id="dBranch" value="task/local-${S.items.length + 1}" maxlength="48"></label>
 <label>任务名称<input id="dTitle" maxlength="52" placeholder="例如，修复刷新令牌" value="${from ? esc(from.title + " · 交接") : ""}"></label>
 ${from ? `<label>交接草稿 · 可删改<textarea id="takeover" rows="3">${esc("来源 " + from.native + " · " + from.title + "\n" + from.events.at(-1)[1])}</textarea></label><small>仅带选中的末条内容。保留原会话，不会自动发送。</small>` : ""}
 <details id="treePrep"><summary>工作树准备与故障演练</summary><p>先获取基线，再检出分支。依赖、数据库和开发端口沿用各工作区自己的配置。</p><label><input id="failFetch" type="checkbox"> 模拟本次获取基线失败</label></details>
 <div class="terminal" id="previewTarget"></div><p id="dErr" class="bad" role="alert"></p>${dbtn("confirm", "核对并创建 · 不发送", "primary")}`,
  );
  fillAccounts(k);
  previewJob();
}
function fillAccounts(k) {
  const h = $("#dHost").value,
    c = $("#dCli").value;
  const chosen = k || S.defaults[h][c];
  $("#dAcct").innerHTML =
    (chosen ? "" : '<option value="">请选择本轮账号</option>') +
    opt(
      Object.keys(accounts)
        .filter((a) => accounts[a][0] === c)
        .map((a) => [a, account(a) + (S.defaults[h][c] === a ? " · 默认" : "")]),
      k || S.defaults[h][c],
    );
}
function previewJob() {
  const val = (k) => $("#d" + k).value;
  const a = val("Acct"),
    h = val("Host"),
    project = val("Project"),
    iso = val("Iso"),
    preset = val("Preset"),
    name = val("Title").trim();
  const root = basePath({ h, project }),
    tree = iso === "tree",
    existing = iso === "existing";
  const model = val("Model"),
    reason = val("Reason");
  const branch = tree
    ? val("Branch").trim()
    : existing
      ? "feat/migrate"
      : project === "fork"
        ? "design"
        : project === "git"
          ? "release"
          : "main";
  const sep = h === "win" ? "\\" : "/";
  const dst = tree
    ? root + "-worktrees" + sep + branch.replaceAll("/", "-")
    : existing
      ? getJob(2).root
      : root;
  $("#treePrep").hidden = !tree;
  $("#dBranchLabel").hidden = !tree;
  $("#dBranch").disabled = !tree;
  const report = getSub(a),
    busy = S.items.find(
      (t) =>
        t.h === h &&
        t.project === project &&
        path(t) === dst &&
        ["approval", "running", "external"].includes(t.status),
    );
  let err = !online({ h })
    ? "所选执行环境已离线。"
    : project !== "dev" && h !== "mac"
      ? "所选环境没有该项目副本。"
      : existing && (h !== "mac" || project !== "dev")
        ? "没有可复用的工作树。"
        : deskBlock(a, h);
  if (
    !err &&
    tree &&
    (!/^[a-zA-Z0-9][\w/-]*$/.test(branch) || branch.endsWith("/") || branch.includes("//"))
  )
    err = "请输入有效的演示分支名。";
  if (
    !err &&
    tree &&
    (["main", "release"].includes(branch) ||
      S.items.some((t) => t.h === h && t.project === project && (t.branch === branch || path(t) === dst)))
  )
    err = "分支或目标路径已被占用，请重新命名。";
  if (!err && model === "轻量模型" && reason === "高")
    err = "模拟能力不匹配，轻量模型不支持高推理偏好。请重选。";
  if (!err && busy && preset !== "只读分析") err = "目录已有写入者。请选择新建工作树或只读分析。";
  $("#previewTarget").textContent =
    dst +
    "\n" +
    (tree ? (project === "git" ? "origin/release" : "origin/main") + " → " : "") +
    branch +
    " · " +
    preset +
    "\n" +
    (a ? account(a) : "未选择账号") +
    " · " +
    (report?.short == null ? "额度未知" : report.short + "% / " + report.week + "% 已用") +
    "\n保留默认审批 · 不复制 .env";
  $("#dErr").textContent = err;
  return { a, h, project, root: dst, branch, preset, name, model, reason, err };
}
function createJob() {
  const { a, h, project, root, branch, preset, name, model, reason, err } = previewJob();
  if (err || !name) {
    $("#dErr").textContent = err || "请填写任务名称。";
    return;
  }
  if ($("#dIso").value === "tree" && $("#failFetch").checked) {
    $("#failFetch").checked = false;
    $("#treePrep").open = true;
    $("#dErr").textContent = "获取基线失败。分支尚未检出，未创建任务。可重试或返回修改目标。";
    $("#modal [data-a='desk-confirm']").textContent = "重试准备并创建";
    return;
  }
  const t = mk(
    Math.max(...S.items.map((t) => t.id)) + 1,
    name,
    h,
    a,
    branch,
    "工作台",
    [["event", "已核对 " + account(a) + " 和工作目录，尚未发送提示。"]],
    "idle",
    project,
  );
  Object.assign(t, {
    bound: true,
    root,
    profile: preset,
    model,
    reason,
    usage: 0,
    rev: 1,
    draft: $("#takeover")?.value || "",
    parent: S.transfer,
  });
  S.items.unshift(t);
  S.filter = "all";
  S.proj = "all";
  S.panel = "run";
  S.scope = h === sid() ? "local" : "all";
  close();
  openSession(t);
  toast("已创建独立会话 · 发送 0 条");
}

function deskSearch() {
  const q = $("#deskQuery").value.trim().toLowerCase();
  const matches = S.items.filter(
    (t) =>
      (S.vault || (!phone() && t.h === S.role)) &&
      [t.title, t.branch, t.native, jobAccount(t), groupName(t)].join(" ").toLowerCase().includes(q),
  );
  $("#results").innerHTML =
    [
      ...[
        ["home", "开发总览"],
        ["inbox", "待处理"],
        ["usage", "用量明细"],
        ["archive", "跨机历史"],
      ]
        .filter((row) => row[1].includes(q))
        .map(([key, label]) => dbtn(key, "前往　" + label, "option")),
      ...Object.keys(S.subs)
        .filter((k) => account(k).toLowerCase().includes(q))
        .map((k) => dbtn("account:" + k, "账号　" + account(k), "option")),
      ...matches.map((t) =>
        dbtn("find:" + t.id, "会话　" + esc(t.title) + " · " + platform(t.h), "option"),
      ),
    ].join("") || '<p class="empty">没有匹配的订阅或任务。</p>';
}
function deskAction(action) {
  const [act, k] = action.split(":"),
    t = job(),
    h = sid(),
    key = keyOf(k, h);
  const readonly = [
    "create",
    "confirm",
    "default",
    "new",
    "mute",
    "expire",
    "verify",
    "refresh",
    "remove",
    "unbind",
    "handoff",
    "draft",
    "saveDraft",
    "deleteDraft",
    "review",
    "finish",
    "stop",
    "note",
    "saveNote",
    "stale",
    "bundle",
    "capture",
    "launch",
    "halt",
    "start",
    "ack",
    "register",
    "enroll",
    "fold",
    "retire",
  ];
  if (phone() && readonly.includes(act)) return;
  if (act === "refresh" && (!online({ h }) || S.revoked[key] || S.detached[key])) return;
  if (act === "confirm") {
    createJob();
    return;
  }
  if (act === "saveNote") {
    const note = $("#lineText").value.trim();
    if (!note) {
      $("#noteErr").textContent = "请填写批注。";
      return;
    }
    (t.notes ??= []).push({ rev: t.rev, text: note });
  }
  if (act === "saveDraft") t.draft = $("#draftText").value;
  if (act === "enroll") {
    const code = $("#newLink").value;
    if (supported(code)) {
      show(
        "已登记",
        "<p>该示例订阅已经存在，已阻止重复登记。</p>" + dbtn("account:" + code, "查看原账号", "primary"),
      );
      return;
    }
    const who = code === "altClaude" ? "Claude" : "Codex";
    accounts[code] = [who, "测试", "Sandbox"];
    S.subs[code] = {
      plan: "待核验",
      short: null,
      week: null,
      stamp: "尚未采样",
      reset: "未知",
      weekEnd: "未知",
      color: who === "Claude" ? "orange" : "green",
    };
    for (const a of Object.keys(hosts)) if (a !== h) S.detached[keyOf(code, a)] = true;
    S.revoked[keyOf(code, h)] = true;
    close();
    render();
    subModal(code);
    return;
  }
  close();
  if (["home", "ledger", "usage", "inbox"].includes(act)) {
    S.view = act;
    S.filter = "all";
    if (act === "home") {
      S.proj = "all";
      S.panel = "run";
      if (t && t.h !== sid() && S.vault) S.scope = "all";
    }
  } else if (act === "archive") {
    if (!S.vault) {
      show(
        "历史库未连接",
        "<p>本机开发仍可使用。请先恢复历史库连接，再查看异机归档。</p>" +
          dbtn("online", "恢复连接", "primary"),
      );
      return;
    }
    openSession(getJob(1));
    return;
  } else if (act === "scope") {
    S.scope = k;
    S.focus = null;
    S.panel = "run";
  } else if (act === "project") {
    S.proj = k;
    S.filter = "all";
    S.panel = "run";
    S.focus = null;
    if (S.view === "ledger") S.view = "home";
  } else if (act === "clear") {
    S.proj = "all";
    S.view = "home";
    S.filter = "all";
    S.panel = "run";
  } else if (act === "online") {
    S.vault = true;
    S.noCache = false;
    toast("已连接 · 模拟补齐本机待传记录");
  } else if (act === "panel") {
    S.panel = k;
  } else if (act === "account") {
    subModal(k);
    return;
  } else if (act === "register") {
    show(
      "登记本机订阅",
      "<p>演示由本机官方 CLI 登录。无需填写口令或密钥。</p>" +
        select(
          "newLink",
          [
            ["altClaude", "Claude · 测试 / Sandbox"],
            ["altCodex", "Codex · 测试 / Sandbox"],
          ],
          "altClaude",
          "待登记账号",
        ) +
        "<small>只登记配置引用。通过身份核验后才可用于新任务。</small>" +
        dbtn("enroll", "模拟登记", "primary"),
    );
    return;
  } else if (act === "remove") {
    show(
      "解除配置绑定",
      "<p>仅移除 " +
        envName(h) +
        " 上 " +
        account(k) +
        " 的工作台登记。不会删除原生登录文件和历史。</p>" +
        dbtn("unbind:" + k, "确认解绑", "ghost"),
    );
    return;
  } else if (["default", "mute", "expire", "verify", "refresh", "unbind"].includes(act)) {
    const a = getSub(k);
    if (act === "default") {
      if (deskBlock(k, h)) return;
      S.defaults[h][accounts[k][0]] = k;
      render();
      toast("只更新本机 " + accounts[k][0] + " 新建默认，已启动的账号不变。");
      return;
    }
    if (act === "mute") S.muted[key] = !S.muted[key];
    if (act === "expire") S.revoked[key] = true;
    if (act === "verify") {
      S.revoked[key] = false;
      S.detached[key] = false;
      if (a.plan === "待核验") a.plan = "已验证";
    }
    if (act === "unbind") {
      S.detached[key] = true;
      if (isDefault(k)) S.defaults[h][accounts[k][0]] = "";
    }
    if (act === "refresh") {
      a.stamp = "14:15";
      if (a.short == null)
        Object.assign(a, { short: 21, week: 15, reset: "18:45", weekEnd: "12 月 13 日" });
    }
    render();
    subModal(k);
    return;
  } else if (act === "create" || act === "new") {
    startJob(k);
    return;
  } else if (act === "select" || act === "find") {
    const y = getJob(k);
    S.focus = y.id;
    S.panel = "run";
    if (act === "find") {
      S.view = "home";
      S.filter = y.folded ? "hidden" : "all";
      S.proj = "all";
      if (y.h !== sid()) S.scope = "all";
    }
  } else if (act === "next") {
    const q = allJobs()
      .filter(attention)
      .sort((a, b) => phase(a)[2] - phase(b)[2]);
    S.filter = "all";
    S.focus = q[(q.findIndex((x) => x.id === S.focus) + 1) % q.length]?.id;
    if (job()?.folded) S.filter = "hidden";
    S.panel = "run";
  } else if (act === "search") {
    show(
      "快速查找",
      '<input id="deskQuery" type="search" aria-label="全局搜索" placeholder="标题、分支、编号、账号或项目"><div id="results" class="column"></div>',
    );
    deskSearch();
    $("#deskQuery").focus();
    return;
  } else if (act === "trace") {
    const y = getJob(k),
      n = y.usage || 0,
      out = Math.floor(n * 0.23),
      input = n - out;
    show(
      "用量明细 · " + esc(y.title),
      `<p>${envName(y.h)} · ${y.source === "普通终端" ? "历史账号未知" : account(y.a)}</p><div class="terminal">${n ? "示例轮次　" + y.native + " / turn-01\n输入　" + input + "（含缓存读取 " + Math.floor(input / 3) + "）\n输出　" + out + "\n共计　" + n + " tokens" : "没有可用读数"}</div><p>当前示例只记一轮。未按 API 价格估算，不代表订阅账单或可用余额。</p>${dbtn("find:" + y.id, "定位工作区", "primary")}`,
    );
    return;
  } else if (!t) return;
  else if (act === "locate") {
    show(
      "核对执行目标",
      locate(t) +
        "<p>运行预设　" +
        (t.profile || "常规开发") +
        " · " +
        (t.model || "沿用 CLI") +
        " · 推理" +
        (t.reason || "默认") +
        "</p><p>实例绑定的账号不会跟随新建默认改变。</p>",
    );
    return;
  } else if (act === "chat") {
    openSession(t);
    return;
  } else if (["review", "finish", "stop"].includes(act)) {
    S.id = t.id;
    S.project = t.project;
    S.pin = available(t);
    control(act);
    return;
  } else if (act === "fold") {
    t.folded = !t.folded;
    S.filter = "all";
    S.panel = "run";
    toast(t.folded ? "已收起，筛选「已收起」可找回。" : "已恢复显示");
  } else if (act === "ack") {
    t.unread = false;
    toast("已记录查阅，未修改代码或发布。");
  } else if (act === "diffScope") {
    t.scopeAll = !t.scopeAll;
  } else if (act === "note") {
    show(
      "行批注 · L17",
      "<p>仅加入当前快照 v" +
        t.rev +
        ' 的审阅清单。</p><textarea id="lineText" maxlength="500" aria-label="意见" rows="4" placeholder="写下要检查的问题"></textarea><small class="bad" id="noteErr"></small>' +
        dbtn("saveNote", "保存批注", "primary"),
    );
    return;
  } else if (act === "stale") {
    t.rev++;
    toast("工作树已变化，旧批注须重新定位。");
  } else if (act === "bundle") {
    if (t.notes.some((n) => n.rev !== t.rev)) {
      show(
        "批注已过期",
        "<p>文件快照已改变。请回到新版本核对行号，旧内容保留在本地。</p>" +
          dbtn("retire", "收起旧批注，重新审阅", "ghost"),
      );
      return;
    }
    t.draft = [t.draft, ...t.notes.map((v) => "[" + t.branch + " · v" + v.rev + " · L17] " + v.text)]
      .filter(Boolean)
      .join("\n");
    t.notes = [];
    deskAction("draft");
    return;
  } else if (act === "retire") {
    t.retired = [...(t.retired || []), ...t.notes];
    t.notes = [];
  } else if (act === "draft") {
    show(
      "本轮草稿 · 不自动发送",
      "<p>" +
        esc(t.title) +
        " · " +
        jobAccount(t) +
        "</p>" +
        '<textarea id="draftText" aria-label="暂存的提示" rows="5" placeholder="运行结束后，在会话中确认发送">' +
        esc(t.draft) +
        '</textarea><div class="end">' +
        dbtn("deleteDraft", "撤回草稿", "ghost") +
        dbtn("saveDraft", "保存草稿", "primary") +
        "</div>",
    );
    return;
  } else if (act === "deleteDraft") {
    t.draft = "";
  } else if (act === "handoff") {
    startJob(
      S.defaults[t.h][accounts[t.a][0] === "Codex" ? "Claude" : "Codex"] ||
        (accounts[t.a][0] === "Codex" ? "work" : "open"),
      t,
    );
    return;
  } else if (act === "split") {
    show(
      "只读对照 · 选择另一条会话",
      allJobs()
        .filter((x) => x !== t)
        .map((y) => dbtn("compare:" + y.id, esc(y.title) + " · " + jobAccount(y), "option"))
        .join("") || "当前筛选下没有其他会话。",
    );
    return;
  } else if (act === "compare") {
    show(
      "对照末条记录 · 两侧只读",
      '<div class="pairRead">' +
        [t, getJob(k)]
          .map(
            (y) =>
              "<section><b>" +
              esc(y.title) +
              '</b><p class="small">' +
              jobAccount(y) +
              "</p><p>" +
              esc(y.events.at(-1)[1]) +
              "</p></section>",
          )
          .join("") +
        "</div>" +
        dbtn("chat", "返回原会话", "ghost"),
    );
    return;
  } else if (act === "launch") {
    let port = S.items.some((y) => y.port === 5174) ? 5175 : 5174;
    show(
      "端口已占用",
      "<p>5173 已有其他进程，保留该进程。当前工作树建议用 " +
        port +
        '。</p><div class="terminal">' +
        esc(path(t)) +
        "\n$ pnpm dev --port " +
        port +
        "</div>" +
        dbtn("start:" + port, "确认模拟启动", "primary"),
    );
    return;
  } else if (act === "start") t.port = Number(k);
  else if (act === "halt") {
    t.port = null;
  } else if (act === "capture") {
    t.draft = [t.draft, "[localhost:" + t.port + "/login · button] 继续登录 · 144 × 36 px"]
      .filter(Boolean)
      .join("\n");
    deskAction("draft");
    return;
  }
  render();
  if (["select", "find", "next"].includes(act) && app.clientWidth < 1060)
    $(".inspector")?.scrollIntoView({ block: "nearest" });
}
document.addEventListener("input", (e) => {
  if (e.target.id === "deskQuery") deskSearch();
  if (["dTitle", "dBranch"].includes(e.target.id)) previewJob();
});
document.addEventListener("change", (e) => {
  const el = e.target;
  if (["dHost", "dCli"].includes(el.id)) fillAccounts();
  if (el.id === "dPreset") {
    $("#dModel").value = el.value === "代码审阅" ? "高能力模型" : "沿用 CLI";
    $("#dReason").value = el.value === "代码审阅" ? "高" : "默认";
  }
  if (["dProject", "dHost", "dCli", "dIso", "dAcct", "dPreset", "dModel", "dReason"].includes(el.id))
    previewJob();
  if (el.id === "deskFilter") {
    S.filter = el.value;
    S.panel = "run";
    render();
  }
  if (el.id === "deskProject") deskAction("project:" + el.value);
  if (el.id === "period") {
    S.period = el.value;
    render();
  }
  if (el.id === "usageFilter") {
    S.usageFilter = el.value;
    render();
  }
});
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !modal.open && S.paired) {
    e.preventDefault();
    deskAction("search");
  }
});
const entryScene = { "#terminal": "terminal", "#limitTurn": "limitTurn", "#partial": "partial" }[location.hash];
if (entryScene) {
  configure(entryScene);
  if (innerWidth <= 600) {
    S.role = "phone";
    render();
  }
} else {
  reset();
}
