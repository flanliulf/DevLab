"use strict";

// 所有读数来自当前演练。只读视图可以切换，但不向执行端发送输入。
function activitySummary(rows) {
  if (S.view !== "home") return "";
  const visible = rows.filter(t => !t.folded && online(t));
  const counters = [
    ["approval", "待审批", visible.filter(t => t.status === "approval").length],
    ["running", "运行中", visible.filter(t => t.status === "running").length],
    ["result", "结果待查阅", visible.filter(t => t.unread).length],
  ];
  return '<div role="group" class="activitySummary" aria-label="当前范围任务状态">' +
    counters.map(([key, label, count]) =>
      b("field-filter:" + key, '<strong>' + count + '</strong> ' + label,
        (S.filter === key ? "active " : "") + key, 'aria-pressed="' + (S.filter === key) + '"')
    ).join("") + "</div>";
}

function facts(rows) {
  return '<dl class="fieldFacts">' + rows.map(([term, value]) =>
    "<dt>" + esc(term) + "</dt><dd>" + esc(value) + "</dd>"
  ).join("") + "</dl>";
}
function snapshot(t) {
  const rows = [
    ["执行位置", envName(t.h) + " · " + path(t)],
    ["分支与编号", t.branch + " · " + t.native],
    ["待处理事项", phase(t)[0] + (t.status === "approval" ? " · " + t.req + " · " + t.command : "")],
    ["本轮账号", t.issue === "login" || t.issue === "mismatch" ? "需要原机重新核验" : jobAccount(t)],
    ["终端来源", t.source],
    ["服务与窗格", t.terminalRestart ? "herdr · Core · office-win / dev-03（演示）" : "未核验服务实例，只读原生记录"],
    ["输入权", t.status === "external" ? "外部终端持有" : "查看器只读"],
  ];
  show("只读快照 · " + esc(t.title), facts(rows) +
    "<p>快照只读取已收录的输出。原窗格保持焦点与尺寸。</p><pre class='console'>" +
    esc(t.events.at(available(t) - 1)?.[1] || "暂无记录") + "</pre>" +
    b("desk-find:" + t.id, "回到任务", "ghost"));
}

function terminalReport(t) {
  if (!t.terminalRestart) return;
  const reachable = online(t);
  show("终端服务重启后的现场", facts([
    ["执行环境", envName(t.h) + " · " + path(t)],
    ["服务实例与窗格", "herdr · Core · office-win / dev-03（演示）"],
    ["终端实例", reachable ? "后台服务已重新上线，旧进程已退出" : "原机离线，实时状态未知"],
    ["原生讨论", t.native + (t.bound && reachable ? " · 已核验并恢复" : " · 归档可读，待核验")],
    ["测试监听器", reachable ? (t.watcher ? "已由人单独启动" : "已退出，等待手动启动") : "当前未知"],
    ["本轮身份", t.bound && reachable ? account(t.a) : "待在原机核对"],
  ]) + (!phone() && reachable && t.bound && !t.watcher
    ? b("field-startWatcher", "模拟启动本工作区监听器", "primary") : "") +
    b("close", "回到会话", "ghost"));
}

function integrationPanel(h) {
  if (!Object.hasOwn(hosts,h)) return;
  const entry = S.integrations[h] || "off";
  const writable = S.role === h && online({h});
  const status = {on:"已启用", off:"未启用", edited:"检测到用户修改", retained:"已停用，保留用户修改"}[entry];
  show("终端集成 · " + envName(h), facts([
    ["执行环境", hosts[h][1] + " · " + hosts[h][2]],
    ["状态回报", status],
    ["登记范围", "此环境的示例 CLI 配置，仅登记回栈状态钩子"],
    ["读取范围", "窗格状态、原生编号与目录。订阅额度另行刷新"],
    ["配置位置（样例）", h === "win" ? "%USERPROFILE%\\.claude\\settings.json" : "~/.claude/settings.json"],
  ]) + "<p>只看额度可以继续使用原终端。启用集成后，停用时逐项核对写入记录。</p>" +
    (writable ? (entry === "on" || entry === "edited"
      ? b("field-disableHook:" + h, "停用并核对清理结果", "ghost") +
        (entry === "on" ? b("field-editHook:" + h, "模拟用户修改配置", "ghost") : "")
      : entry === "off" ? b("field-enableHook:" + h, "模拟登记状态钩子", "primary") :
        "<p>自定义条目已保留，等待用户在原机复核。</p>") :
      "<p>可在已上线的原执行环境管理此集成。</p>") + b("host-" + h, "返回执行环境", "ghost"));
}
function chooseAlternate(origin) {
  const options = Object.keys(S.subs)
    .filter(k => k !== origin.a && accounts[k][0] === accounts[origin.a][0] && !deskBlock(k,origin.h))
    .map(k => [k, account(k)]);
  show("选择新会话账号", facts([
    ["原会话", origin.native + " · " + account(origin.a)],
    ["执行目标", envName(origin.h) + " · " + path(origin) + " · " + origin.branch],
    ["交接范围", "只沿用项目位置。历史、指令和草稿均为空"],
  ]) + (options.length ? "<label>新会话计费账号" + select("alternateAccount",
    [["","请选择账号"], ...options], "", "新会话计费账号") + "</label><p id='altError' role='alert'></p>" +
    b("field-newAccount", "创建独立会话", "primary") : "<p>本环境没有其他可用的同服务商登录配置。</p>"));
}
function newAlternate(origin) {
  const key = $("#alternateAccount")?.value;
  if (!key || key === origin.a || accounts[key]?.[0] !== accounts[origin.a][0] || deskBlock(key,origin.h)) {
    $("#altError").textContent = "请选择本环境已核验的其他账号。";
    return;
  }
  const existing = S.items.find(t => t.parent === origin.id && t.alternate && t.a === key);
  if (existing) { close(); openSession(existing); return; }
  const occupied = S.items.some(t => t.h === origin.h && path(t) === path(origin) &&
    ["approval","running","external","unknown"].includes(t.status));
  if (occupied) { $("#altError").textContent = "目录仍有运行、占用或待核的任务，请先在原机确认。"; return; }
  const t = mk(Math.max(...S.items.map(v => v.id)) + 1, origin.title + " · " + accounts[key][1],
    origin.h, key, origin.branch, "工作台", [["event","新账号已核验。等待输入第一条提示。"]], "idle", origin.project);
  Object.assign(t,{bound:true, root:path(origin), alternate:true, parent:origin.id, profile:"常规开发", usage:0, rev:1});
  S.items.unshift(t);
  close();
  openSession(t);
  toast("新编号 " + t.native + " · 已发送 0 条提示");
}

function fieldAction(action) {
  const [kind,key] = action.split(":");
  const t = cur();
  if (kind === "filter") {
    S.filter = S.filter === key ? "all" : key;
    S.focus = null;
    S.panel = "run";
    render();
    return;
  }
  if (kind === "snapshot") {
    const target = S.view === "history" && S.paired && (S.vault || t.h === S.role) && t.id === Number(key)
      ? t : allJobs().find(item => item.id === Number(key));
    if (target) snapshot(target);
    return;
  }
  if (kind === "integration") { integrationPanel(key); return; }
  if (phone()) return;
  if (["enableHook","editHook","disableHook"].includes(kind)) {
    if (S.role !== key || !online({h:key})) return;
    const entry = S.integrations[key] || "off";
    if (kind === "enableHook" && entry === "off") S.integrations[key] = "on";
    if (kind === "editHook" && entry === "on") S.integrations[key] = "edited";
    if (kind === "disableHook" && ["on","edited"].includes(entry)) S.integrations[key] = entry === "edited" ? "retained" : "off";
    integrationPanel(key);
    return;
  }
  if (kind === "refreshInfo") {
    if (!supported(key) || !online({h:sid()})) return;
    show("确认本次额度读取", facts([
      ["执行环境", envName(sid())], ["账号与组织", account(key)],
      ["读取对象", accounts[key][0] + " 官方 CLI 的本机登录状态"],
      ["服务目的地", accounts[key][0] === "Claude" ? "Anthropic 额度服务" : "OpenAI 额度服务"],
      ["影响", "登录过期时先回原机核验。其他设备只收到别名、窗口和采样时间"],
    ]) + b("desk-refresh:" + key, "模拟读取一次", "primary") + b("desk-account:" + key, "取消", "ghost"));
    return;
  }
  if (kind === "manifest" && S.vault) {
    const n = available(t);
    show("密文接收清单", facts([
      ["存储节点", "vault-home · 家庭 NAS"], ["连续提交范围", "#1 至 #" + n],
      ["缺口", n < t.events.length ? "#219–246 待补，附件块待传" : "本快照范围内连续"],
      ["最后备份", "12 月 6 日 03:00（演示）"],
    ]) + "<p>当前流以密文位置核对。阅读正文和附件需在已解锁的设备上操作。</p>" +
      b("role-db", "返回历史库", "ghost"));
    return;
  }
  if (!online(t)) return;
  if (kind === "startWatcher" && t.terminalRestart && t.bound) { t.watcher = true; terminalReport(t); }
  if (kind === "chooseAccount" && t.issue === "quota") chooseAlternate(t);
  if (kind === "newAccount" && t.issue === "quota") newAlternate(t);
  if (kind === "settleElsewhere" && t.status === "approval") {
    t.status = "running";
    t.events.push(["event", t.req + " · 原 CLI 已允许一次，测试运行中。"]);
    render();
    show("此请求已处理", facts([["请求", t.req],["处理端", "原 CLI · " + envName(t.h)],["结果", "允许一次 · 决定 1 条"]]) +
      b("close","返回任务","primary"));
  }
}


function approvalAttributes(task) {
  return 'data-task="' + esc(task.id) + '" data-request="' + esc(task.req) + '"';
}
