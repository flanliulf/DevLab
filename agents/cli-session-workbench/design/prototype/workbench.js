"use strict";
const $ = (s) => document.querySelector(s),
  app = $("#app"),
  modal = $("#modal");
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const paths = {
  pc: "M3 4h18v13H3z M12 17v4 M8 21h8",
  mac: "M4 5h16v12H4z M2 20h20",
  phone: "M6 2h12v20H6z M11 18h2",
  db: "M3 6c0-5 18-5 18 0s-18 5-18 0v12c0 5 18 5 18 0V6 M3 12c0 5 18 5 18 0",
  terminal: "M3 4h18v16H3z M7 9l3 3-3 3 M13 15h4",
  play: "M6 3v18l14-9z",
  plus: "M12 5v14M5 12h14",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
  filter: "M3 7h7m4 0h7M3 17h11m4 0h3M10 4v6m8 4v6",
  branch: "M6 3v12m0 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm0 0c0-6 12 0 12-7m0 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  user: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0",
  lock: "M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3 M12 15v2",
  menu: "M3 6h18M3 12h18M3 18h18",
  close: "M6 6l12 12M6 18L18 6",
  reset: "M4 10a8.5 8.5 0 1 1 1 7 M4 4v6h6",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 11v5m0-9v.5",
  send: "M12 20V4m-7 7 7-7 7 7",
  spark: "M12 2v20M2 12h20M5 5l14 14M19 5 5 19M8 3l8 18M3 8l18 8M16 3 8 21M3 16l18-8",
  check: "M4 12l5 5L20 6",
  power: "M12 2v9M6 5a9 9 0 1 0 12 0",
  folder: "M3 5h7l2 3h9v12H3z",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2",
};
const i = (k) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + paths[k] + '"/></svg>';
const logo =
  '<svg class="logo" viewBox="0 0 34 34" aria-hidden="true"><rect width="34" height="34" rx="10" fill="#5948c5" stroke="none"/><path d="m8 10 8 7-8 7m11 0h7M18 10h8" stroke="white" stroke-width="2.6"/></svg>';
const b = (act, label, cls = "", extra = "") =>
  '<button type="button" data-a="' + act + '" class="' + cls + '" ' + extra + ">" + label + "</button>";
const badge = (v, cls = "") => '<span class="pill ' + cls + '">' + v + "</span>";
const iconBtn = (a, k, t, cls = "") => b(a, i(k), cls, 'title="' + t + '" aria-label="' + t + '"');
const opt = (arr, v) =>
  arr
    .map(
      ([key, label]) =>
        '<option value="' + key + '" ' + (key === v ? "selected" : "") + ">" + label + "</option>",
    )
    .join("");
const select = (id, list, v, title) =>
  '<select aria-label="' + title + '" id="' + id + '">' + opt(list, v) + "</select>";
const dot = (label, color = "subtle") =>
  '<span class="' + color + '"><i class="dot"></i> ' + label + "</span>";
const hosts = {
  win: ["办公室 PC", "Windows 原生", "D:\\work\\DevLab", "pc"],
  mac: ["家里 Mac", "macOS", "~/Repos/DevLab", "mac"],
  wsl: ["办公室 PC", "WSL · Ubuntu", "/home/lin/DevLab", "terminal"],
};
const roles = [
  ["mac", "家里 Mac"],
  ["win", "办公室 PC"],
  ["wsl", "WSL"],
  ["phone", "手机"],
  ["db", "共享历史库"],
];
const projects = [
  ["dev", "DevLab · 3 个副本"],
  ["fork", "DevLab · fork"],
  ["git", "Atlas · GitLab"],
];
const accounts = {
  work: ["Claude", "工作", "Studio"],
  personal: ["Claude", "个人", "个人空间"],
  open: ["Codex", "个人", "Lab"],
  team: ["Codex", "工作", "Studio"],
};
const account = (k) => accounts[k].join(" · ");
const platform = (h) => (h === "wsl" ? "PC / WSL" : hosts[h][0]);
function history() {
  const pairs = [
    ["登录重定向", "回调地址"],
    ["会话续期", "刷新令牌"],
    ["并发请求", "请求锁"],
    ["登录超时", "时钟偏差"],
    ["过期令牌", "失效状态"],
    ["退出登录", "Cookie 清理"],
    ["多端登录", "设备标识"],
    ["访客登录", "默认权限"],
  ];
  const phases = [
    "定位入口",
    "梳理调用链",
    "检查参数",
    "核对前置条件",
    "构造空值",
    "构造边界值",
    "模拟慢响应",
    "对比旧版本",
    "复核错误码",
    "记录复现步骤",
    "检查测试夹具",
    "复查日志",
    "验收回归用例",
    "整理变更范围",
    "汇总风险",
    "整理交接",
  ];
  const a = Array.from({ length: 246 }, (_, j) => {
    const n = j >> 1,
      [topic, obj] = pairs[n % 8],
      stage = phases[Math.floor(n / 8)];
    return [
      j % 2 ? "bot" : "me",
      j % 2
        ? topic +
          "的「" +
          stage +
          "」检查已记录。" +
          obj +
          "对应样例 " +
          String(n + 1).padStart(3, "0") +
          "，保留在回归清单中。"
        : "针对" + topic + "，请先做「" + stage + "」。重点看" + obj + "。",
    ];
  });
  a[0][1] = "请排查登录失败。先读测试和日志，不要修改代码。";
  a[1][1] = "我先检查登录回调、令牌刷新和会话失效三个路径，记录可复现的失败用例。";
  a[120][1] = "上一次登录测试为什么会失败？只重跑失败的用例。";
  a[121] = [
    "bot",
    "我重跑了过期令牌用例。接口返回了 401，测试仍然期待 200。下面是这次运行的完整输出。",
    "tool",
  ];
  a[122][1] = "这个 401 是预期行为吗？先核对接口约定。";
  a[123][1] =
    "是的。访问令牌过期后，客户端应该先刷新令牌，再重试原请求。当前测试跳过了刷新步骤，直接断言登录成功。";
  a[124][1] = "列出需要补充的断言，暂时保留现场。";
  a[125][1] = "先断言首次请求返回 401，再验证只发出一次刷新请求，最后检查重试返回 200。";
  a[244][1] = "总结一下，周一从哪里继续？";
  a[245][1] = "周一先补刷新步骤，再跑 auth.expired_token。原始失败输出在第 122 条。尚未改动代码。";
  return a;
}
const mk = (id, title, h, a, branch, source, events, status = "idle", project = "dev") => ({
  id,
  title,
  h,
  a,
  branch,
  source,
  events,
  status,
  project,
  draft: "",
  bound: false,
  issue: "",
  native:
    { 1: "c91a0f42", 2: "7efb23a1", 3: "58bc029e", 4: "9a124b5c", 5: "60f00c81", 6: "3b85a01a" }[id] ||
    "new-" + id,
});
let S, tid;
function reset() {
  S = {
    paused: {},
    role: innerWidth <= 600 ? "phone" : "mac",
    pc: false,
    vault: true,
    paired: true,
    partial: false,
    lost: false,
    id: 1,
    project: "dev",
    pin: 121,
    q: "",
    filters: ["", "", "", ""],
    serial: 0,
    items: [
      mk(1, "排查登录失败", "win", "work", "fix/auth-refresh", "herdr + 原生记录", history()),
      mk(
        2,
        "复核迁移脚本",
        "mac",
        "open",
        "feat/migrate",
        "工作台",
        [
          ["me", "检查迁移脚本，先确认差异。"],
          ["bot", "发现一处字段类型发生变化。需要运行本地校验脚本。"],
          ["event", "等待批准 · npm run verify:migration"],
        ],
        "approval",
      ),
      mk(
        3,
        "梳理缓存失效条件",
        "wsl",
        "open",
        "perf/cache",
        "普通终端",
        [
          ["me", "整理缓存失效的入口。"],
          ["bot", "三个入口都使用相同的仓库前缀。"],
        ],
        "external",
      ),
      mk(
        4,
        "清理旧版配置",
        "mac",
        "personal",
        "main",
        "普通终端",
        [
          ["me", "记录旧版配置位置。"],
          ["bot", "已整理需要人工确认的配置清单。"],
        ],
        "external",
      ),
      mk(
        5,
        "试验登录页改版",
        "mac",
        "personal",
        "design",
        "工作台",
        [
          ["me", "只看 fork 的改动。"],
          ["bot", "已切到独立仓库 lin/DevLab。"],
        ],
        "idle",
        "fork",
      ),
      mk(
        6,
        "核对发布清单",
        "mac",
        "open",
        "release",
        "工作台",
        [
          ["me", "检查发布清单。"],
          ["bot", "已找到 GitLab 项目的发布说明。"],
        ],
        "idle",
        "git",
      ),
    ],
  };
  initDesk();
  S.items[1].command = "npm run verify:migration";
  S.items[1].req = "req-000";
  S.items[1].bound = true;
  render();
}
const cur = () => S.items.find((x) => x.id === S.id);
const online = (x) => x.h === "mac" || (S.pc && !(x.h === "wsl" && S.wslOff));
const phone = () => S.role === "phone";
const path = (x) => x.root || basePath(x);
const basePath = (x) =>
  x.project === "dev" ? hosts[x.h][2] : x.project === "fork" ? "~/Forks/DevLab" : "~/Repos/Atlas";
const repo = (x) =>
  ({
    dev: "github.com / studio / DevLab",
    fork: "github.com / lin / DevLab",
    git: "gitlab.lan / team / Atlas",
  })[x.project];
const group = (x) => (x.project === "git" ? "Atlas" : "DevLab");
const available = (x) => (S.partial && x.id === 1 ? 218 : x.events.length);
const mode = (x) =>
  x.status === "unknown"
    ? "回执待核"
    : !online(x)
      ? "已离线"
      : x.issue
        ? "需核对"
        : {
            approval: "待审批",
            running: "运行中",
            external: "仅可读",
            idle: x.bound ? "已连接" : "可恢复",
          }[x.status];
const color = (x) =>
  !online(x)
    ? "subtle"
    : x.issue || ["approval", "unknown"].includes(x.status)
      ? "warn"
      : x.status === "external"
        ? "subtle"
        : "good";
const issue = {
  moved: "目录已移动，原路径不存在。",
  login: "账号登录已过期，请在原电脑重新登录。",
  missing: "原生记录已删除，无法按原编号恢复。",
  multi: "找到两条候选记录，不能确定是哪一条。",
  occupied: "原会话已被外部进程占用，无法安全接管。",
  mismatch: "当前是个人账号，与目标工作账号不符。",
  quota: "本轮账号额度已用尽。请等待窗口重置。",
};
function toast(msg) {
  const el = $("#toast");
  clearTimeout(tid);
  el.textContent = msg;
  tid = setTimeout(() => (el.textContent = ""), 3000);
}
function show(title, body) {
  modal.innerHTML =
    '<header><h2 id="modalTitle">' +
    title +
    "</h2>" +
    iconBtn("close", "close", "关闭") +
    "</header><article>" +
    body +
    "</article>";
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
  modal.querySelector("button").focus();
}
function close() {
  if (modal.open) modal.close();
  modal.innerHTML = "";
  $("#toast").textContent = "";
}
function sim() {
  $("#sim").innerHTML =
    '<div class="demo">' +
    i("play") +
    '<span>模拟演示</span></div><div class="switch">' +
    roles
      .map(([k, n]) =>
        b(
          "role-" + k,
          i(hosts[k]?.[3] || k) + n,
          S.role === k ? "selected" : "",
          'aria-pressed="' + (S.role === k) + '"',
        ),
      )
      .join("") +
    '</div><div class="grow"></div>' +
    b("power", i("power") + (S.pc ? "PC 关机" : "PC 上线"), "power") +
    select(
      "scene",
      [
        ["", "场景演练"],
        ["solo", "本机单独使用"],
        ["history", "跨机关机读历史"],
        ["pair", "首次配对"],
        ["partial", "断电缺尾"],
        ["lost", "回执丢失"],
        ["vault", "历史库中断"],
        ["moved", "原目录移动"],
        ["mismatch", "账号不符"],
        ["login", "登录过期"],
        ["missing", "记录删除"],
        ["multi", "多条候选"],
        ["occupied", "外部占用"],
        ["quota", "额度用尽"],
        ["approval", "跨端审批"],
        ["live", "原进程重连"],
        ["terminal", "终端服务重启"],
        ["limitTurn", "工作账号本轮触限"],
        ["wslOff", "WSL 已停止"],
      ],
      "",
      "场景演练",
    ) +
    b("reset", i("reset") + "<span>重置</span>", "reset", 'aria-label="重置"');
}
function list() {
  const [h, c, a, t] = S.filters;
  const rows = S.items.filter(
    (x) =>
      x.project === S.project &&
      (!h || x.h === h) &&
      (!c || accounts[x.a][0] === c) &&
      (!a || (x.a === a && x.source !== "普通终端") || (a === "unknown" && x.source === "普通终端")) &&
      (!t || (t === "today") === (x.id !== 1 || x.events.length > 246)) &&
      [x.title, x.branch, x.native, platform(x.h), x.source]
        .join(" ")
        .toLowerCase()
        .includes(S.q.toLowerCase()),
  );
  return (
    rows
      .map((x) =>
        b(
          "session-" + x.id,
          "<strong>" +
            esc(x.title) +
            '</strong><div class="line"><span><b class="agent ' +
            (accounts[x.a][0] === "Codex" ? "" : "claude") +
            '">' +
            accounts[x.a][0] +
            "</b> " +
            platform(x.h) +
            "</span>" +
            dot(mode(x), color(x)) +
            "</div>",
          "session " + (x.id === S.id ? "current" : ""),
        ),
      )
      .join("") || '<div class="empty">没有匹配的会话。' + b("clear", "清除筛选", "link") + "</div>"
  );
}
function nav() {
  return (
    '<nav><div class="brand line"><div class="row">' +
    logo +
    "回栈 <small>ADE</small></div>" +
    iconBtn("new", "plus", "新建会话", "primary") +
    '</div><div class="sidehead">' +
    b("desk-home", i("terminal") + "开发总览", "ghost returnDesk") +
    select("project", projects, S.project, "选择项目") +
    '<div class="search">' +
    i("search") +
    '<input aria-label="搜索会话" class="query" placeholder="搜索会话、分支或编号" value="' +
    esc(S.q) +
    '"></div></div><div class="filters line"><b>项目会话</b>' +
    b("filters", i("filter") + "筛选" + (S.filters.some(Boolean) ? " · 已启用" : "")) +
    '</div><div class="list">' +
    list() +
    '</div><div class="foot">' +
    b(
      "devices",
      i("pc") + "执行环境<small>" + (S.pc ? (S.wslOff ? "2" : "3") : "1") + " / 3 在线</small>",
    ) +
    b("accounts", i("user") + "账号与额度") +
    b(
      "storage",
      i("db") +
        '共享历史库<small class="' +
        (S.vault ? "good" : "warn") +
        '">' +
        (S.vault ? "已连接" : "已断开") +
        "</small>",
    ) +
    "</div></nav>"
  );
}
function meter(n) {
  return '<div class="meter"><i style="width:' + n + '%"></i></div>';
}
function aside(x) {
  const n = available(x),
    pct = (n / x.events.length) * 100,
    offline = !online(x),
    unk = x.status === "external",
    a = accounts[x.a];
  return (
    "<aside>" +
    (!S.vault
      ? "<section><h3>仅本机可读</h3><p>历史库未连接，无法核实远端已保存的位置。本机新增记录待同步。</p></section>"
      : "<section><h3>" +
        i("db") +
        '历史保存</h3><div class="line">' +
        badge(
          !S.vault ? "待同步" : n < x.events.length ? "部分保存" : "已完整保存",
          !S.vault || n < x.events.length ? "warn" : "good",
        ) +
        '<span class="mono">' +
        n +
        " / " +
        x.events.length +
        ' 条</span></div><div class="ruler" style="--saved:' +
        pct +
        '%"><i style="left:' +
        Math.min(98, Math.max(0, ((S.pin - 1) / Math.max(x.events.length - 1, 1)) * 100)) +
        '%"></i></div><div class="scale line"><span>001</span><span>↑ ' +
        String(S.pin).padStart(3, "0") +
        "</span><span>" +
        String(x.events.length).padStart(3, "0") +
        "</span></div><p>家庭 NAS · " +
        (x.id === 1 && n <= 246 ? "12 月 4 日 " + (n === 218 ? "18:02" : "18:20") : "今天 · 最近快照") +
        "</p><p>" +
        (n < x.events.length ? "尾部 28 条待原机补齐。" : "已校验本次快照的连续记录。") +
        "</p>" +
        b("proof", "查看保存详情 →", "link gap") +
        "</section>") +
    '<section><div class="line"><h3>' +
    i(hosts[x.h][3]) +
    "执行位置</h3>" +
    badge(offline ? "已离线" : "在线", offline ? "" : "good") +
    "</div><b>" +
    hosts[x.h][0] +
    "</b><p>" +
    hosts[x.h][1] +
    '</p><div class="terminal gap">' +
    path(x) +
    '</div><dl><dt>分支</dt><dd class="mono">' +
    x.branch +
    "</dd><dt>来源</dt><dd>" +
    x.source +
    '</dd><dt>原生 ID</dt><dd class="mono">' +
    x.native +
    "</dd><dt>历史账号</dt><dd>" +
    (x.source === "普通终端" ? "未知" : a[1] + " · " + a[2]) +
    "</dd></dl>" +
    b("local", "查看原机状态 →", "link gap") +
    "</section>" +
    "<section><h3>" +
    i("user") +
    "本轮账号</h3>" +
    (unk
      ? "<p>尚未绑定。当前登录不能证明历史归属。</p>"
      : '<div class="line"><b>' +
        a[0] +
        " · " +
        a[1] +
        "</b>" +
        badge(x.issue ? "待核验" : x.bound ? "已核验" : "待核验", x.bound && !x.issue ? "good" : "") +
        "</div><p>" +
        a[2] +
        "</p>" +
        quota(x)) +
    b("accounts", "账号与额度 →", "link gap") +
    "</section></aside>"
  );
}
function quota(x) {
  const a = getSub(x.a);
  if (a.short == null) return "<p>额度未知 · 无有效采样</p>";
  return (
    bars(x.a) + "<p>" + a.stamp + " 采样 · 短窗 " + a.reset + " 重置</p><p>周窗 " + a.weekEnd + " 重置</p>"
  );
}
function entry(x, e, j) {
  let [who, msg, tool] = e;
  const no = j + 1,
    isMe = who === "me",
    isEvent = who === "event",
    claude = accounts[x.a][0] !== "Codex",
    name = isMe ? "我" : claude ? "Claude Code" : "Codex";
  const tm =
    x.id === 1 && no <= 246
      ? new Date(Date.UTC(2026, 11, 4, 14, 15 + j)).toISOString().slice(11, 16)
      : "今天";
  return (
    '<div id="e' +
    no +
    '" class="entry ' +
    (isEvent ? "event" : "") +
    '" ' +
    (no === S.pin ? "data-pin" : "") +
    ">" +
    (isEvent
      ? ""
      : '<div class="avatar ' +
        (isMe ? "" : claude ? "bot" : "codex") +
        '">' +
        (isMe ? "我" : i(claude ? "spark" : "terminal")) +
        "</div>") +
    '<div class="body">' +
    (isEvent
      ? ""
      : '<div class="who"><b>' +
        name +
        "</b><time>" +
        tm +
        '</time><div class="grow"></div><small class="mono">#' +
        String(no).padStart(3, "0") +
        "</small></div>") +
    "<p>" +
    esc(msg) +
    "</p>" +
    (x.id === 1 && no === 246
      ? "<details><summary>附件 · report.txt</summary><pre>auth.expired_token\nexpected=200 actual=401\n1 failed, 23 deselected</pre></details>"
      : "") +
    (tool
      ? "<details " +
        (S.pin === 121 ? "open" : "") +
        "><summary>终端 · pytest　<span>失败 · exit 1</span></summary><pre>$ pytest -q tests/test_auth.py -k expired_token\n<em>FAIL  auth.expired_token</em>\nExpected 200  ·  Received 401\n<b>1 failed, 23 deselected in 0.42s</b></pre></details>"
      : "") +
    "</div></div>"
  );
}
function compose(x) {
  const target =
    platform(x.h) + " · " + accounts[x.a][0] + " " + accounts[x.a][1] + " / " + accounts[x.a][2];
  let state = (text, action = "", desc = "") =>
    '<div class="line"><div class="grow"><strong>' +
    text +
    '</strong><p class="meta">' +
    desc +
    "</p></div>" +
    action +
    "</div>";
  if (phone())
    return state(
      i("lock") + " 手机只读 · " + mode(x),
      (x.status === "approval" ? b("field-snapshot:" + x.id, "查看待批请求", "ghost") : b("details", "查看详情", "ghost")),
      platform(x.h) + " · " + hosts[x.h][1] + " · " + accounts[x.a][0],
    );
  if (x.h === "wsl" && S.pc && S.wslOff)
    return state(
      "Windows 在线 · WSL 已停止",
      b("wake", "模拟启动 WSL", "ghost"),
      "不会将 Linux 会话送到 Windows。",
    );
  if (!online(x))
    return state(
      i("lock") + " 原电脑离线，当前只能阅读",
      b("power", "模拟 PC 上线", "ghost"),
      "不会排队发送，也不会转到家里 Mac。",
    );
  if (available(x) < x.events.length)
    return state(
      "原机已上线 · 请先核对缺失记录",
      b("sync", "从原机补齐", "primary"),
      "不会向不完整的会话发送提示。",
    );
  if (x.issue === "quota")
    return state("本轮触限 · " + target, b("repair", "处理异常 · 查看选项", "primary"),
      "本轮已停止 · 5 小时窗口 " + getSub(x.a).reset + " 重置");
  if (x.issue) return state(issue[x.issue], b("repair", "处理异常", "ghost"), "仍可浏览已保存的历史。");
  if (x.status === "unknown")
    return state(
      "回执待核 · 已锁定重复发送",
      b("reconcile", "查询原机回执", "primary"),
      "请求 " + x.req + " · 不会自动重发。",
    );
  if (x.status === "external")
    return state(
      "仅可读 · 历史账号未知",
      b("local", "查看来源", "ghost"),
      "外部终端仍在运行，未取得输入权。",
    );
  if (x.status === "approval")
    return state("等待你批准 · " + target, b("review", "查看审批", "primary"), x.command);
  if (x.status === "running")
    return state(
      "正在运行 · " + target,
      '<div class="row">' + b("stop", "停止", "ghost") + b("finish", "模拟完成", "primary") + "</div>",
      "提示已送达 · " + x.req + " · 正在读取测试结果…",
    );
  if (deskBlock(x.a, x.h))
    return state(deskBlock(x.a, x.h), b("desk-ledger", "账号中心", "ghost"), "不会自动切号。");
  if (x.live && !x.bound)
    return state(
      "原 CLI 仍在运行 · " + target,
      b("check", "核对并重连", "primary"),
      "复用实例 proc-7，不启动新进程。",
    );
  if (!x.bound)
    return state("可恢复 · " + target, b("check", "核对并恢复", "primary"), "恢复时不会发送提示。");
  return (
    '<label><textarea aria-label="追问内容" rows="2" placeholder="继续追问，或输入要核对的问题…">' +
    esc(x.draft) +
    '</textarea></label><div class="line"><small>' +
    target +
    " · " +
    (getSub(x.a).short == null
      ? "额度未知"
      : "已用 " + getSub(x.a).short + "% · " + getSub(x.a).reset + " 重置") +
    " · " +
    x.native +
    "</small>" +
    b("send", "发送 " + i("send"), "primary") +
    "</div>"
  );
}
function render(scroll = true) {
  const restore = document.activeElement?.dataset?.a;
  const x = cur(),
    n = available(x);
  S.pin = Math.min(S.pin, n);
  sim();
  app.className = phone() ? "phone" : "";
  if (S.view !== "history" && S.paired) {
    drawDesk();
    return;
  }
  if (!S.paired || (!S.vault && (x.h !== S.role || phone() || S.noCache))) {
    app.innerHTML =
      '<main style="grid-column:1/-1;align-items:center;justify-content:center;padding:25px;text-align:center;gap:16px">' +
      logo +
      "<h1>" +
      (!S.paired ? "在新 Mac 打开共享历史库" : "共享历史库暂时不可达") +
      '</h1><p class="subtle">' +
      (!S.paired
        ? "先验证这台设备，再用恢复密钥解开历史。"
        : "这台新设备没有本地副本。原电脑上线也无法代替历史库。") +
      "</p>" +
      (!S.paired
        ? b("pair", "验证新 Mac", "primary")
        : b("reconnect", "恢复历史库连接", "primary") + b("desk-home", "打开本机总览", "ghost")) +
      "</main>";
    return;
  }
  const long = n > 120;
  app.innerHTML =
    nav() +
    '<main><div class="bar">' +
    iconBtn("menu", "menu", "项目与会话", "mobileOnly") +
    '<div class="grow"><div class="crumb">' +
    i("folder") +
    group(x) +
    "　/　" +
    i("branch") +
    x.branch +
    "</div><h1>" +
    esc(x.title) +
    "</h1></div>" +
    badge(mode(x), color(x)) +
    iconBtn("details", "info", "会话详情", "compactOnly") +
    "</div>" +
    '<div class="book"><div class="row">' +
    i("db") +
    " " +
    (long && n <= 246 ? "12 月 4 日 · " : "") +
    (!S.vault ? "本机可读 · 待同步" : n < x.events.length ? "仅保存至 #218" : "已保存 " + n + " 条") +
    '</div><div class="grow"></div>' +
    b("jump-1", "首条", S.pin === 1 ? "active" : "") +
    (long ? b("jump-121", "中段测试", S.pin === 121 ? "active" : "") : "") +
    b("jump-" + n, "末条", S.pin === n ? "active" : "") +
    "</div>" +
    (n < x.events.length
      ? '<div class="alert">断电前有 28 条未入库，附件 report.txt 仅有本地路径。' +
        (online(x) && phone() ? "请在电脑端补齐。" : "") +
        "</div>"
      : "") +
    '<div class="thread" tabindex="0" aria-label="会话时间线">' +
    x.events
      .slice(0, n)
      .map((e, j) => entry(x, e, j))
      .join("") +
    '</div><div class="compose">' +
    (x.terminalRestart ? b("terminalReport", "查看终端恢复结果", "ghost") : "") +
    compose(x) +
    "</div></main>" +
    aside(x);
  if (scroll) {
    const th = $(".thread"),
      el = $("#e" + S.pin);
    if (el) th.scrollTop = el.offsetTop - th.offsetTop;
  }
  if (restore) {
    const btn = Array.from(document.querySelectorAll("[data-a]")).find(
      (el) => el.dataset.a === restore && el.offsetParent,
    );
    if (btn) btn.focus({ preventScroll: true });
    else $(".thread")?.focus({ preventScroll: true });
  }
}

function locate(x) {
  return (
    "<dl><dt>执行电脑</dt><dd>" +
    hosts[x.h][0] +
    " · " +
    hosts[x.h][1] +
    "</dd><dt>执行端连接</dt><dd>" + (online(x) ? "原机在线" : "原机离线") +
    "</dd><dt>CLI 登录</dt><dd>" + (x.issue === "login" || S.revoked[keyOf(x.a,x.h)] ? "认证失效，需登录" :
      x.issue === "mismatch" ? "当前身份与目标不符" : online(x) && x.bound ? "已核验" : "等待原机核验") +
    "</dd><dt>仓库</dt><dd>" +
    repo(x) +
    '</dd><dt>实际目录</dt><dd class="mono">' +
    path(x) +
    '</dd><dt>分支</dt><dd class="mono">' +
    x.branch +
    '</dd><dt>原生 ID</dt><dd class="mono">' +
    x.native +
    (x.alternate ? "</dd><dt>来源会话</dt><dd>" + esc(getJob(x.parent).native) + " · 单独新建" : "") +
    "</dd><dt>本轮账号</dt><dd>" +
    (x.status === "external" ? "未指定" : account(x.a)) +
    "</dd></dl>"
  );
}
function openSession(x) {
  S.view = "history";
  S.noCache = false;
  S.focus = x.id;
  S.id = x.id;
  S.project = x.project;
  S.pin = x.id === 1 && x.events.length === 246 ? 121 : available(x);
  render();
}
function toggle() {
  S.pc = !S.pc;
  S.wslOff = false;
  for (const x of S.items.filter((x) => x.h !== "mac")) {
    x.bound = false;
    x.live = false;
    if (!S.pc && x.terminalRestart) x.watcher = false;
    if (!S.pc && ["running", "approval"].includes(x.status)) {
      x.status = "unknown";
      x.interrupted = true;
    }
  }
  render();
  toast(S.pc ? "Windows 与 WSL 已上线，需重新核对目标。" : "原电脑已关机，已保存历史仍可阅读。");
}
function configure(v) {
  const keepPhone = S?.role === "phone" && ["terminal", "limitTurn", "partial"].includes(v);
  close();
  reset();
  let x = cur();
  S.view = "history";
  S.role = keepPhone ? "phone" : "mac";
  if (v === "solo") {
    S.view = "home";
    S.vault = false;
    S.scope = "local";
    S.focus = 2;
    render();
    return;
  }
  if (v === "history") {
    render();
    return;
  }
  if (v === "terminal") {
    S.pc = true;
    x.terminalRestart = true;
  } else if (v === "limitTurn") {
    S.pc = true;
    x.issue = "quota";
    getSub(x.a).short = 100;
    x.events.push(["event", "工作账号本轮因 5 小时额度耗尽而停止。"]);
  } else if (v === "pair") S.paired = false;
  else if (v === "partial") {
    S.partial = true;
    S.pin = 218;
  } else if (v === "vault") {
    S.vault = false;
    S.noCache = true;
  } else if (v === "live") {
    S.pc = true;
    x.live = true;
    S.pin = 246;
  } else if (v === "wslOff") {
    S.pc = true;
    S.wslOff = true;
    S.id = 3;
    S.pin = 2;
  } else if (v === "approval") {
    S.id = 2;
    S.pin = 3;
    S.items[1].command = "npm run verify:migration";
  } else {
    S.pc = true;
    if (v === "lost") {
      S.lost = true;
      x.bound = true;
      x.draft = "继续分析上周那个失败的测试。";
      S.pin = 246;
    } else x.issue = v;
  }
  render();
  if (v === "quota") {
    getSub("work").short = 100;
    render();
  }
  if (v === "lost") toast("下一次发送将模拟丢失回执。");
}
function accountPanel() {
  show(
    "账号与额度",
    "<p>同一账号、组织和窗口采用最新有效读数。时间为模拟北京时间。</p>" +
      Object.keys(S.subs)
        .map(
          (k) =>
            '<section class="option"><b>' +
            account(k) +
            "</b>" +
            quota({ a: k }) +
            (["open", "work"].includes(k)
              ? "<details><summary>2 台电脑 · 显示 1 份额度</summary><p>家里 Mac　" +
                getSub(k).stamp +
                " · " +
                getSub(k).short +
                "%（采用）<br>办公室 PC　13:42 · " +
                (getSub(k).short - 4) +
                "%（旧值）</p></details>"
              : "") +
            "</section>",
        )
        .join("") +
      dbtn("ledger", "进入订阅账号", "ghost") +
      "<small>用量与订阅窗口分别计量。</small>",
  );
}
function vaultPanel() {
  if (!S.vault) {
    show("历史库未连接", "<p>本机可继续工作。</p>" + (phone() ? "" : dbtn("online", "恢复连接", "primary")));
    return;
  }
  show(
    "共享历史库 · 家庭 NAS",
    '<div class="line"><b>vault-home</b>' +
      badge("在线 · 模拟", "good") +
      '</div><p>服务端只保存密文和同步位置。下列统计不含项目名、消息或账号。</p><div class="terminal">已提交 ' +
      S.items.length +
      " 条会话流\n当前流已收至 #" +
      available(cur()) +
      "\n最近一次备份　12 月 6 日 03:00</div><p>密文可用不代表新设备已能解密。请在工作台核对保存详情。</p>" +
      (phone()
        ? "<small>手机只读。</small>"
        : b("field-manifest", "核对密文清单", "ghost") + b("disconnect", "模拟历史库中断", "ghost") + b("pairStart", "模拟新 Mac 首次配对", "primary")),
  );
}
function createPanel() {
  const offline = S.pc ? "" : " · 离线";
  show(
    "新建会话",
    "<label>项目" +
      select("newProject", projects, S.project, "新会话项目") +
      "</label><label>执行环境" +
      select(
        "newHost",
        [
          ["mac", "家里 Mac · macOS"],
          ["win", "办公室 PC · Windows" + offline],
          ["wsl", "办公室 PC · WSL" + (S.wslOff ? " · 已停止" : offline)],
        ],
        S.role,
        "新会话执行环境",
      ) +
      "</label><label>官方 CLI 与本轮账号" +
      select(
        "newAccount",
        Object.keys(accounts).map((k) => [k, account(k)]),
        S.defaults[S.role].Claude,
        "选择本轮账号",
      ) +
      '</label><label>会话标题<input id="newTitle" placeholder="例如，排查登录失败" maxlength="52"></label><div id="newPath" class="terminal"></div><div id="newErr" class="bad" role="alert"></div>' +
      b("create", "核对目标并新建", "primary"),
  );
  updatePath();
}
function updatePath() {
  const x = { h: $("#newHost").value, project: $("#newProject").value };
  $("#newPath").textContent =
    repo(x) +
    "\n" +
    (x.h !== "mac" && x.project !== "dev" ? "该环境没有本地副本" : path(x) + " · main") +
    "\n保留 CLI 默认审批";
  $("#newErr").textContent = "";
}
function devices() {
  show(
    "执行环境与采集范围",
    Object.entries(hosts)
      .map(([k, h]) =>
        b(
          "host-" + k,
          '<div class="line"><b>' +
            h[0] +
            " · " +
            h[1] +
            "</b>" +
            dot(online({ h: k }) ? "在线" : "离线", online({ h: k }) ? "good" : "subtle") +
            "</div><small>" +
            h[2] +
            "</small>",
          "option",
        ),
      )
      .join("") + "<p>仅扫描明确选择的项目与配置目录。Windows 和 WSL 各有独立的设备密钥和路径。</p>",
  );
}
function host(k) {
  const h = hosts[k];
  show(
    h[0] + " · " + h[1],
    "<p>" +
      h[2] +
      '</p><div class="terminal">官方 codex / claude · 模拟探测\n默认审批保留 · 工作台遥测关闭\n历史采集器　' +
      (!online({ h: k }) ? "离线" : S.paused[k] ? "已暂停" : "运行中") +
      "\n配置范围　工作 / 个人</div><p>来源为工作台、普通终端与 herdr。导入不会给终端发送输入。</p>" +
      (phone()
        ? "<small>手机仅查看状态。</small>"
        : !online({ h: k })
          ? S.pc
            ? b("wake", "模拟启动 WSL", "primary")
            : b("power", "模拟 PC 上线", "primary")
          : (S.paused[k] ? "" : b("scan-" + k, "重新扫描授权目录", "primary")) +
            b("scope-" + k, S.paused[k] ? "授权采集范围" : "管理采集范围", "ghost")) +
      b("field-integration:" + k, "查看终端集成", "ghost") +
      b("devices", "返回执行环境", "ghost"),
  );
}
function control(act) {
  if (act.startsWith("field-")) {
    fieldAction(act.slice(6));
    return;
  }
  if (act.startsWith("desk-")) {
    deskAction(act.slice(5));
    return;
  }
  const x = cur(),
    m = modal,
    at = (s) => m.querySelector("#" + s)?.value;
  if (act === "close") {
    close();
    return;
  }
  if (
    phone() &&
    /^(new|create|bind|scope-.+|grant-.+|pause-.+|scan-.+|wake|resume|check|send|allow|deny|review|released|stop|finish|sync|repair|fixed|reconcile|disconnect|pairStart)$/.test(
      act,
    )
  )
    return;
  if (act === "bind") {
    if (deskBlock(at("chosen"), x.h)) {
      show(
        "此账号暂不可用",
        "<p>" + esc(deskBlock(at("chosen"), x.h)) + "</p>" + b("released", "重选本轮账号", "ghost"),
      );
      return;
    }
    x.a = at("chosen");
    x.status = "idle";
    close();
    render();
    return;
  }
  if (act === "create") {
    const h = at("newHost"),
      p = at("newProject"),
      a = at("newAccount"),
      t = at("newTitle").trim();
    const err = !t
      ? "请输入会话标题。"
      : h !== "mac" && p !== "dev"
        ? "请选有副本的执行环境。"
        : !online({ h })
          ? "目标执行环境离线，无法创建。"
          : x.issue === "quota" && a === x.a
            ? "该账号额度已用尽。"
            : deskBlock(a, h);
    if (err) {
      $("#newErr").textContent = err;
      return;
    }
    const y = mk(
      S.items.length + 1,
      t,
      h,
      a,
      "main",
      "工作台",
      [["event", "原目录与账号已核验，等待第一条提示。"]],
      "idle",
      p,
    );
    y.bound = true;
    Object.assign(y, { profile: "常规开发", usage: 0, rev: 1 });
    S.items.unshift(y);
    S.filters = ["", "", "", ""];
    S.q = "";
    close();
    openSession(y);
    return;
  }
  if (act === "apply") {
    S.filters = ["fh", "fc", "fa", "ft"].map(at);
    close();
    render();
    if (innerWidth <= 720 || phone()) show("项目与会话", nav());
    return;
  }
  close();
  if (act.startsWith("role-") && !S.paired) {
    toast("请先恢复历史库连接并完成配对。");
    return;
  }
  if (act === "role-db") {
    vaultPanel();
    return;
  }
  if (act.startsWith("role-")) {
    S.role = act.slice(5);
    if (S.view !== "history") {
      S.scope = "local";
      S.filter = "all";
      S.proj = "all";
      S.focus = null;
      S.view = "home";
      S.panel = "run";
    }
    render();
    if (S.view === "history" && (S.role === "wsl" || S.role === "win")) host(S.role);
    return;
  }
  if (act.startsWith("session-")) {
    openSession(S.items.find((y) => y.id === +act.slice(8)));
    return;
  }
  if (act.startsWith("jump-")) {
    S.pin = +act.slice(5);
    render();
    $(".thread").focus({ preventScroll: true });
    return;
  }
  if (act.startsWith("host-")) {
    host(act.slice(5));
    return;
  }
  if (act.startsWith("scope-")) {
    const k = act.slice(6);
    show(
      "授权采集范围",
      "<p>仅处理下列项目及在本机选定的 CLI 配置。不会上传登录文件。</p>" +
        '<div class="terminal">' +
        hosts[k][1] +
        "\n" +
        hosts[k][2] +
        "\n工作 / 个人 · CODEX_HOME、CLAUDE_CONFIG_DIR</div>" +
        '<div class="alert">提示、回答、工具输出和审批可能含敏感内容。暂停后保留已保存历史。</div>' +
        (S.paused[k]
          ? b("grant-" + k, "确认范围并恢复采集", "primary")
          : b("pause-" + k, "暂停新增采集", "ghost")),
    );
    return;
  }
  if (act.startsWith("grant-") || act.startsWith("pause-")) {
    const k = act.slice(6);
    S.paused[k] = act.startsWith("pause-");
    host(k);
    return;
  }
  if (act.startsWith("scan-")) {
    const h = act.slice(5);
    show(
      "只读扫描结果",
      "<p>" +
        hosts[h][1] +
        " · " +
        hosts[h][2] +
        '</p><div class="terminal">' +
        (h === "win"
          ? "herdr　c91a0f42\n原生记录　c91a0f42\n2 个来源 → 1 条会话"
          : "普通终端　" + (h === "mac" ? "9a124b5c" : "58bc029e") + "\n已收录 · 历史账号未知") +
        "</div><p>再次导入新增 0 条。未附着进程，未发送提示。</p>" +
        b("session-" + (h === "win" ? 1 : h === "wsl" ? 3 : 4), "打开归集结果", "primary"),
    );
    return;
  }
  switch (act) {
    case "reset":
      reset();
      toast(S.view === "history" ? "已重置为原机离线场景。" : "已重置开发总览和演示数据。");
      return;
    case "power":
      toggle();
      return;
    case "wake":
      S.wslOff = false;
      render();
      toast("WSL · Ubuntu 已上线，外部终端仍仅可读。");
      return;
    case "menu":
      show("项目与会话", nav() + (phone() ? "" : b("new", "新建会话", "primary")));
      return;
    case "details":
      show("会话详情", aside(x));
      return;
    case "storage":
      if (!S.vault) {
        control("reconnect");
        return;
      }
      vaultPanel();
      return;
    case "disconnect":
      S.vault = false;
      S.scope = "local";
      render();
      return;
    case "reconnect":
      S.vault = true;
      S.noCache = false;
      S.role = "mac";
      render();
      toast("连接已恢复，已重新校验保存位置。");
      return;
    case "pairStart":
      configure("pair");
      return;
    case "pair":
      show(
        "核对设备指纹",
        '<p>仅演示配对，请勿输入真实密钥。假设 PC 已关机，用独立保管的恢复包验证新设备。</p><div class="terminal">家里 Mac　A4F2 · 8B10\n家庭 NAS　D801 · 3C70\n权限　阅读历史、请求执行</div>' +
          b("pairFail", "指纹不符", "ghost") +
          b("paired", "指纹一致，模拟解锁", "primary"),
      );
      return;
    case "pairFail":
      show(
        "已拒绝配对",
        "<p>历史仍为密文。请核对恢复包与设备指纹。</p>" + b("pair", "重新核对", "primary"),
      );
      return;
    case "paired":
      S.paired = true;
      render();
      toast("解锁成功 · 已验证 246 条记录。");
      return;
    case "filters":
      show(
        "筛选项目会话",
        [
          [
            "fh",
            "执行环境",
            [
              ["mac", "家里 Mac"],
              ["win", "Windows 原生"],
              ["wsl", "WSL"],
            ],
          ],
          [
            "fc",
            "CLI",
            [
              ["Claude", "Claude Code"],
              ["Codex", "Codex"],
            ],
          ],
          [
            "fa",
            "历史账号",
            [
              ["work", "Claude 工作"],
              ["personal", "Claude 个人"],
              ["open", "Codex 个人"],
              ["team", "Codex 工作"],
              ["unknown", "未知"],
            ],
          ],
          [
            "ft",
            "最近活动",
            [
              ["today", "今天"],
              ["week", "上周"],
            ],
          ],
        ]
          .map(
            ([id, t, items], j) =>
              "<label>" + t + select(id, [["", "全部"], ...items], S.filters[j], t) + "</label>",
          )
          .join("") +
          '<div class="end">' +
          b("clear", "清除筛选", "ghost") +
          b("apply", "应用筛选", "primary") +
          "</div>",
      );
      return;
    case "clear":
      S.filters = ["", "", "", ""];
      S.q = "";
      render();
      if (phone() || innerWidth <= 720) show("项目与会话", nav());
      return;
    case "new":
      if (!phone()) createPanel();
      return;
    case "accounts":
      accountPanel();
      return;
    case "devices":
      devices();
      return;
    case "proof":
      if (!S.vault) {
        show(
          "仅本机可读",
          "<p>历史库已断开，新增事件在本机待传，无法核验远端位置。</p>" +
            b("reconnect", "恢复历史库连接", "primary"),
        );
        return;
      }
      show(
        "保存详情 · 家庭 NAS",
        '<div class="line"><b>连续验真</b>' +
          badge("#1 至 #" + available(x), "good") +
          "</div><p>执行环境　" +
          platform(x.h) +
          " · " +
          hosts[x.h][1] +
          "</p><p>来源　" +
          x.source +
          "<br>会话消耗　" +
          (x.id === 1 ? "18,420 tokens（示例快照）" : "未知") +
          "</p>" +
          (available(x) < x.events.length
            ? '<div class="alert">尚缺 #219–246，附件 report.txt 只有路径。当前可读至第 218 条。</div>'
            : "<p>本次快照已收齐，未发现解析缺口。未上报的新内容无法判断。</p>") +
          b("jump-1", "核对首条", "ghost") +
          (x.id === 1 ? b("jump-121", "展开中段测试", "ghost") : "") +
          b("jump-" + available(x), "核对保存末条", "ghost"),
      );
      return;
    case "sync":
      S.partial = false;
      S.pin = 246;
      render();
      toast("补齐 28 条与附件 · 重复 0 条。");
      return;
    case "terminalReport":
      terminalReport(x);
      return;
    case "local":
      show(
        "原机与原生记录",
        locate(x) +
          "<p>来源　" +
          x.source +
          '</p><div class="terminal">' +
          (!online(x)
            ? "设备离线 · 无法检查进程"
            : x.status === "external"
              ? "现有终端持有输入权 · 只能阅读"
              : x.bound || x.status !== "idle"
                ? "同一实例 · 等待原机回执或操作"
                : "未连接 · 恢复前需核对") +
          "</div>" +
          (x.status === "external" && online(x) && !phone()
            ? b("released", "模拟终端退出，选择本轮账号", "primary")
            : "") +
          b("host-" + x.h, "进入执行环境", "ghost"),
      );
      return;
    case "released":
      show(
        "指定本轮账号",
        "<p>原实例已退出，原生记录仍在。历史账号继续标为未知。</p>" +
          select(
            "chosen",
            Object.keys(accounts)
              .filter((k) => accounts[k][0] === accounts[x.a][0])
              .map((k) => [k, account(k)]),
            x.a,
            "本轮执行账号",
          ) +
          b("bind", "确认本轮账号", "primary"),
      );
      return;
    case "check":
      if (x.live) {
        show(
          "核对原有实例",
          locate(x) +
            "<p>proc-7 · 原 CLI 仍存活。仅补齐输出，不发送提示。</p>" +
            b("resume", "确认重连", "primary"),
        );
        return;
      }
      show(
        "核对原机与本轮账号",
        locate(x) +
          '<div class="alert">旧进程已退出。将按原生 ID 恢复，发送提示数为 0。</div>' +
          b("resume", "确认恢复原会话", "primary"),
      );
      return;
    case "resume":
      if (x.issue || !online(x) || x.status !== "idle" || deskBlock(x.a,x.h)) break;
      x.bound = true;
      S.pin = available(x);
      render();
      toast("已核实原生 ID · 未重跑上一轮。");
      $("textarea")?.focus();
      return;
    case "repair":
      show(
        "恢复已暂停",
        '<div class="alert">' +
          issue[x.issue] +
          "</div>" +
          locate(x) +
          "<p>" +
          (x.issue === "missing"
            ? "原记录不可恢复。可以单独新建，原历史保持只读。"
            : "请在原机处理异常，再重新核验。不会改用其他目录或账号。") +
          "</p>" +
          (x.issue === "missing"
            ? ""
            : b("fixed", x.issue === "quota" ? "模拟窗口重置" : "模拟原机修复并复核", "primary")) +
          (x.issue === "quota" ? b("field-chooseAccount", "用其他账号另开", "ghost") : b("new", "单独新建会话", "ghost")),
      );
      return;
    case "fixed":
      if (x.issue === "quota") getSub(x.a).short = 0;
      x.issue = "";
      x.bound = false;
      break;
    case "send":
      if (!x.draft.trim()) {
        toast("请输入追问内容。");
        $("textarea").focus();
        return;
      }
      if (!online(x) || !x.bound || x.status !== "idle" || phone() || x.issue || deskBlock(x.a, x.h))
        return;
      x.folded = false;
      x.result = "";
      x.unread = false;
      x.req = "req-" + String(++S.serial).padStart(3, "0");
      if (S.lost) x.pending = x.draft.trim();
      else x.events.push(["me", x.draft.trim()]);
      x.draft = "";
      x.status = S.lost ? "unknown" : "approval";
      x.command = x.id === 1 ? "pytest -q tests/test_auth.py -k expired_token" : "npm test";
      if (!S.lost) x.events.push(["event", x.req + " 已送达 · 待审批 · " + x.command]);
      S.lost = false;
      S.pin = available(x);
      break;
    case "reconcile":
      if (x.interrupted) {
        x.status = "idle";
        x.interrupted = false;
        x.bound = false;
        x.events.push(["event", "原机确认进程已中断。未重发，需重新恢复。"]);
      } else {
        if (x.pending) {
          x.events.push(["me", x.pending]);
          x.pending = "";
        }
        x.status = "approval";
        x.events.push(["event", x.req + " 已由原机接收 1 次 · 等待审批 · " + x.command]);
      }
      S.pin = available(x);
      break;
    case "review":
      if (x.status !== "approval" || !online(x)) return;
      if (S.revoked[keyOf(x.a, x.h)] || S.detached[keyOf(x.a, x.h)]) {
        show(
          "请先核验运行身份",
          "<p>身份已变化，不可批准。请回原 CLI 核对。</p>" + dbtn("ledger", "订阅账号", "ghost"),
        );
        return;
      }
      show(
        "仅批准本次操作",
        locate(x) +
          '<div class="terminal">' +
          x.command +
          '</div><p>原 CLI 请求执行本地测试。批准仅对这次请求生效，其他端将同步结果。</p><div class="end">' +
          '<p class="small">请求　' + esc(x.req) + "</p>" +
          b("field-settleElsewhere", "模拟原 CLI 已处理", "ghost", approvalAttributes(x)) +
          b("deny", "拒绝", "ghost", approvalAttributes(x)) +
          b("allow", "允许一次", "primary", approvalAttributes(x)) +
          "</div>",
      );
      return;
    case "allow":
    case "deny":
      if (x.status !== "approval" || !online(x) || phone() ||
          S.revoked[keyOf(x.a, x.h)] || S.detached[keyOf(x.a, x.h)]) return;
      x.bound = true;
      x.status = act === "allow" ? "running" : "idle";
      x.events.push([
        "event",
        roles.find((r) => r[0] === S.role)[1] +
          (act === "allow" ? " 允许一次 · 测试运行中" : " 已拒绝 · 未执行测试"),
      ]);
      S.pin = available(x);
      break;
    case "finish":
    case "stop":
      if (x.status !== "running") return;
      x.status = "idle";
      x.result = act === "stop" ? "stopped" : "done";
      x.unread = act === "finish";
      x.events.push(
        act === "stop"
          ? ["event", "原 CLI 已确认中断。"]
          : [
              "bot",
              x.id === 1
                ? "测试已完成。过期令牌仍返回 401，未修改代码。"
                : x.id === 2
                  ? "迁移脚本校验已完成。发现一处类型变更，未执行迁移。"
                  : "模拟检查已结束，未修改代码。",
            ],
      );
      S.pin = available(x);
      break;
  }
  render();
}
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-a]");
  if (!el) return;
  if (el.hasAttribute("data-request") &&
      (String(cur().id) !== el.dataset.task || cur().req !== el.dataset.request || cur().status !== "approval")) {
    close();
    render();
    toast("这条审批已失效，请查看当前请求。");
    return;
  }
  control(el.dataset.a);
});
document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.id === "scene" && el.value) configure(el.value);
  if (el.id === "project") {
    S.project = el.value;
    S.q = "";
    S.filters = ["", "", "", ""];
    const was = modal.open;
    close();
    openSession(S.items.find((x) => x.project === S.project));
    if (was) show("项目与会话", nav());
  }
  if (["newProject", "newHost"].includes(el.id)) updatePath();
});
document.addEventListener("input", (e) => {
  if (e.target.matches(".query")) {
    S.q = e.target.value;
    document.querySelectorAll(".list").forEach((l) => (l.innerHTML = list()));
  }
  if (e.target.matches(".compose textarea")) cur().draft = e.target.value;
});
modal.addEventListener("cancel", () => {
  modal.innerHTML = "";
});
